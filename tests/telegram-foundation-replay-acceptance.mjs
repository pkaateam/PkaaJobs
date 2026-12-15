// Disposable only; exercise actual SECURITY DEFINER replay wrapper with
// restricted synthetic caller. No signature provenance or live grants.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationReplaySql({candidate,employer,admin}){
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.equal(new Set([candidate.sub,employer.sub,admin.sub]).size,3);
 assert.equal(new Set([candidate.session_id,employer.session_id,admin.session_id]).size,3);
 const caller='pkaa_fixture_tg_replay',owner='pkaa_tg_replay_owner';
 const fn='private.telegram_reserve_replay_via_foundation';
 const sig=fn+'(uuid,text,text,bigint)';
 const now="floor(extract(epoch from clock_timestamp()))::bigint";
 const q=s=>"'"+String(s).replaceAll("'","''")+"'";
 const context=(c,overrides={})=>"SET LOCAL request.jwt.claims="+q(JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,...overrides}))+"; SET LOCAL request.jwt.claim.sub="+q(c.sub)+";";
 const key=n=>"repeat('"+n+"',64)";
 const call=(c,r,k,d=now)=>fn+"("+q(c.session_id)+","+q(r)+","+k+","+d+")";
 const check=(expr,value)=>"DO $result$ BEGIN IF "+expr+" IS DISTINCT FROM "+value+" THEN RAISE EXCEPTION 'Replay result mismatch';END IF;END $result$;";
 const deny=expr=>"DO $denied$ BEGIN BEGIN IF "+expr+" IS DISTINCT FROM false THEN RAISE EXCEPTION 'Unauthorized replay reservation admitted';END IF; EXCEPTION WHEN insufficient_privilege THEN NULL; END;END $denied$;";
 const noAccess=sql=>"DO $acl$ BEGIN BEGIN "+sql+"; RAISE EXCEPTION 'Direct replay access admitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END $acl$;";
 return [
 "CREATE ROLE "+caller+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;",
 "GRANT "+caller+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;",
 "GRANT USAGE ON SCHEMA private TO "+caller+";",
 "GRANT "+owner+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;",
 "SET LOCAL ROLE "+owner+";",
 "GRANT EXECUTE ON FUNCTION "+sig+" TO "+caller+";",
 "RESET ROLE; REVOKE "+owner+" FROM CURRENT_USER;",
 "DO $catalog$ BEGIN IF NOT has_function_privilege('"+caller+"','"+sig+"','EXECUTE') THEN RAISE EXCEPTION 'Replay fixture grant ineffective';END IF; IF has_schema_privilege('"+caller+"','auth','USAGE') OR has_schema_privilege('"+caller+"','private','CREATE') OR has_any_column_privilege('"+caller+"','private.telegram_identity_replays','SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('"+caller+"','private.telegram_identity_replays','DELETE,TRUNCATE,TRIGGER') OR has_function_privilege('"+caller+"','private.telegram_foundation_participant(uuid,text)','EXECUTE') OR pg_has_role('"+caller+"','"+owner+"','MEMBER') OR pg_has_role('"+caller+"','authenticated','MEMBER') OR pg_has_role('"+caller+"','service_role','MEMBER') THEN RAISE EXCEPTION 'Replay caller exceeds boundary';END IF; END $catalog$;",
 "SET LOCAL ROLE "+caller+";",
 context(candidate),
 check(call(candidate,'candidate',key('a')),'true'),
 check(call(candidate,'candidate',key('a')),'false'),
 check(call(candidate,'candidate',key('b'),now+'-301'),'false'),
 check(call(candidate,'candidate',key('c'),now+'+31'),'false'),
 check(call(candidate,'candidate',"'invalid'"),'false'),
 check(call(candidate,'candidate','NULL'),'false'),
 check(call(candidate,'candidate',key('d'),'NULL'),'false'),
 check(call(candidate,'candidate',key('d'),'-1'),'false'),
 deny(call(candidate,'employer',key('d'))),
 deny(call(employer,'candidate',key('d'))),
 noAccess("PERFORM replay_key FROM private.telegram_identity_replays"),
 noAccess("INSERT INTO private.telegram_identity_replays(replay_key,expires_at) VALUES("+key('d')+",clock_timestamp()+interval '4 minutes')"),
 noAccess("DELETE FROM private.telegram_identity_replays"),
 noAccess("UPDATE private.telegram_identity_replays SET expires_at=clock_timestamp()+interval '4 minutes'"),
 "DO $rollback$ BEGIN BEGIN IF "+call(candidate,'candidate',key('e'))+" IS DISTINCT FROM true THEN RAISE EXCEPTION 'Replay rollback positive control failed';END IF; RAISE EXCEPTION 'Intentional rollback' USING ERRCODE='PZ082';EXCEPTION WHEN SQLSTATE 'PZ082' THEN NULL;END;END $rollback$;",
 check(call(candidate,'candidate',key('e')),'true'),
 check(call(candidate,'candidate',key('e')),'false'),
 context(employer),
 check(call(employer,'employer',key('a')),'false'),
 check(call(employer,'employer',key('f')),'true'),
 context(admin),
 deny(call(admin,'candidate',key('d'))),
 deny(call(admin,'employer',key('d'))),
 check(call(admin,'admin',key('d')),'false'),
 context(candidate,{is_anonymous:true}),
 deny(call(candidate,'candidate',key('d'))),
 context(candidate,{role:'service_role'}),
 deny(call(candidate,'candidate',key('d'))),
 context(candidate,{session_id:employer.session_id}),
 deny(call(employer,'candidate',key('d'))),
 "RESET ROLE;",
 "DO $state$ BEGIN IF (SELECT count(*) FROM private.telegram_identity_replays)<>3 OR (SELECT count(*) FROM private.telegram_identity_replays WHERE replay_key IN ("+key('a')+","+key('e')+","+key('f')+") AND expires_at>clock_timestamp())<>3 THEN RAISE EXCEPTION 'Replay persisted state mismatch';END IF;END $state$;",
 "GRANT "+owner+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;",
 "SET LOCAL ROLE "+owner+"; REVOKE EXECUTE ON FUNCTION "+sig+" FROM "+caller+"; RESET ROLE;",
 "REVOKE "+owner+" FROM CURRENT_USER;",
 "REVOKE USAGE ON SCHEMA private FROM "+caller+";",
 "REVOKE "+caller+" FROM CURRENT_USER; DROP ROLE "+caller+";",
 "DO $cleanup$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'"+owner+"','SET') THEN RAISE EXCEPTION 'Replay fixture owner membership retained';END IF;END $cleanup$;"
 ].join('\n');
}
// Positive controls must succeed; denial exceptions only accepted for negative
// cases. Concurrent freshness expiry while waiting remains a separate test.
