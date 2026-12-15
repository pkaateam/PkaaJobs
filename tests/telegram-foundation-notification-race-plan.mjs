// Review-only composed account/notification race acceptance. No transport.
// Each case requires fresh disposable split-owner and notification DDL,
// separate restricted callers, provider-verified synthetic accounts and
// exact persisted outcomes. A committed authorization is not a send.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationNotificationRacePlan({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);assert.notEqual(candidate.session_id,employer.session_id);
 const q=s=>"'"+s+"'";
 const id=n=>q('00000000-0000-4000-8000-'+String(n).padStart(12,'0'))+'::uuid';
 const c=q(candidate.sub),e=q(employer.sub),session=q(candidate.session_id);
 const proof=id(2101),event=id(2102),receipt=id(2103),otherEvent=id(2104),otherReceipt=id(2105);
 const ctx="SET LOCAL request.jwt.claims="+q(JSON.stringify({sub:candidate.sub,session_id:candidate.session_id,role:'authenticated',is_anonymous:false}))+"; SET LOCAL request.jwt.claim.sub="+c+";";
 const tx=(role,expr,claims='')=>"BEGIN; SET LOCAL statement_timeout='15s'; "+claims+" SET LOCAL ROLE "+role+"; SELECT "+expr+"; COMMIT;";
 const account=expr=>tx('pkaa_fixture_tg_foundation_exec_race',expr,ctx);
 const notice=(r=receipt,v=event,chat=951,locale='en',kind='recruitment_status')=>tx('pkaa_fixture_tg_foundation_notice_race',"(private.telegram_user_notice_authorize("+r+","+v+","+chat+","+q(kind)+","+q(locale)+")->>'status')");
 const seedProof=(op,extra='')=>"INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES("+proof+","+c+","+session+",'candidate',"+q(op)+",private.telegram_operation_digest("+c+","+session+",'candidate',"+q(op)+extra+"),transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes');";
 const seed="INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES("+c+",951),("+e+",952); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES("+c+",false,'en'),("+e+",false,'en'); UPDATE private.telegram_notification_preferences SET enabled=true WHERE user_id IN ("+c+","+e+"); INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at) VALUES("+event+",'user',"+c+",'recruitment_status',clock_timestamp()),("+otherEvent+",'user',"+e+",'recruitment_submission',clock_timestamp()); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+receipt+",'user',"+event+"),("+otherReceipt+",'user',"+otherEvent+");";
 const lock="SELECT 1 FROM auth.users WHERE id="+c+" FOR UPDATE;";
 const spent="SELECT count(*)=1 AND count(*) FILTER(WHERE proof_id="+proof+" AND consumed_at IS NOT NULL AND revoked_at IS NULL)=1 FROM private.telegram_reauthentication_proofs;";
 const preserved="SELECT count(*)=1 FROM private.telegram_account_links WHERE user_id="+e+" AND telegram_user_id=952; SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE user_id="+e+" AND enabled AND locale='en'; SELECT count(*)=1 FROM private.telegram_notification_queue WHERE event_id="+otherEvent+" AND user_id="+e+"; SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE receipt_id="+otherReceipt+" AND event_id="+otherEvent+" AND authorized_at IS NULL AND outcome='claimed';";
 const removed="SELECT count(*)=0 FROM private.telegram_account_links WHERE user_id="+c+"; SELECT count(*)=0 FROM private.telegram_notification_preferences WHERE user_id="+c+"; SELECT count(*)=0 FROM private.telegram_notification_queue WHERE event_id="+event+"; SELECT count(*)=0 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt+";";
 const receiptState=authorized=>"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt+" AND event_id="+event+" AND outcome='claimed' AND authorized_at IS "+(authorized?'NOT NULL':'NULL')+";";
 const preference=enabled=>"SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE user_id="+c+" AND enabled="+enabled+" AND locale='en';";
 // The database stamps consent with clock_timestamp(), so explicit event
 // timestamps must follow consent even within a single fixture transaction.
 // Re-consent must not resurrect a previously queued receipt.
 const reconsentExpr="private.telegram_execute_foundation_preferences("+id(2106)+","+session+",'candidate',true,'en')";
 // The runner observes only the last SQL result. Assert the preceding
 // mutation inside its own transaction so a denial cannot pass as re-consent.
 const reconsent=account(reconsentExpr).replace("SELECT "+reconsentExpr+";","DO $reconsent$ BEGIN IF "+reconsentExpr+" IS DISTINCT FROM true THEN RAISE EXCEPTION 'Foundation re-consent failed'; END IF; END $reconsent$;");
 const reconsentProof="INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES("+id(2106)+","+c+","+session+",'candidate','preferences',private.telegram_operation_digest("+c+","+session+",'candidate','preferences',null,null,null,true,'en'),transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes');";
 const reconsentState="SELECT count(*)=1 FROM private.telegram_notification_preferences p JOIN private.telegram_notification_queue q ON q.user_id=p.user_id WHERE p.user_id="+c+" AND p.enabled AND p.locale='en' AND p.consent_since>q.created_at AND q.event_id="+event+"; SELECT count(*)=1 FROM private.telegram_reauthentication_proofs WHERE proof_id="+id(2106)+" AND consumed_at IS NOT NULL AND revoked_at IS NULL;";
 // Positive control after renewed consent: a genuinely new event can be
 // authorized, while the original receipt stays in its previous state.
 const newEvent=id(2107),newReceipt=id(2108);
 const freshAfterReconsent="INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at) VALUES("+newEvent+",'user',"+c+",'recruitment_status',clock_timestamp()); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+newReceipt+",'user',"+newEvent+");";
 const freshState="SELECT count(*)=1 FROM private.telegram_delivery_receipts r JOIN private.telegram_notification_queue q ON q.bot_role=r.bot_role AND q.event_id=r.event_id JOIN private.telegram_notification_preferences p ON p.user_id=q.user_id WHERE r.receipt_id="+newReceipt+" AND q.event_id="+newEvent+" AND q.user_id="+c+" AND q.created_at>=p.consent_since AND r.authorized_at IS NOT NULL AND r.outcome='claimed';";
 const oldDeniedExpr="(private.telegram_user_notice_authorize("+receipt+","+event+",951,'recruitment_status','en')->>'status')";
 const oldDenied=notice().replace("SELECT "+oldDeniedExpr+";","DO $old$ BEGIN IF "+oldDeniedExpr+" IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'Old consent receipt admitted'; END IF; END $old$;");
 const unlink=account("private.telegram_execute_foundation_unlink("+proof+","+session+",'candidate')");
 const withdraw=account("private.telegram_execute_foundation_preferences("+proof+","+session+",'candidate',false,'en')");
 return [
  {name:'authorization-vs-unlink',seed:seed+seedProof('unlink'),blocker:lock,queries:[notice(),unlink],allowed:[['authorized','t'],['denied','t']],verify:spent+removed+preserved,after:notice(),afterExpected:'denied',verifyAfter:removed+preserved},
  {name:'authorization-vs-consent-withdrawal',seed:seed+seedProof('preferences',",null,null,null,false,'en'")+reconsentProof,blocker:lock,queries:[notice(),withdraw],allowed:[['authorized','t'],['denied','t']],verifyByOutcome:[{outcome:['authorized','t'],sql:spent.replace('count(*)=1 AND','count(*)=2 AND')+preference(false)+receiptState(true)+preserved},{outcome:['denied','t'],sql:spent.replace('count(*)=1 AND','count(*)=2 AND')+preference(false)+receiptState(false)+preserved}],after:reconsent+oldDenied+'BEGIN; '+freshAfterReconsent+' COMMIT;'+notice(newReceipt,newEvent),afterExpected:'authorized',verifyAfter:reconsentState+freshState+preserved},
  {name:'cross-account-receipt-substitution',seed,queries:[notice(otherReceipt,event),notice(receipt,otherEvent,952,'en','recruitment_submission')],allowed:[['uncertain','uncertain']],verify:receiptState(false)+preserved},
  {name:'authorization-duplicate',seed,blocker:lock,queries:[notice(),notice()],allowed:[['authorized','uncertain'],['uncertain','authorized']],verify:receiptState(true)+preserved,after:notice(),afterExpected:'uncertain',verifyAfter:receiptState(true)+preserved}
 ];
}
// Runner must grant only account entry points and user authorization to
// distinct synthetic callers. Require positive authorization controls and
// observed actor lock waits; no owner-level execution or generic table ACL.
// Revoke fixture grants and remove only enumerated disposable objects.
// Authorization preceding unlink may have committed; this does NOT prove
// transport cancellation after commit. That remains an independent gate.
