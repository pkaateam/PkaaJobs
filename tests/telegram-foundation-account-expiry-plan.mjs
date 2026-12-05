// Review-only expiry scenarios for a guarded disposable database runner.
// Never modify provider session expiry in hosted environments. Each scenario
// uses freshly provisioned synthetic sessions and exact restoration/cleanup.
// The runner must establish the deadline before starting workers and verify
// the specific blocking transaction, not merely sleep or accept a timeout.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationAccountExpiryPlan({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);assert.notEqual(candidate.session_id,employer.session_id);
 const caller='pkaa_fixture_tg_foundation_exec_race';
 const q=s=>"'"+s+"'";
 const id=n=>q('00000000-0000-4000-8000-'+String(n).padStart(12,'0'))+'::uuid';
 const c=q(candidate.sub),e=q(employer.sub),session=q(candidate.session_id);
 const args=c+','+session+",'candidate'";
 const epoch='__ACCOUNT_AUTH_DATE__';
 const seed=(op,more='')=>"INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES("+id(1901)+","+args+","+q(op)+",private.telegram_operation_digest("+args+","+q(op)+more+"),transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes');";
 const existing="INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES("+c+",951),("+e+",952); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES("+c+",false,'en'),("+e+",false,'en');";
 const queue="INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+id(1902)+",'user',"+c+",'recruitment_status'),("+id(1903)+",'user',"+e+",'recruitment_status'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+id(1904)+",'user',"+id(1902)+"),("+id(1905)+",'user',"+id(1903)+");";
 const ctx="SET LOCAL request.jwt.claims='"+JSON.stringify({sub:candidate.sub,session_id:candidate.session_id,role:'authenticated',is_anonymous:false})+"'; SET LOCAL request.jwt.claim.sub="+c+"; SET LOCAL ROLE "+caller+";";
 const query=expr=>"BEGIN; SET LOCAL statement_timeout='20s'; "+ctx+" DO $result$ BEGIN BEGIN IF "+expr+" IS DISTINCT FROM false THEN RAISE EXCEPTION 'Expired account mutation admitted'; END IF; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $result$; SELECT 'denied'; COMMIT;";
 // Every expired operation must preserve the unconsumed proof and leave
 // no replay reservation; only valid-session business conflicts may spend them.
 // Exact positive control is required with the same seeded operation and a
 // fresh session, in a separate fixture. The runner must not consume the
 // expiring scenario's proof before the contention test.
 const positive=expr=>"BEGIN; SET LOCAL statement_timeout='20s'; "+ctx+" SELECT "+expr+"; ROLLBACK;";
 const link="private.telegram_execute_foundation_link("+id(1901)+","+session+",'candidate',951,repeat('a',64),"+epoch+")";
 const pref="private.telegram_execute_foundation_preferences("+id(1901)+","+session+",'candidate',true,'km')";
 const unlink="private.telegram_execute_foundation_unlink("+id(1901)+","+session+",'candidate')";
 const proof=consumed=>"SELECT count(*)=1 AND count(*) FILTER (WHERE proof_id="+id(1901)+" AND revoked_at IS NULL AND consumed_at IS "+(consumed?'NOT NULL':'NULL')+")=1 FROM private.telegram_reauthentication_proofs;";
 const noReplay="SELECT count(*)=0 FROM private.telegram_identity_replays;";
 const unchanged="SELECT count(*)=2 AND count(*) FILTER (WHERE (user_id="+c+" AND telegram_user_id=951) OR (user_id="+e+" AND telegram_user_id=952))=2 FROM private.telegram_account_links; SELECT count(*)=2 AND count(*) FILTER (WHERE user_id IN ("+c+","+e+") AND NOT enabled AND locale='en' AND consent_since IS NULL)=2 FROM private.telegram_notification_preferences;";
 const preservedQueue="SELECT count(*)=2 AND count(*) FILTER (WHERE (event_id="+id(1902)+" AND user_id="+c+") OR (event_id="+id(1903)+" AND user_id="+e+"))=2 FROM private.telegram_notification_queue; SELECT count(*)=2 AND count(*) FILTER (WHERE (receipt_id="+id(1904)+" AND event_id="+id(1902)+" AND outcome='claimed') OR (receipt_id="+id(1905)+" AND event_id="+id(1903)+" AND outcome='claimed'))=2 FROM private.telegram_delivery_receipts;";
 const empty="SELECT count(*)=0 FROM private.telegram_account_links; SELECT count(*)=0 FROM private.telegram_notification_preferences;";
 return [
  {name:'session-expiry-before-proof-consumption',seed:seed('link',",951,repeat('a',64),"+epoch),blocker:"SELECT proof_id FROM private.telegram_reauthentication_proofs WHERE proof_id="+id(1901)+" FOR UPDATE;",query:query(link),positive:positive(link),positiveExpected:'t',expected:'denied',verify:proof(false)+noReplay+empty},
  {name:'session-expiry-during-link-uniqueness',seed:seed('link',",951,repeat('a',64),"+epoch),blocker:"INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES("+e+",951);",query:query(link),positive:positive(link),positiveExpected:'t',expected:'denied',verify:proof(false)+noReplay+empty},
  {name:'session-expiry-during-preference-lock',seed:existing+seed('preferences',",null,null,null,true,'km'"),blocker:"SELECT user_id FROM private.telegram_notification_preferences WHERE user_id="+c+" FOR UPDATE;",query:query(pref),positive:positive(pref),positiveExpected:'t',expected:'denied',verify:proof(false)+noReplay+unchanged},
  {name:'session-expiry-during-unlink-cascade',seed:existing+queue+seed('unlink'),blocker:"SELECT receipt_id FROM private.telegram_delivery_receipts WHERE receipt_id="+id(1904)+" FOR UPDATE;",query:query(unlink),positive:positive(unlink),positiveExpected:'t',expected:'denied',verify:proof(false)+noReplay+unchanged+preservedQueue}
 ];
}
// Integration contract:
// 1. Verify exact synthetic session ownership and save its original not_after.
// 2. Set a bounded test deadline only in disposable CI, then commit it.
// 3. Start the blocker, sample the database clock, require the worker to be
//    blocked by that transaction before the deadline (pg_blocking_pids).
// 4. Wait for database clock >= the exact session deadline, with continuous
//    observed blocking, then roll back the blocker; worker must deny.
// 5. Assert exact persisted proof state, account/preferences and cascade
//    state. Restore exact original session deadline in finally; verify it.
// 6. Require a separate positive control with a fresh session. An arbitrary
//    permission failure, lock timeout, absent session or missing proof is
//    not sufficient evidence of expiration behavior.
