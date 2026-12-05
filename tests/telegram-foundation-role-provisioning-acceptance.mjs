// Isolated PostgreSQL 16+ review only. Caller supplies a guarded disposable
// fixture SQL executor (one connection per transaction). Never use Supabase
// hosted credentials or grant an installer superuser.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const closure=readFileSync(new URL('../database/review/telegram-foundation-role-provisioning.sql',import.meta.url),'utf8');
export function telegramFoundationRoleProvisioningAcceptance(sql){
 assert.equal(typeof sql,'function');
 const account='pkaa_tg_account_owner',replay='pkaa_tg_replay_owner',installer='pkaa_fixture_tg_provision_installer',other='pkaa_fixture_tg_provision_other';
 const names=[account,replay,installer,other];
 const absent="SELECT "+names.map(n=>"to_regrole('"+n+"') IS NULL").join(' AND ')+";";
 const guard="DO $fixture$ BEGIN IF current_database()<>'pkaa_communication_fixture' OR current_setting('server_version_num')::integer<160000 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) THEN RAISE EXCEPTION 'Requires authorized isolated PostgreSQL fixture'; END IF; END $fixture$;";
 const create="CREATE ROLE "+installer+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS; CREATE ROLE "+other+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS; SET LOCAL createrole_self_grant=''; SET LOCAL ROLE "+installer+"; CREATE ROLE "+account+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; CREATE ROLE "+replay+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; RESET ROLE;";
 const edges="roleid IN (to_regrole('"+account+"'),to_regrole('"+replay+"')) OR member IN (to_regrole('"+account+"'),to_regrole('"+replay+"'))";
 const bootstrap="SELECT count(*)=2 AND count(*) FILTER (WHERE member=to_regrole('"+installer+"') AND admin_option AND NOT set_option AND NOT inherit_option)=2 FROM pg_catalog.pg_auth_members WHERE "+edges+";";
 const zero="SELECT NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE "+edges+");";
 const checks=body=>{assert.equal(sql(absent),'t','Fixture role already exists');try{const result=sql("BEGIN; SET LOCAL statement_timeout='12s'; "+guard+create+body+" ROLLBACK;");assert.ok(result.trim().split(/\r?\n/).every(v=>v==='t'),'Provisioning assertion failed');}finally{assert.equal(sql(absent),'t','Provisioning rollback residue');}};
 // Catch only the expected message and state inside a subtransaction.
 // Exact source is exercised, not a rewritten copy of the closure.
 // Run rejection as top-level SQL instead of embedding the DO body:
 // dynamic SQL preserves the original declaration and full review text.
 const deny=(message,state='P0001')=>"DO $reject$ BEGIN BEGIN EXECUTE "+ "$closure$"+closure+"$closure$; RAISE EXCEPTION 'Unexpected provisioning acceptance' USING ERRCODE='PZ090'; EXCEPTION WHEN SQLSTATE '"+state+"' THEN IF SQLERRM<> '"+message+"' THEN RAISE; END IF; END; END $reject$;";
 // The bootstrap rows must originate from a superuser grantor; verify
 // the exact role/member/option tuple, not just the total edge count.
 const grantor="SELECT count(*)=2 AND count(*) FILTER(WHERE m.member=to_regrole('"+installer+"') AND g.rolsuper AND m.admin_option AND NOT m.set_option AND NOT m.inherit_option)=2 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles g ON g.oid=m.grantor WHERE m.roleid IN (to_regrole('"+account+"'),to_regrole('"+replay+"'));";
 // The former creator must not recover authority after cleanup. Reject
 // both self-grants and grants to another synthetic CREATEROLE role.
 const noRegrant="SET LOCAL ROLE "+installer+"; DO $regrant$ DECLARE owner_name text; member_name text; BEGIN FOREACH owner_name IN ARRAY ARRAY['"+account+"','"+replay+"'] LOOP FOREACH member_name IN ARRAY ARRAY['"+installer+"','"+other+"'] LOOP BEGIN EXECUTE format('GRANT %I TO %I WITH SET TRUE, INHERIT FALSE',owner_name,member_name); RAISE EXCEPTION 'Former installer recreated owner membership' USING ERRCODE='PZ091'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END LOOP; END LOOP; END $regrant$; RESET ROLE;";
 // Exercise RESTRICT independently with a genuine grant dependent on
 // the installer bootstrap ADMIN edge. The closure itself rejects any
 // unexpected edge before revocation; both checks must preserve all rows.
 const dependent="SET LOCAL ROLE "+installer+"; GRANT "+replay+" TO "+other+" WITH ADMIN FALSE, SET TRUE, INHERIT FALSE; RESET ROLE;";
 const dependentState="SELECT count(*)=3 AND count(*) FILTER(WHERE roleid=to_regrole('"+replay+"') AND member=to_regrole('"+other+"') AND grantor=to_regrole('"+installer+"') AND NOT admin_option AND set_option AND NOT inherit_option)=1 AND count(*) FILTER(WHERE member=to_regrole('"+installer+"') AND admin_option AND NOT set_option AND NOT inherit_option)=2 FROM pg_catalog.pg_auth_members WHERE "+edges+";";
 // Run one successful revocation followed by a blocked dependent
 // revocation in a subtransaction; the first must roll back as well.
 const atomicRestrict="DO $atomic$ BEGIN BEGIN EXECUTE format('REVOKE %I FROM %I RESTRICT','"+account+"','"+installer+"'); EXECUTE format('REVOKE %I FROM %I RESTRICT','"+replay+"','"+installer+"'); RAISE EXCEPTION 'Dependent grant unexpectedly revoked' USING ERRCODE='PZ092'; EXCEPTION WHEN dependent_objects_still_exist THEN NULL; END; END $atomic$;";
 checks(bootstrap+grantor+closure+zero+noRegrant+zero);
 // Keep the existing five-scenario runner contract; exercise this
 // additional subcase under the unexpected-grant scenario below.
 checks(bootstrap+"SET LOCAL ROLE "+installer+"; "+deny('Foundation provisioning authority unavailable','42501')+" RESET ROLE; "+bootstrap);
 checks(bootstrap+"GRANT "+account+" TO "+other+" WITH SET TRUE, INHERIT FALSE; "+deny('Foundation provisioning unexpected grant edge')+" SELECT count(*)=3 FROM pg_catalog.pg_auth_members WHERE "+edges+"; REVOKE "+account+" FROM "+other+" RESTRICT; "+bootstrap+dependent+dependentState+deny('Foundation provisioning unexpected grant edge')+dependentState+atomicRestrict+dependentState);
 checks(bootstrap+"GRANT "+other+" TO "+account+" WITH SET FALSE, INHERIT FALSE; "+deny('Foundation provisioning unexpected owner membership')+" SELECT count(*)=3 FROM pg_catalog.pg_auth_members WHERE "+edges+";");
 checks(bootstrap+"GRANT "+account+" TO "+other+" WITH ADMIN TRUE, SET FALSE, INHERIT FALSE; "+deny('Foundation provisioning ambiguous installer')+" SELECT count(*)=3 FROM pg_catalog.pg_auth_members WHERE "+edges+";");
 return 5;
}
// Dependent grants, grantor identity, atomic RESTRICT rollback and
// former installer authority are exercised within the five scenarios.
// No claim that this synthetic authority exists on Supabase.
