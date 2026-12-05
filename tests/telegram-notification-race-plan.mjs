// Disposable owner-level tests; no external delivery or real Telegram identity.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function telegramNotificationRacePlan({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const owner=candidate.sub,session=candidate.session_id;
 const event='00000000-0000-4000-8000-000000000501',next='00000000-0000-4000-8000-000000000502';
 const claims=JSON.stringify({sub:owner,session_id:session,role:'authenticated',is_anonymous:false});
 const tx=q=>"BEGIN; SET LOCAL statement_timeout='15s'; SET LOCAL request.jwt.claims='"+claims+"'; SET LOCAL request.jwt.claim.sub='"+owner+"'; SELECT "+q+"; COMMIT;";
 const claim=id=>"(private.telegram_claim_user_notification('"+id+"')->>'status')='claimed'";
 const seed="INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES ('"+owner+"',601); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES ('"+owner+"',true,'km'); INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES ('"+event+"','user','"+owner+"','recruitment_status'),('"+next+"','user','"+owner+"','recruitment_status');";
 return [
 {name:'user-notification-claim',seed,queries:[tx(claim(event)),tx(claim(event))],allowed:[['f','t']],verify:"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE event_id='"+event+"' AND bot_role='user' AND outcome='claimed';"},
 {name:'unlink-vs-claim',seed,queries:[tx(claim(event)),tx("private.telegram_unlink_account('"+session+"','candidate')")],allowed:[['f','t'],['t','t']],verify:"SELECT NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='"+owner+"') AND NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='"+owner+"') AND NOT EXISTS(SELECT 1 FROM private.telegram_notification_queue WHERE user_id='"+owner+"') AND NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts);",after:tx("NOT ("+claim(next)+")")},
 {name:'consent-revocation-vs-claim',seed,queries:[tx(claim(event)),tx("private.telegram_set_notification_preferences('"+session+"','candidate',false,'km')")],allowed:[['f','t'],['t','t']],verify:"SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE user_id='"+owner+"' AND NOT enabled;",after:tx("NOT ("+claim(next)+")")}
 ];
}
