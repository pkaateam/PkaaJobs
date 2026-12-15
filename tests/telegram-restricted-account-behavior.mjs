// Disposable restricted account execution acceptance. Synthetic proof rows
// intentionally bypass issuance; this tests consumption/mutation, not provenance.
// Run only inside the guarded local runner transaction after catalog acceptance.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramRestrictedAccountBehaviorSql({candidate,employer,admin}){
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.equal(new Set([candidate.sub,employer.sub,admin.sub]).size,3);
 assert.equal(new Set([candidate.session_id,employer.session_id,admin.session_id]).size,3);
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const context=c=>"SET LOCAL request.jwt.claims="+q(JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false}))+"; SET LOCAL request.jwt.claim.sub="+q(c.sub)+";";
 const proof=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const epoch="floor(extract(epoch from transaction_timestamp()))::bigint";
 const seed=(c,role,n,op,args='')=>`INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES(${proof(n)},'${c.sub}','${c.session_id}','${role}','${op}',private.telegram_operation_digest('${c.sub}','${c.session_id}','${role}','${op}'${args}),transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes');`;
 const link=(c,role,n,id,key)=>`private.telegram_execute_account_link(${proof(n)},'${c.session_id}','${role}',${id},repeat('${key}',64),${epoch})`;
 const pref=(c,role,n)=>`private.telegram_execute_account_preferences(${proof(n)},'${c.session_id}','${role}',true,'km')`;
 const unlink=(c,role,n)=>`private.telegram_execute_account_unlink(${proof(n)},'${c.session_id}','${role}')`;
 return `
 CREATE ROLE pkaa_fixture_tg_account NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 GRANT pkaa_fixture_tg_account TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_account;
 -- Issue the test-only wrapper grant as its actual owner. The installer
 -- SET path was intentionally removed before catalog acceptance.
 GRANT pkaa_tg_account_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE pkaa_tg_account_owner;
 GRANT EXECUTE ON FUNCTION private.telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint),private.telegram_execute_account_unlink(uuid,uuid,text),private.telegram_execute_account_preferences(uuid,uuid,text,boolean,text) TO pkaa_fixture_tg_account;
 RESET ROLE;
 REVOKE pkaa_tg_account_owner FROM CURRENT_USER;
 DO $fixture_account_grants$ DECLARE f text; BEGIN
 IF NOT has_schema_privilege('pkaa_fixture_tg_account','private','USAGE') OR pg_has_role('pkaa_fixture_tg_account','pkaa_tg_account_owner','MEMBER') THEN RAISE EXCEPTION 'Unsafe disposable account caller'; END IF;
 FOREACH f IN ARRAY ARRAY['telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_account_unlink(uuid,uuid,text)','telegram_execute_account_preferences(uuid,uuid,text,boolean,text)'] LOOP
 IF NOT has_function_privilege('pkaa_fixture_tg_account','private.'||f,'EXECUTE') THEN RAISE EXCEPTION 'Disposable account wrapper grant ineffective' USING ERRCODE='42501'; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'pkaa_tg_account_owner','SET') THEN RAISE EXCEPTION 'Disposable account installer SET path retained'; END IF;
 END $fixture_account_grants$;
 ${seed(candidate,'candidate',901,'link',",901,repeat('a',64),"+epoch)}
 ${seed(employer,'employer',902,'link',",902,repeat('b',64),"+epoch)}
 ${seed(candidate,'candidate',903,'preferences',",null,null,null,true,'km'")}
 ${seed(candidate,'candidate',904,'unlink')}
 SET LOCAL ROLE pkaa_fixture_tg_account;
 ${context(candidate)}
 DO $candidate$ BEGIN
 IF current_user<>'pkaa_fixture_tg_account' THEN RAISE EXCEPTION 'Wrong fixture execution role'; END IF;
 IF has_function_privilege(current_user,'private.telegram_link_account(uuid,text,bigint,text,bigint)','EXECUTE') OR has_function_privilege(current_user,'private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','EXECUTE') OR has_any_column_privilege(current_user,'private.telegram_account_links','SELECT,INSERT,UPDATE') THEN RAISE EXCEPTION 'Fixture bypass exposed'; END IF;
 IF ${link(candidate,'candidate',902,902,'b')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foreign proof admitted'; END IF;
 IF ${link(candidate,'candidate',901,903,'a')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Substituted identity admitted'; END IF;
 BEGIN
 IF ${link(candidate,'candidate',901,901,'a')} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted link rollback fixture failed'; END IF;
 RAISE EXCEPTION 'Intentional rollback' USING ERRCODE='PZ004';
 EXCEPTION WHEN SQLSTATE 'PZ004' THEN NULL; END;
 IF ${link(candidate,'candidate',901,901,'a')} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted link denied after rollback'; END IF;
 IF ${link(candidate,'candidate',901,901,'a')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Restricted proof replay admitted'; END IF;
 IF ${pref(candidate,'candidate',903)} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted preferences denied'; END IF;
 END $candidate$;
 ${context(employer)}
 DO $employer$ BEGIN
 IF ${link(employer,'employer',902,902,'b')} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted employer link denied'; END IF;
 IF ${unlink(employer,'employer',904)} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foreign unlink proof admitted'; END IF;
 END $employer$;
 ${context(admin)}
 DO $admin$ BEGIN
 BEGIN
 PERFORM ${unlink(admin,'candidate',904)};
 RAISE EXCEPTION 'Administrator participant execution admitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $admin$;
 RESET ROLE;
 DO $persisted$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${candidate.sub}' AND telegram_user_id=901) OR NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${employer.sub}' AND telegram_user_id=902) OR NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='${candidate.sub}' AND enabled AND locale='km') THEN RAISE EXCEPTION 'Restricted mutation state mismatch'; END IF;
 END $persisted$;
 SET LOCAL ROLE pkaa_fixture_tg_account;
 ${context(candidate)}
 DO $unlink$ BEGIN
 IF ${unlink(candidate,'candidate',904)} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted unlink denied'; END IF;
 IF ${unlink(candidate,'candidate',904)} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Restricted unlink replay admitted'; END IF;
 END $unlink$;
 RESET ROLE;
 DO $final$ BEGIN
 IF EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${candidate.sub}') OR EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='${candidate.sub}') OR NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${employer.sub}' AND telegram_user_id=902) OR NOT EXISTS(SELECT 1 FROM private.telegram_identity_replays WHERE replay_key=repeat('a',64)) OR (SELECT count(*) FROM private.telegram_reauthentication_proofs WHERE proof_id IN (${proof(901)},${proof(902)},${proof(903)},${proof(904)}) AND consumed_at IS NOT NULL AND revoked_at IS NULL)<>4 THEN RAISE EXCEPTION 'Restricted final state mismatch'; END IF;
 END $final$;
 GRANT pkaa_tg_account_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE pkaa_tg_account_owner;
 REVOKE EXECUTE ON FUNCTION private.telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint),private.telegram_execute_account_unlink(uuid,uuid,text),private.telegram_execute_account_preferences(uuid,uuid,text,boolean,text) FROM pkaa_fixture_tg_account;
 RESET ROLE;
 REVOKE pkaa_tg_account_owner FROM CURRENT_USER;
 REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_account;
 REVOKE pkaa_fixture_tg_account FROM CURRENT_USER;
 DROP ROLE pkaa_fixture_tg_account;
 `;
}
