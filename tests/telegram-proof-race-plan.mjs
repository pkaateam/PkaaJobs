// Owner-level disposable proof race plan. Synthetic evidence, verified session
// claims. Each scenario requires independent connections and a fresh schema.
// No production execution, provider reauthentication or restricted-role claim.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramProofRacePlan({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const u="'"+candidate.sub+"'::uuid",s="'"+candidate.session_id+"'::uuid";
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const e=id(801),e2=id(802),c=id(803),c2=id(804),p=id(805),p2=id(806);
 const d="private.telegram_operation_digest("+u+","+s+",'candidate','unlink')";
 const claims=JSON.stringify({sub:candidate.sub,session_id:candidate.session_id,role:'authenticated',is_anonymous:false});
 const tx=q=>"BEGIN; SET LOCAL statement_timeout='15s'; SET LOCAL request.jwt.claims='"+claims+"'; SET LOCAL request.jwt.claim.sub='"+candidate.sub+"'; SELECT "+q+"; COMMIT;";
 const issue=(proof,event,confirmation)=>"(private.telegram_issue_reauthentication_proof("+proof+","+s+",'candidate','unlink',"+d+","+event+","+confirmation+")->>'status')='issued'";
 const consume="private.telegram_consume_reauthentication_proof("+p+","+s+",'candidate','unlink',"+d+")";
 const revoke="private.telegram_revoke_reauthentication_proof("+p+","+s+",'candidate')";
 const eventRow=x=>"("+x+","+u+","+s+",'candidate','unlink',"+d+",statement_timestamp(),statement_timestamp())";
 const confirmRow=x=>"("+x+","+u+","+s+",'candidate','unlink',"+d+",statement_timestamp(),statement_timestamp()+interval '4 minutes')";
 const seed="INSERT INTO private.telegram_provider_reauth_events(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at) VALUES "+eventRow(e)+","+eventRow(e2)+"; INSERT INTO private.telegram_operation_confirmations(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at) VALUES "+confirmRow(c)+","+confirmRow(c2)+";";
 const issuedSeed=seed+" INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES ("+p+","+u+","+s+",'candidate','unlink',"+d+",statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '4 minutes');";
 const issuedVerify="SELECT (SELECT count(*) FROM private.telegram_reauthentication_proofs)=1 AND (SELECT count(*) FROM private.telegram_provider_reauth_events WHERE consumed_at IS NOT NULL)=1 AND (SELECT count(*) FROM private.telegram_operation_confirmations WHERE consumed_at IS NOT NULL)=1;";
 const terminalVerify="SELECT count(*)=1 FROM private.telegram_reauthentication_proofs WHERE proof_id="+p+" AND ((consumed_at IS NOT NULL AND revoked_at IS NULL) OR (consumed_at IS NULL AND revoked_at IS NOT NULL));";
 return [
 {name:'shared-provider-evidence',seed,queries:[tx(issue(p,e,c)),tx(issue(p2,e,c2))],expected:['f','t'],verify:issuedVerify},
 {name:'shared-confirmation',seed,queries:[tx(issue(p,e,c)),tx(issue(p2,e2,c))],expected:['f','t'],verify:issuedVerify},
 {name:'duplicate-proof-consumption',seed:issuedSeed,queries:[tx(consume),tx(consume)],expected:['f','t'],verify:"SELECT count(*)=1 FROM private.telegram_reauthentication_proofs WHERE proof_id="+p+" AND consumed_at IS NOT NULL AND revoked_at IS NULL;"},
 {name:'proof-consumption-vs-revocation',seed:issuedSeed,queries:[tx(consume),tx(revoke)],expected:['f','t'],verify:terminalVerify}
 ];
}
// Concurrent submissions alone do not guarantee overlap; the runner must
// establish independent transactions and verify committed final state.
