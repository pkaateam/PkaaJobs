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
 REVOKE EXECUTE ON FUNCTION private.telegram_foundation_participant(uuid,text) FROM pkaa_fixture_tg_foundation_bridge;
 REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_foundation_bridge;
 REVOKE pkaa_fixture_tg_foundation_bridge FROM CURRENT_USER;
 DROP ROLE pkaa_fixture_tg_foundation_bridge;
 `;
}
// Positive control is mandatory. No missing Auth grant or failed invocation
// is counted as successful restricted acceptance. Expiry/revocation races
// and integration of dependent proof/RLS helpers remain separate gates.
