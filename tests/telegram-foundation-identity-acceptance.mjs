// Disposable acceptance of claim isolation only, not live authorization.
// Run after telegram-foundation-identity.sql in a guarded rollback transaction.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationIdentitySql({candidate,employer,admin}){
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.equal(new Set([candidate.sub,employer.sub,admin.sub]).size,3);
 assert.equal(new Set([candidate.session_id,employer.session_id,admin.session_id]).size,3);
 const role='pkaa_fixture_tg_identity';
 const q=x=>"'"+String(x).replaceAll("'","''")+"'";
 const context=(c,overrides={},legacy=c.sub)=>"SET LOCAL request.jwt.claims="+q(JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,...overrides}))+"; SET LOCAL request.jwt.claim.sub="+q(legacy)+";";
 const actor=c=>"private.telegram_foundation_owns_actor("+q(c.sub)+"::uuid)";
 const session=(c,s=c.session_id)=>"private.telegram_foundation_owns_session("+q(c.sub)+"::uuid,"+q(s)+"::uuid)";
 const check=(expression,value)=>"DO $identity$ BEGIN IF ("+expression+") IS DISTINCT FROM "+value+" THEN RAISE EXCEPTION 'Foundation identity predicate mismatch';END IF;END $identity$;";
 const positive=(c,other)=>[context(c),check(actor(c),'true'),check(session(c),'true'),check(actor(other),'false'),check(session(c,other.session_id),'false'),check(session(other,c.session_id),'false')].join('\n');
 const negative=(overrides,legacy=candidate.sub)=>[context(candidate,overrides,legacy),check(actor(candidate),'false'),check(session(candidate),'false'),check(actor(employer),'false')].join('\n');
 return [
 "CREATE ROLE "+role+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;",
 "GRANT "+role+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;",
 "GRANT USAGE ON SCHEMA private TO "+role+";",
 "GRANT EXECUTE ON FUNCTION private.telegram_foundation_owns_actor(uuid),private.telegram_foundation_owns_session(uuid,uuid) TO "+role+";",
 "DO $acl$ BEGIN IF NOT has_schema_privilege('"+role+"','private','USAGE') OR NOT has_function_privilege('"+role+"','private.telegram_foundation_owns_actor(uuid)','EXECUTE') OR NOT has_function_privilege('"+role+"','private.telegram_foundation_owns_session(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Identity fixture grant ineffective';END IF; IF has_schema_privilege('"+role+"','auth','USAGE') OR has_schema_privilege('"+role+"','private','CREATE') OR has_function_privilege('"+role+"','private.telegram_foundation_claim_identity()','EXECUTE') OR has_any_column_privilege('"+role+"','auth.sessions','SELECT,INSERT,UPDATE,REFERENCES') OR has_any_column_privilege('"+role+"','auth.users','SELECT,INSERT,UPDATE,REFERENCES') OR has_any_column_privilege('"+role+"','public.user_roles','SELECT,INSERT,UPDATE,REFERENCES') OR pg_has_role('"+role+"','authenticated','MEMBER') OR pg_has_role('"+role+"','service_role','MEMBER') THEN RAISE EXCEPTION 'Unexpected identity fixture capability';END IF;END $acl$;",
 "SET LOCAL ROLE "+role+";",
 positive(candidate,employer),positive(employer,candidate),
 // An admin claim can identify its own rows; it is NOT a participant.
 // Mandatory live participant bridge separately rejects admin mutations.
 positive(admin,candidate),
 check("private.telegram_foundation_owns_actor(NULL)",'false'),
 check("private.telegram_foundation_owns_session(NULL,NULL)",'false'),
 negative({is_anonymous:true}),negative({is_anonymous:null}),
 negative({role:'anon'}),negative({role:'service_role'}),negative({role:null}),
 negative({session_id:null}),negative({session_id:'invalid'}),
 negative({sub:null}),negative({sub:'invalid'},'invalid'),
 negative({sub:employer.sub}),
 // Well-formed foreign session claims are not live session verification.
 // Predicate compares claims only; test that the original session is denied.
 context(candidate,{session_id:employer.session_id}),
 check(session(candidate),'false'),check(actor(employer),'false'),
 "RESET ROLE;",
 "REVOKE EXECUTE ON FUNCTION private.telegram_foundation_owns_actor(uuid),private.telegram_foundation_owns_session(uuid,uuid) FROM "+role+";",
 "REVOKE USAGE ON SCHEMA private FROM "+role+";",
 "REVOKE "+role+" FROM CURRENT_USER;",
 "DROP ROLE "+role+";"
 ].join('\n');
}
// No direct provider ACL changes, policy replacement, or runtime activation.
// Live session ownership, expiry and role exclusion require separate bridge tests.
