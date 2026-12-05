// Disposable acceptance of alternative proof consumption. No hosted grants.
// The fixture owner is restricted by forced RLS and has no managed Auth ACL.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationProofSql({candidate,employer,admin}){
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.equal(new Set([candidate.sub,employer.sub,admin.sub]).size,3);
 assert.equal(new Set([candidate.session_id,employer.session_id,admin.session_id]).size,3);
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const owner='pkaa_fixture_tg_foundation_proof';
 const ctx=c=>"SET LOCAL request.jwt.claims='"+JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false})+"'; SET LOCAL request.jwt.claim.sub='"+c.sub+"';";
 const digest="repeat('a',64)";
 const seed=(n,c,r,expired=false,revoked=false)=>"INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at,revoked_at) VALUES("+id(n)+",'"+c.sub+"','"+c.session_id+"','"+r+"','unlink',"+digest+","+(expired?"transaction_timestamp()-interval '5 minutes',transaction_timestamp()-interval '4 minutes',transaction_timestamp()-interval '1 minute'":"transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes'")+","+(revoked?"transaction_timestamp()":"NULL")+");";
 const consume=(n,c,r,op='unlink',d=digest)=>"private.telegram_consume_proof_via_foundation("+id(n)+",'"+c.session_id+"','"+r+"','"+op+"',"+d+")";
 return `
 CREATE ROLE ${owner} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 GRANT ${owner} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 GRANT USAGE ON SCHEMA private TO ${owner};
 GRANT EXECUTE ON FUNCTION private.telegram_foundation_participant(uuid,text),private.telegram_foundation_owns_session(uuid,uuid),private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text) TO ${owner};
 GRANT SELECT(proof_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at),UPDATE(consumed_at) ON private.telegram_reauthentication_proofs TO ${owner};
 CREATE POLICY fixture_foundation_proof_read ON private.telegram_reauthentication_proofs FOR SELECT TO ${owner} USING(private.telegram_foundation_owns_session(user_id,session_id));
 CREATE POLICY fixture_foundation_proof_consume ON private.telegram_reauthentication_proofs FOR UPDATE TO ${owner} USING(private.telegram_foundation_owns_session(user_id,session_id) AND consumed_at IS NULL AND revoked_at IS NULL) WITH CHECK(private.telegram_foundation_owns_session(user_id,session_id) AND consumed_at IS NOT NULL AND revoked_at IS NULL);
 DO $catalog$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid='private.telegram_reauthentication_proofs'::regclass AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Foundation proof forced RLS missing';END IF;
 IF has_schema_privilege('${owner}','auth','USAGE') OR has_any_column_privilege('${owner}','auth.sessions','SELECT,INSERT,UPDATE') OR has_any_column_privilege('${owner}','auth.users','SELECT,INSERT,UPDATE') OR has_any_column_privilege('${owner}','public.user_roles','SELECT,INSERT,UPDATE') OR has_schema_privilege('${owner}','private','CREATE') OR has_any_column_privilege('${owner}','private.telegram_reauthentication_proofs','INSERT') OR has_table_privilege('${owner}','private.telegram_reauthentication_proofs','DELETE,TRUNCATE') OR has_column_privilege('${owner}','private.telegram_reauthentication_proofs','revoked_at','UPDATE') OR has_column_privilege('${owner}','private.telegram_reauthentication_proofs','operation_digest','UPDATE') OR has_function_privilege('${owner}','private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'Foundation proof fixture exceeds boundary';END IF;
 IF NOT has_function_privilege('${owner}','private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','EXECUTE') OR NOT has_column_privilege('${owner}','private.telegram_reauthentication_proofs','consumed_at','UPDATE') THEN RAISE EXCEPTION 'Foundation proof fixture grant ineffective';END IF;
 END $catalog$;
 ${seed(1601,candidate,'candidate')}
 ${seed(1602,employer,'employer')}
 ${seed(1603,candidate,'candidate',true)}
 ${seed(1604,candidate,'candidate',false,true)}
 INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 VALUES(${id(1605)},'${candidate.sub}','${candidate.session_id}','candidate','unlink',${digest},transaction_timestamp()+interval '1 minute',transaction_timestamp()+interval '1 minute',transaction_timestamp()+interval '4 minutes');

 SET LOCAL ROLE ${owner};
 ${ctx(candidate)}
 DO $candidate$ BEGIN
 IF private.telegram_consume_proof_via_foundation(NULL,'${candidate.session_id}','candidate','unlink',${digest}) IS DISTINCT FROM false
 OR private.telegram_consume_proof_via_foundation(${id(1601)},NULL,'candidate','unlink',${digest}) IS DISTINCT FROM false
 OR private.telegram_consume_proof_via_foundation(${id(1601)},'${candidate.session_id}',NULL,'unlink',${digest}) IS DISTINCT FROM false
 OR private.telegram_consume_proof_via_foundation(${id(1601)},'${candidate.session_id}','candidate',NULL,${digest}) IS DISTINCT FROM false
 OR private.telegram_consume_proof_via_foundation(${id(1601)},'${candidate.session_id}','candidate','unlink',NULL) IS DISTINCT FROM false
 OR ${consume(1601,candidate,'candidate','unlink',"'invalid'")} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Malformed Foundation proof request accepted';END IF;
 IF NOT EXISTS(SELECT 1 FROM private.telegram_reauthentication_proofs WHERE proof_id=${id(1601)} AND consumed_at IS NULL AND revoked_at IS NULL) THEN RAISE EXCEPTION 'Malformed request changed eligible proof';END IF;
 IF EXISTS(SELECT 1 FROM private.telegram_reauthentication_proofs WHERE user_id<>'${candidate.sub}' OR session_id<>'${candidate.session_id}') THEN RAISE EXCEPTION 'Foreign proof visible';END IF;
 UPDATE private.telegram_reauthentication_proofs SET consumed_at=pg_catalog.clock_timestamp() WHERE proof_id=${id(1602)};
 IF FOUND THEN RAISE EXCEPTION 'Candidate modified foreign employer proof';END IF;
 IF ${consume(1601,candidate,'candidate','unlink',"repeat('A',64)")} IS DISTINCT FROM false OR ${consume(1601,candidate,'candidate','unlink','NULL')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Malformed digest admitted';END IF;
 IF ${consume(1605,candidate,'candidate')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Future-issued Foundation proof accepted';END IF;
 IF ${consume(1602,candidate,'candidate')} IS DISTINCT FROM false OR ${consume(1603,candidate,'candidate')} IS DISTINCT FROM false OR ${consume(1604,candidate,'candidate')} IS DISTINCT FROM false OR ${consume(1601,candidate,'candidate','link')} IS DISTINCT FROM false OR ${consume(1601,candidate,'candidate','unlink',"repeat('b',64)")} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Invalid proof accepted';END IF;
 BEGIN
 IF ${consume(1601,candidate,'candidate')} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Foundation proof positive control failed';END IF;
 RAISE EXCEPTION 'Intentional proof rollback' USING ERRCODE='PZ071';
 EXCEPTION WHEN SQLSTATE 'PZ071' THEN NULL;END;
 IF ${consume(1601,candidate,'candidate')} IS DISTINCT FROM true OR ${consume(1601,candidate,'candidate')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foundation proof rollback or replay mismatch';END IF;
 END $candidate$;
 ${ctx(employer)}
 DO $employer$ BEGIN
 UPDATE private.telegram_reauthentication_proofs SET consumed_at=pg_catalog.clock_timestamp() WHERE proof_id=${id(1604)};
 IF FOUND THEN RAISE EXCEPTION 'Employer modified foreign candidate proof';END IF;
 IF EXISTS(SELECT 1 FROM private.telegram_reauthentication_proofs WHERE user_id<>'${employer.sub}') OR ${consume(1602,employer,'employer')} IS DISTINCT FROM true OR ${consume(1602,employer,'employer')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Employer proof isolation or consumption failed';END IF;
 END $employer$;
 ${ctx(admin)}
 DO $admin$ BEGIN
 BEGIN
 IF ${consume(1601,admin,'candidate')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Administrator proof admitted';END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 END $admin$;
 RESET ROLE;
 DO $persisted$ BEGIN
 IF (SELECT count(*) FROM private.telegram_reauthentication_proofs WHERE proof_id IN (${id(1601)},${id(1602)}) AND consumed_at IS NOT NULL AND revoked_at IS NULL)<>2 OR (SELECT count(*) FROM private.telegram_reauthentication_proofs WHERE proof_id IN (${id(1603)},${id(1604)},${id(1605)}) AND consumed_at IS NULL)<>3 THEN RAISE EXCEPTION 'Foundation proof persisted state mismatch';END IF;
 END $persisted$;
 DROP POLICY fixture_foundation_proof_read ON private.telegram_reauthentication_proofs;
 DROP POLICY fixture_foundation_proof_consume ON private.telegram_reauthentication_proofs;
 REVOKE SELECT(proof_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at),UPDATE(consumed_at) ON private.telegram_reauthentication_proofs FROM ${owner};
 REVOKE EXECUTE ON FUNCTION private.telegram_foundation_participant(uuid,text),private.telegram_foundation_owns_session(uuid,uuid),private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text) FROM ${owner};
 REVOKE USAGE ON SCHEMA private FROM ${owner};
 REVOKE ${owner} FROM CURRENT_USER;
 DO $cleanup_catalog$ BEGIN
 IF has_schema_privilege('${owner}','private','USAGE') OR has_function_privilege('${owner}','private.telegram_foundation_participant(uuid,text)','EXECUTE') OR has_function_privilege('${owner}','private.telegram_foundation_owns_session(uuid,uuid)','EXECUTE') OR has_function_privilege('${owner}','private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','EXECUTE') OR has_any_column_privilege('${owner}','private.telegram_reauthentication_proofs','SELECT,UPDATE') THEN RAISE EXCEPTION 'Foundation proof fixture grants retained';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'${owner}','SET') THEN RAISE EXCEPTION 'Foundation proof fixture SET path retained'; END IF;
 END $cleanup_catalog$;
 DROP ROLE ${owner};
 `;
}
// Synthetic proof rows test consumption only, not issuance provenance.
// This is not a production owner, grant, or replacement for existing gates.
