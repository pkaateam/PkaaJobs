// Review-only restricted lifecycle race scenarios for disposable PostgreSQL.
// Require actual wrapper-owner grants to separate synthetic callers, two
// independent connections, observed contention and exact persisted outcomes.
// No network transport; no live grants or production suspension operations.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramNotificationLifecycleRacePlan({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const actor=candidate.sub;
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const event=id(1301),ur=id(1302),fr=id(1303),next=id(1304),nr=id(1305);
 const caller=b=>'pkaa_fixture_tg_'+b+'_life';
 const tx=(b,q)=>"BEGIN; SET LOCAL statement_timeout='15s'; "+(b?"SET LOCAL ROLE "+caller(b)+"; ":"")+"SELECT "+q+"; COMMIT;";
 const auth=(b,r=b==='user'?ur:fr,e=event)=>"(private.telegram_"+b+"_notice_authorize("+r+","+e+","+(b==='user'?"951,'recruitment_status','km'":"999,'ci_result','en',999")+")->>'status')='authorized'";
 const deny=(b,r=b==='user'?ur:fr,e=event)=>"(private.telegram_"+b+"_notice_deny("+r+","+e+")->>'status')='not_sent'";
 const complete=(b,out,r=b==='user'?ur:fr)=>"private.telegram_"+b+"_notice_complete("+r+",'"+out+"')";
 const userSeed="INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES('"+actor+"',951); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES('"+actor+"',true,'km'); INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+event+",'user','"+actor+"','recruitment_status'),("+next+",'user','"+actor+"','recruitment_status'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+ur+",'user',"+event+"),("+nr+",'user',"+next+");";
 const founderSeed="INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+event+",'founder',null,'ci_result'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+fr+",'founder',"+event+");";
 const seed=b=>b==='user'?userSeed:founderSeed;
 const receipt=b=>b==='user'?ur:fr;
 const lock=b=>"SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt(b)+" FOR UPDATE;";
 const row=(b,condition)=>"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt(b)+" AND bot_role='"+b+"' AND ("+condition+");";
 const actorLock="SELECT 1 FROM auth.users WHERE id='"+actor+"' FOR UPDATE;";
 // The mutation transaction takes the same account lock as authorization.
 // Both mutation queries return a boolean as their final output line.
 const mutation=q=>"BEGIN; SET LOCAL statement_timeout='15s'; "+actorLock+" "+q+"; COMMIT;";
 const revoke="WITH changed AS (UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='"+actor+"' RETURNING 1) SELECT count(*)=1 FROM changed";
 // Hold the same actor lock across revoke and re-enable. The old event
 // must remain ineligible even though the final preference is enabled.
 const renew="UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='"+actor+"'; SELECT pg_catalog.pg_sleep(0.01); WITH changed AS (UPDATE private.telegram_notification_preferences SET enabled=true WHERE user_id='"+actor+"' RETURNING 1) SELECT count(*)=1 FROM changed";
 const renewedState=" SELECT count(*)=1 FROM private.telegram_notification_preferences p JOIN private.telegram_notification_queue q ON q.user_id=p.user_id WHERE p.user_id='"+actor+"' AND p.enabled AND q.bot_role='user' AND q.event_id="+event+" AND p.consent_since>q.created_at;";
 const suspend="WITH changed AS (INSERT INTO private.account_access_state(user_id,suspended) VALUES('"+actor+"',true) ON CONFLICT(user_id) DO UPDATE SET suspended=true RETURNING 1) SELECT count(*)=1 FROM changed";
 // Preserve the worker order in these assertions: sorted results alone
 // cannot distinguish authorization winning from denial winning.
 const cases=[];
 for(const b of ['user','founder']){
  cases.push(
   {name:b+'-duplicate-authorization',seed:seed(b),blocker:lock(b),queries:[tx(b,auth(b)),tx(b,auth(b))],allowed:[['t','f'],['f','t']],verify:row(b,"outcome='claimed' AND authorized_at IS NOT NULL"),after:tx(b,"NOT ("+auth(b)+")")},
   {name:b+'-authorization-vs-denial',seed:seed(b),blocker:lock(b),queries:[tx(b,auth(b)),tx(b,deny(b))],allowed:[['t','f'],['f','t']],verifyByOutcome:[{outcome:['t','f'],sql:row(b,"outcome='claimed' AND authorized_at IS NOT NULL")},{outcome:['f','t'],sql:row(b,"outcome='not_sent' AND authorized_at IS NULL")}],after:tx(b,"NOT ("+auth(b)+") AND NOT ("+deny(b)+")")},
   // Completion may evaluate an unattempted row as ineligible before
   // acquiring a lock; do not require both workers to wait in this case.
   {name:b+'-authorization-vs-completion',seed:seed(b),queries:[tx(b,auth(b)),tx(b,complete(b,'delivered'))],allowed:[['t','f'],['t','t']],verifyByOutcome:[{outcome:['t','f'],sql:row(b,"outcome='claimed' AND authorized_at IS NOT NULL")},{outcome:['t','t'],sql:row(b,"outcome='delivered' AND authorized_at IS NOT NULL")}]},
   {name:b+'-terminal-completion-race',seed:seed(b)+"UPDATE private.telegram_delivery_receipts SET authorized_at=clock_timestamp() WHERE receipt_id="+receipt(b)+";",blocker:lock(b),queries:[tx(b,complete(b,'delivered')),tx(b,complete(b,'uncertain'))],allowed:[['t','f'],['f','t']],verifyByOutcome:[{outcome:['t','f'],sql:row(b,"outcome='delivered' AND authorized_at IS NOT NULL")},{outcome:['f','t'],sql:row(b,"outcome='uncertain' AND authorized_at IS NOT NULL")}],after:tx(b,"NOT ("+complete(b,'not_sent')+")")}
  );
 }
 cases.push(
  {name:'consent-revocation-vs-authorization',seed:userSeed,blocker:actorLock,queries:[tx('user',auth('user')),mutation(revoke)],allowed:[['f','t'],['t','t']],verifyByOutcome:[{outcome:['f','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NULL")+" SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE user_id='"+actor+"' AND NOT enabled;"},{outcome:['t','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NOT NULL")+" SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE user_id='"+actor+"' AND NOT enabled;"}],after:tx('user',"(private.telegram_user_notice_authorize("+nr+","+next+",951,'recruitment_status','km')->>'status')='denied'")},
  {name:'consent-renewal-vs-authorization',seed:userSeed,blocker:actorLock,queries:[tx('user',auth('user')),mutation(renew)],allowed:[['f','t'],['t','t']],verifyByOutcome:[{outcome:['f','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NULL")+renewedState},{outcome:['t','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NOT NULL")+renewedState}],after:tx('user',"(private.telegram_user_notice_authorize("+nr+","+next+",951,'recruitment_status','km')->>'status')='denied'")},
  // A link created after the source event cannot authorize the old event.
  {name:'post-event-link-time-denial',seed:userSeed+"UPDATE private.telegram_account_links SET linked_at=clock_timestamp()+interval '1 second' WHERE user_id='"+actor+"';",queries:[tx('user',auth('user')),tx('user',auth('user',nr,next))],allowed:[['f','f']],verify:"SELECT count(*)=2 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND receipt_id IN ("+ur+","+nr+") AND outcome='claimed' AND authorized_at IS NULL;"},
  {name:'suspension-vs-authorization',seed:userSeed,blocker:actorLock,queries:[tx('user',auth('user')),mutation(suspend)],allowed:[['f','t'],['t','t']],verifyByOutcome:[{outcome:['f','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NULL")+" SELECT count(*)=1 FROM private.account_access_state WHERE user_id='"+actor+"' AND suspended;"},{outcome:['t','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NOT NULL")+" SELECT count(*)=1 FROM private.account_access_state WHERE user_id='"+actor+"' AND suspended;"}],after:tx('user',"(private.telegram_user_notice_authorize("+nr+","+next+",951,'recruitment_status','km')->>'status')='denied'"),requiresFreshAccessState:true},
  {name:'shared-event-cross-bot-authorization',seed:userSeed+founderSeed,queries:[tx('user',auth('user')),tx('founder',auth('founder'))],allowed:[['t','t']],verify:"SELECT count(*)=2 AND count(DISTINCT bot_role)=2 FROM private.telegram_delivery_receipts WHERE event_id="+event+" AND outcome='claimed' AND authorized_at IS NOT NULL;"},
  {name:'cross-bot-denial-and-completion',seed:userSeed+founderSeed,queries:[tx('user',deny('user',fr)),tx('founder',complete('founder','delivered',ur))],allowed:[['f','f']],verify:"SELECT count(*)=2 FROM private.telegram_delivery_receipts WHERE event_id="+event+" AND outcome='claimed' AND authorized_at IS NULL;"}
 );
 return cases;
}
// Runner must require every SQL verification output to be true, preserve
// positional outcomes, provision only scoped fixture grants, and refuse
// any pre-existing synthetic access-state row before suspension testing.
