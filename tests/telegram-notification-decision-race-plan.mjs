// Disposable-only atomic decision concurrency scenarios. No live transport.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramNotificationDecisionRacePlan({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const actor=candidate.sub;
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const event=id(1601),ur=id(1602),fr=id(1603),next=id(1604),nr=id(1605);
 const receipt=b=>b==='user'?ur:fr;
 const caller=b=>'pkaa_fixture_tg_'+b+'_decision';
 const tx=(b,q)=>"BEGIN; SET LOCAL statement_timeout='15s'; SET LOCAL ROLE "+caller(b)+"; SELECT "+q+"; COMMIT;";
 const decision=(b,r=receipt(b),e=event)=>"private.telegram_"+b+"_notice_decide("+r+","+e+","+(b==='user'?"951,'recruitment_status','km'":"999,'ci_result','en',999")+")";
 const status=(b,r,e)=>"("+decision(b,r,e)+")->>'status'";
 const complete=(b,out)=>"private.telegram_"+b+"_notice_complete("+receipt(b)+",'"+out+"')";
 const userSeed="INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES('"+actor+"',951); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES('"+actor+"',true,'km'); INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+event+",'user','"+actor+"','recruitment_status'),("+next+",'user','"+actor+"','recruitment_status'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+ur+",'user',"+event+"),("+nr+",'user',"+next+");";
 const founderSeed="INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+event+",'founder',null,'ci_result'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+fr+",'founder',"+event+");";
 const seed=b=>b==='user'?userSeed:founderSeed;
 const lock=b=>"SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt(b)+" FOR UPDATE;";
 const row=(b,c)=>"SELECT count(*)=1 FROM private.telegram_delivery_receipts WHERE receipt_id="+receipt(b)+" AND event_id="+event+" AND bot_role='"+b+"' AND ("+c+");";
 const expire=b=>"UPDATE private.telegram_notification_queue SET created_at=clock_timestamp()-interval '25 hours' WHERE event_id="+event+" AND bot_role='"+b+"';";
 const actorLock="SELECT 1 FROM auth.users WHERE id='"+actor+"' FOR UPDATE;";
 const revoke="BEGIN; SET LOCAL statement_timeout='15s'; "+actorLock+" WITH changed AS (UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='"+actor+"' RETURNING 1) SELECT count(*)=1 FROM changed; COMMIT;";
 const cases=[];
 for(const b of ['user','founder']){
  const a=tx(b,status(b));
  cases.push(
   {name:b+'-duplicate-decision',seed:seed(b),blocker:lock(b),queries:[a,a],allowed:[['authorized','uncertain'],['uncertain','authorized']],verify:row(b,"outcome='claimed' AND authorized_at IS NOT NULL"),after:tx(b,"("+status(b)+")='uncertain'")},
   {name:b+'-duplicate-expiry-denial',seed:seed(b)+expire(b),blocker:lock(b),queries:[a,a],allowed:[['not_sent','uncertain'],['uncertain','not_sent']],verify:row(b,"outcome='not_sent' AND authorized_at IS NULL"),after:tx(b,"("+status(b)+")='uncertain'")},
   {name:b+'-expired-authorized-receipt',seed:seed(b)+expire(b)+"UPDATE private.telegram_delivery_receipts SET authorized_at=clock_timestamp()-interval '1 hour' WHERE receipt_id="+receipt(b)+";",queries:[a,a],allowed:[['uncertain','uncertain']],verify:row(b,"outcome='claimed' AND authorized_at IS NOT NULL")},
   {name:b+'-decision-vs-completion',seed:seed(b),queries:[a,tx(b,complete(b,'delivered'))],allowed:[['authorized','f'],['authorized','t']],verifyByOutcome:[{outcome:['authorized','f'],sql:row(b,"outcome='claimed' AND authorized_at IS NOT NULL")},{outcome:['authorized','t'],sql:row(b,"outcome='delivered' AND authorized_at IS NOT NULL")}]},
   {name:b+'-expired-decision-vs-completion',seed:seed(b)+expire(b),queries:[a,tx(b,complete(b,'delivered'))],allowed:[['not_sent','f']],verify:row(b,"outcome='not_sent' AND authorized_at IS NULL")}
  );
 }
 cases.push(
  {name:'decision-vs-consent-revocation',seed:userSeed,blocker:actorLock,queries:[tx('user',status('user')),revoke],allowed:[['authorized','t'],['uncertain','t']],verifyByOutcome:[{outcome:['authorized','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NOT NULL")},{outcome:['uncertain','t'],sql:row('user',"outcome='claimed' AND authorized_at IS NULL")}].map(x=>({...x,sql:x.sql+" SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE user_id='"+actor+"' AND NOT enabled;"})),after:tx('user',"("+status('user',nr,next)+")='uncertain'")},
  {name:'shared-event-decision-isolation',seed:userSeed+founderSeed,queries:[tx('user',status('user')),tx('founder',status('founder'))],allowed:[['authorized','authorized']],verify:"SELECT count(*)=2 AND count(DISTINCT bot_role)=2 FROM private.telegram_delivery_receipts WHERE event_id="+event+" AND outcome='claimed' AND authorized_at IS NOT NULL;"},
  {name:'cross-bot-receipt-substitution',seed:userSeed+founderSeed+expire('user')+expire('founder'),queries:[tx('user',status('user',fr,event)),tx('founder',status('founder',ur,event))],allowed:[['uncertain','uncertain']],verify:"SELECT count(*)=2 FROM private.telegram_delivery_receipts WHERE event_id="+event+" AND outcome='claimed' AND authorized_at IS NULL;"}
 );
 return cases;
}
// Runner must preserve actual ordered string/boolean statuses, verify every
// SQL check, and grant only decide and complete to test-only callers.
// Do not grant raw authorize/deny. No claim of real transport safety.
// Expiry fixtures are synthetic; a timed expiry-boundary race needs separate
// deterministic clock/boundary instrumentation, not a flaky wall-clock sleep.
