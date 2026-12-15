// Disposable acceptance only. Existing provider-verified synthetic claims
// are supplied by the local runner. No hosted Auth changes or live grants.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationBridgeSql({candidate,employer,admin}){
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.equal(new Set([candidate.sub,employer.sub,admin.sub]).size,3);
 assert.equal(new Set([candidate.session_id,employer.session_id,admin.session_id]).size,3);
 const context=(c,override={})=>"SET LOCAL request.jwt.claims='"+JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,...override})+"'; SET LOCAL request.jwt.claim.sub='"+c.sub+"';";
 const fn=(session,role)=>"private.telegram_foundation_participant("+ (session===null?"NULL":"'"+session+"'")+","+ (role===null?"NULL":"'"+role+"'")+")";
 const reject=(session,role)=>"DO $deny$ BEGIN BEGIN IF "+fn(session,role)+" IS NOT NULL THEN RAISE EXCEPTION 'Bridge admitted unauthorized participant'; END IF; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $deny$;";
 return `
 CREATE ROLE pkaa_fixture_tg_foundation_bridge NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 GRANT pkaa_fixture_tg_foundation_bridge TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_foundation_bridge;
 GRANT EXECUTE ON FUNCTION private.telegram_foundation_participant(uuid,text) TO pkaa_fixture_tg_foundation_bridge;
 DO $catalog$ BEGIN
 IF NOT has_function_privilege('pkaa_fixture_tg_foundation_bridge','private.telegram_foundation_participant(uuid,text)','EXECUTE')
 OR NOT has_schema_privilege('pkaa_fixture_tg_foundation_bridge','private','USAGE') THEN RAISE EXCEPTION 'Bridge fixture grant ineffective';END IF;
 IF has_schema_privilege('pkaa_fixture_tg_foundation_bridge','auth','USAGE')
 OR has_schema_privilege('pkaa_fixture_tg_foundation_bridge','private','CREATE')
 OR has_any_column_privilege('pkaa_fixture_tg_foundation_bridge','auth.sessions','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('pkaa_fixture_tg_foundation_bridge','auth.users','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('pkaa_fixture_tg_foundation_bridge','public.user_roles','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_table_privilege('pkaa_fixture_tg_foundation_bridge','auth.sessions','DELETE,TRUNCATE')
 OR has_table_privilege('pkaa_fixture_tg_foundation_bridge','auth.users','DELETE,TRUNCATE')
 OR has_table_privilege('pkaa_fixture_tg_foundation_bridge','public.user_roles','DELETE,TRUNCATE')
 OR has_function_privilege('pkaa_fixture_tg_foundation_bridge','private.communication_lock_participant_session(uuid,text)','EXECUTE')
 OR pg_has_role('pkaa_fixture_tg_foundation_bridge','authenticated','MEMBER')
 OR pg_has_role('pkaa_fixture_tg_foundation_bridge','service_role','MEMBER')
 THEN RAISE EXCEPTION 'Unexpected bridge fixture direct Foundation capability';END IF;
 END $catalog$;
 SET LOCAL ROLE pkaa_fixture_tg_foundation_bridge;
 ${context(candidate)}
 DO $candidate$ BEGIN IF ${fn(candidate.session_id,'candidate')} IS DISTINCT FROM '${candidate.sub}'::uuid THEN RAISE EXCEPTION 'Bridge candidate identity mismatch'; END IF; END $candidate$;
 ${reject(candidate.session_id,'employer')}
 ${reject(employer.session_id,'candidate')}
 ${reject(null,'candidate')}
 ${reject(candidate.session_id,null)}
 ${context(employer)}
 DO $employer$ BEGIN IF ${fn(employer.session_id,'employer')} IS DISTINCT FROM '${employer.sub}'::uuid THEN RAISE EXCEPTION 'Bridge employer identity mismatch';END IF; END $employer$;
 ${reject(employer.session_id,'candidate')}
 ${context(admin)}
 ${reject(admin.session_id,'admin')}
 ${reject(admin.session_id,'candidate')}
 ${reject(admin.session_id,'employer')}
 ${context(candidate,{is_anonymous:true})}
 ${reject(candidate.session_id,'candidate')}
 ${context(candidate,{is_anonymous:null})}
 ${reject(candidate.session_id,'candidate')}
 ${context(candidate,{role:'service_role'})}
 ${reject(candidate.session_id,'candidate')}
 ${context(candidate,{role:'anon'})}
 ${reject(candidate.session_id,'candidate')}
 ${context(candidate,{sub:employer.sub})}
 ${reject(candidate.session_id,'candidate')}
 ${context(candidate,{session_id:employer.session_id})}
 ${reject(employer.session_id,'candidate')}
 ${context(candidate,{session_id:null})}
 ${reject(candidate.session_id,'candidate')}
 RESET ROLE;
 -- Only provider-verified synthetic actors are changed in this transaction.
 -- Deliberately expire the exact employer session in a subtransaction,
 -- require denial as the restricted role, and prove restoration.
 DO $expired_fixture$ DECLARE old_expiry timestamptz;
 BEGIN
 SELECT not_after INTO STRICT old_expiry FROM auth.sessions WHERE id='${employer.session_id}' AND user_id='${employer.sub}';
 BEGIN
 UPDATE auth.sessions SET not_after=pg_catalog.clock_timestamp()-interval '1 second' WHERE id='${employer.session_id}' AND user_id='${employer.sub}';
 IF NOT FOUND THEN RAISE EXCEPTION 'Bridge expiry fixture missing'; END IF;
 SET LOCAL ROLE pkaa_fixture_tg_foundation_bridge;
 ${context(employer)}
 BEGIN
 IF ${fn(employer.session_id,'employer')} IS NOT NULL THEN RAISE EXCEPTION 'Bridge admitted expired participant'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 RAISE EXCEPTION 'Restore synthetic session' USING ERRCODE='PZ061';
 EXCEPTION WHEN SQLSTATE 'PZ061' THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='${employer.session_id}' AND user_id='${employer.sub}' AND not_after IS NOT DISTINCT FROM old_expiry) THEN RAISE EXCEPTION 'Bridge expiry fixture restoration failed'; END IF;
 END $expired_fixture$;
 -- A matching participant membership is insufficient if another role is
 -- also present. No admin role is assigned, even temporarily.
 DO $ambiguous_fixture$ BEGIN
 BEGIN
 INSERT INTO public.user_roles(user_id,role) VALUES('${candidate.sub}','employer');
 SET LOCAL ROLE pkaa_fixture_tg_foundation_bridge;
 ${context(candidate)}
 BEGIN
 IF ${fn(candidate.session_id,'candidate')} IS NOT NULL THEN RAISE EXCEPTION 'Bridge admitted ambiguous participant'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 RAISE EXCEPTION 'Restore synthetic role' USING ERRCODE='PZ062';
 EXCEPTION WHEN SQLSTATE 'PZ062' THEN NULL; END;
 IF (SELECT count(*) FROM public.user_roles WHERE user_id='${candidate.sub}')<>1 OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id='${candidate.sub}' AND role::text='candidate') THEN RAISE EXCEPTION 'Bridge role fixture restoration failed'; END IF;
 END $ambiguous_fixture$;
 SET LOCAL ROLE pkaa_fixture_tg_foundation_bridge;
 ${context(candidate)}
 DO $restored_candidate$ BEGIN IF ${fn(candidate.session_id,'candidate')} IS DISTINCT FROM '${candidate.sub}'::uuid THEN RAISE EXCEPTION 'Bridge restored candidate identity mismatch'; END IF; END $restored_candidate$;
 ${context(employer)}
 DO $restored_employer$ BEGIN IF ${fn(employer.session_id,'employer')} IS DISTINCT FROM '${employer.sub}'::uuid THEN RAISE EXCEPTION 'Bridge restored employer identity mismatch'; END IF; END $restored_employer$;
 RESET ROLE;
 REVOKE EXECUTE ON FUNCTION private.telegram_foundation_participant(uuid,text) FROM pkaa_fixture_tg_foundation_bridge;
 REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_foundation_bridge;
 REVOKE pkaa_fixture_tg_foundation_bridge FROM CURRENT_USER;
 DO $cleanup_catalog$ BEGIN
 IF has_function_privilege('pkaa_fixture_tg_foundation_bridge','private.telegram_foundation_participant(uuid,text)','EXECUTE') OR has_schema_privilege('pkaa_fixture_tg_foundation_bridge','private','USAGE') THEN RAISE EXCEPTION 'Bridge fixture privileges retained'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'pkaa_fixture_tg_foundation_bridge','SET') THEN RAISE EXCEPTION 'Bridge fixture SET path retained'; END IF;
 END $cleanup_catalog$;
 DROP ROLE pkaa_fixture_tg_foundation_bridge;
 `;
}
// Positive control is mandatory. No missing Auth grant or failed invocation
// is counted as successful restricted acceptance. Expiry/revocation races
// and integration of dependent proof/RLS helpers remain separate gates.
