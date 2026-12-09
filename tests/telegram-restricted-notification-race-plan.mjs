// Restricted notification concurrency plans. Execute only on disposable
// PostgreSQL with both notification capabilities installed, never live.
// Runner must seed each scenario independently, use two physical connections,
// prove lock contention for competing claims and verify cleanup after commit.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramRestrictedNotificationRacePlan({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const actor=candidate.sub;
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const event=id(971),next=id(972),receipt=id(973),otherReceipt=id(974);
 const userRole='pkaa_fixture_tg_user_notice',founderRole='pkaa_fixture_tg_founder_notice';
 const tx=(role,q)=>"BEGIN; SET LOCAL statement_timeout='15s'; "+(role?"SET LOCAL ROLE "+role+"; ":"")+"SELECT "+q+"; COMMIT;";
 const userClaim=e=>"(private.telegram_user_notice_claim("+e+")->>'status')='claimed'";
 const founderClaim=e=>"(private.telegram_founder_notice_claim("+e+",999)->>'status')='claimed'";
 const userSeed="INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES('"+actor+"',971); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES('"+actor+"',true,'km'); INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+event+",'user','"+actor+"','recruitment_status'),("+next+",'user','"+actor+"','recruitment_status');";
 const founderSeed="INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+event+",'founder',null,'ci_result');";
 const rowLock=(bot)=>"SELECT 1 FROM private.telegram_notification_queue WHERE bot_role='"+bot+"' AND event_id="+event+" FOR UPDATE;";
 const actorLock="SELECT 1 FROM auth.users WHERE id='"+actor+"' FOR UPDATE;";
 const revoke="WITH changed AS (UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='"+actor+"' RETURNING 1) SELECT count(*)=1 FROM changed";
 const unlink="WITH changed AS (DELETE FROM private.telegram_account_links WHERE user_id='"+actor+"' RETURNING 1) SELECT count(*)=1 FROM changed";
 const suspend="WITH changed AS (INSERT INTO private.account_access_state(user_id,suspended) VALUES('"+actor+"',true) ON CONFLICT(user_id) DO UPDATE SET suspended=true RETURNING 1) SELECT count(*)=1 FROM changed";
 // Synthetic administrative state transitions deliberately use the existing
 // actor lock, not public suspension controls. Restore prior fixture state
 // after each scenario; never reset unrelated account access records.
 const mutation=q=>"BEGIN; SET LOCAL statement_timeout='15s'; "+actorLock+" "+q+"; COMMIT;";
 const persistedClaim=expected=>"SELECT (SELECT count(*) FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id="+event+" AND outcome='claimed')="+(expected==='t'?1:0)+" AND NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id="+next+");";
 const terminalSeed=userSeed+founderSeed+"INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+receipt+",'user',"+event+"),("+otherReceipt+",'founder',"+event+");";
 return [
 {name:'restricted-user-duplicate-claim',seed:userSeed,blocker:actorLock,queries:[tx(userRole,userClaim(event)),tx(userRole,userClaim(event))],allowed:[['f','t']],verify:"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id="+event+" AND outcome='claimed';"},
 {name:'restricted-founder-duplicate-claim',seed:founderSeed,blocker:rowLock('founder'),queries:[tx(founderRole,founderClaim(event)),tx(founderRole,founderClaim(event))],allowed:[['f','t']],verify:"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE bot_role='founder' AND event_id="+event+" AND outcome='claimed';"},
 {name:'restricted-shared-event-isolation',seed:userSeed+founderSeed,queries:[tx(userRole,userClaim(event)),tx(founderRole,founderClaim(event))],allowed:[['t','t']],verify:"SELECT count(*)=2 AND count(DISTINCT bot_role)=2 AND count(DISTINCT receipt_id)=2 FROM private.telegram_delivery_receipts WHERE event_id="+event+";"},
 {name:'restricted-consent-revocation-vs-claim',seed:userSeed,blocker:actorLock,queries:[tx(userRole,userClaim(event)),mutation(revoke)],allowed:[['f','t'],['t','t']],verify:"SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE user_id='"+actor+"' AND NOT enabled;",verifyOutcome:persistedClaim,after:tx(userRole,"NOT ("+userClaim(next)+")")},
 {name:'restricted-unlink-vs-claim',seed:userSeed,blocker:actorLock,queries:[tx(userRole,userClaim(event)),mutation(unlink)],allowed:[['f','t'],['t','t']],verify:"SELECT NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='"+actor+"') AND NOT EXISTS(SELECT 1 FROM private.telegram_notification_queue WHERE user_id='"+actor+"') AND NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts);",after:tx(userRole,"NOT ("+userClaim(next)+")")},
 {name:'restricted-suspension-vs-claim',seed:userSeed,blocker:actorLock,queries:[tx(userRole,userClaim(event)),mutation(suspend)],allowed:[['f','t'],['t','t']],verify:"SELECT count(*)=1 FROM private.account_access_state WHERE user_id='"+actor+"' AND suspended;",verifyOutcome:persistedClaim,after:tx(userRole,"NOT ("+userClaim(next)+")"),requiresAccessStateRestore:true},
 {name:'restricted-terminal-completion-race',seed:terminalSeed,blocker:"SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt+" FOR UPDATE;",queries:[tx(userRole,"private.telegram_user_notice_complete("+receipt+",'delivered')"),tx(userRole,"private.telegram_user_notice_complete("+receipt+",'uncertain')")],allowed:[['f','t']],verify:"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt+" AND outcome IN ('delivered','uncertain');",verifyOutcome:expected=>"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt+" AND outcome='"+(expected==='t'?'delivered':'uncertain')+"';",after:tx(userRole,"NOT private.telegram_user_notice_complete("+receipt+",'not_sent')")},
 {name:'restricted-founder-terminal-completion-race',seed:terminalSeed,blocker:"SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id="+otherReceipt+" FOR UPDATE;",queries:[tx(founderRole,"private.telegram_founder_notice_complete("+otherReceipt+",'delivered')"),tx(founderRole,"private.telegram_founder_notice_complete("+otherReceipt+",'uncertain')")],allowed:[['f','t']],verify:"SELECT (SELECT count(*) FROM private.telegram_delivery_receipts WHERE receipt_id="+otherReceipt+" AND bot_role='founder' AND outcome IN ('delivered','uncertain'))=1 AND (SELECT count(*) FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt+" AND bot_role='user' AND outcome='claimed')=1;",verifyOutcome:expected=>"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE receipt_id="+otherReceipt+" AND outcome='"+(expected==='t'?'delivered':'uncertain')+"';",after:tx(founderRole,"NOT private.telegram_founder_notice_complete("+otherReceipt+",'not_sent')")},
 {name:'restricted-cross-bot-terminal-isolation',seed:terminalSeed,queries:[tx(userRole,"private.telegram_user_notice_complete("+otherReceipt+",'delivered')"),tx(founderRole,"private.telegram_founder_notice_complete("+receipt+",'delivered')")],allowed:[['f','f']],verify:"SELECT count(*)=2 FROM private.telegram_delivery_receipts WHERE event_id="+event+" AND outcome='claimed';"}
 ];
}
// Fixture caller grants must be temporary and limited to role-fixed wrappers.
// No delivery is sent. These tests do not prove safety after claim commit.
