import assert from 'node:assert/strict';
import {notificationAnalyticsWindow as window,summarizeFounderNotificationAnalytics as summarize} from '../server/proposals/telegram-founder-notification-analytics.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const make=(n,day,outcome,kind='daily_report')=>({receiptId:id(n),eventId:id(n+100),botRole:'founder',kind,outcome,createdAt:day+'T23:59:59.999999Z',authorizedAt:['delivered','uncertain'].includes(outcome)?'2027-01-02T00:00:00.000000Z':null,privateNote:'PRIVATE'});
const rows=[make(1,'2026-11-30','claimed'),make(2,'2026-12-01','delivered','ci_result'),make(3,'2026-12-01','uncertain','security_alert'),make(4,'2027-01-01','not_sent','infrastructure_alert')];
const input={startDate:'2026-11-30',endDate:'2027-01-02',period:'month',rows,complete:true};
const result=summarize(input);
assert.equal(result.timeZone,'UTC');assert.equal(result.totals.receiptCount,4);
assert.deepEqual(result.buckets.map(b=>[b.startDate,b.endDate,b.receiptCount]),[['2026-11-30','2026-12-01',1],['2026-12-01','2027-01-01',2],['2027-01-01','2027-01-02',1]]);
assert.deepEqual(result.totals.outcomes,{claimed:1,delivered:1,not_sent:1,uncertain:1});
assert.deepEqual(result.totals.categories,{ci_result:1,security_alert:1,infrastructure_alert:1,daily_report:1});
assert.equal(result.totals.manualReviewRequired,2);assert.equal(result.buckets[1].manualReviewRequired,1);
assert.ok(Object.isFrozen(result.buckets)&&Object.isFrozen(result.totals.outcomes));
assert.doesNotMatch(JSON.stringify(result),/PRIVATE|receiptId|eventId/);
for(const k of ['deliveryEnabled','retryEnabled','mutationEnabled'])assert.equal(result[k],false);
const empty=summarize({...input,startDate:'2026-12-01',endDate:'2026-12-04',period:'day',rows:[]});
assert.deepEqual(empty.buckets.map(b=>b.receiptCount),[0,0,0]);
assert.deepEqual(window({startDate:'2026-12-31',endDate:'2027-01-02',period:'year'}).buckets,[{startDate:'2026-12-31',endDate:'2027-01-01'},{startDate:'2027-01-01',endDate:'2027-01-02'}]);
for(const invalid of [{complete:false},{rows:[rows[0],rows[0]]},{rows:[rows[0],{...rows[1],eventId:rows[0].eventId}]},{rows:[{...rows[0],botRole:'user'}]},{rows:[{...rows[1],authorizedAt:null}]},{rows:[make(5,'2027-01-02','claimed')]},{startDate:'2026-02-30'},{endDate:'2026-11-30'},{startDate:'2024-01-01',period:'day'},{period:'week'},{rows:Array(10001).fill(rows[0])}])assert.throws(()=>summarize({...input,...invalid}));
console.log('PASS founder notification receipt cohort analytics: UTC boundaries, completeness, outcomes, duplicates and privacy');

import {createFounderNotificationAnalyticsHandler} from '../server/proposals/telegram-founder-notification-analytics-http.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
{
 const founderId=id(500),sessionId=id(501),origin='https://fixture.invalid',token='synthetic.fixture.token',now=()=>Date.parse('2027-01-03T00:00:00Z');
 const filter={startDate:input.startDate,endDate:input.endDate,period:input.period};
 let mode='normal',connections=0,verifications=0,admissions=0,queries=[],released=[];
 const dbRows=rows.map(r=>({receipt_id:r.receiptId,event_id:r.eventId,bot_role:r.botRole,kind:r.kind,outcome:r.outcome,created_at:r.createdAt,authorized_at:r.authorizedAt}));
 const config={enabled:true,origin,founderId,now,authorizeRequest:async credential=>{assert.equal(credential,token);admissions++;return {actorId:mode==='foreign'?id(999):founderId,allowed:mode!=='limited'};},verifyCredential:async credential=>{assert.equal(credential,token);verifications++;return {sub:founderId,session_id:mode==='changed_session'&&verifications>1?id(502):sessionId,role:'authenticated',is_anonymous:false,exp:now()/1000+60};},historyConnect:async()=>{
  connections++;let checks=0;
  return {query:async(sql,params)=>{
   queries.push(sql);
   if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
   if(sql.startsWith('select set_config'))return {rows:[{}]};
   if(sql.startsWith('select id from auth.users'))return {rows:[{id:founderId}]};
   if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='missing_session'?[]:[{id:sessionId}]};
   if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founderId,active:true,administrator:!(mode==='revoked'&&checks===2)}]};}
   if(sql.startsWith('select r.receipt_id')){assert.ok(sql.includes("r.bot_role='founder' and q.user_id is null"));assert.ok(sql.includes('limit 10001'));assert.deepEqual(params,['2026-11-30T00:00:00.000Z','2027-01-02T00:00:00.000Z']);return {rows:mode==='oversize'?Array(10001).fill(dbRows[0]):mode==='mixed'?[{...dbRows[0],bot_role:'user'}]:dbRows};}
   throw Error('Unexpected query');
  },release:async discard=>released.push(discard)};
 }};
 const req=({url=origin+'/business-admin/notification-analytics',headerOrigin=origin,method='POST',credential=token,body=JSON.stringify(filter)}={})=>new Request(url,{method,headers:{origin:headerOrigin,authorization:'Bearer '+credential,'content-type':'application/json'},...(method==='POST'?{body}:{})});
 const handle=createFounderNotificationAnalyticsHandler(config);
 assert.equal((await createFounderNotificationAnalyticsHandler({...config,enabled:false})(req())).status,503);
 assert.equal((await createBusinessAdministrationRouter({enabled:true,origin})(req())).status,503);
 assert.equal((await handle(req({url:'https://foreign.invalid/business-admin/notification-analytics'}))).status,403);
 assert.equal((await handle(req({headerOrigin:'https://foreign.invalid'}))).status,403);
 assert.equal((await handle(req({method:'GET'}))).status,405);assert.equal((await handle(req({credential:'invalid'}))).status,401);assert.equal(admissions,0);
 for(const body of ['null','[]','x'.repeat(513),JSON.stringify({...filter,actorId:id(1)}),JSON.stringify({...filter,endDate:filter.startDate})])assert.equal((await handle(req({body}))).status,400);
 assert.equal(connections,0);
 const response=await handle(req());assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);assert.deepEqual((await response.json()).report,result);assert.deepEqual(released,[false]);assert.equal(verifications,4);
 for(const [scenario,status] of [['foreign',403],['limited',429]]){mode=scenario;assert.equal((await handle(req())).status,status);}
 assert.equal(connections,1);
 for(const scenario of ['missing_session','mixed','oversize','revoked','changed_session']){
  mode=scenario;queries=[];verifications=0;assert.equal((await handle(req())).status,503);assert.equal(released.at(-1),true);
  if(['missing_session','changed_session'].includes(scenario))assert.ok(!queries.some(q=>q.startsWith('select r.receipt_id')));
 }
}
console.log('PASS founder notification analytics API: closed gate, bounded UTC query, complete evidence, session binding and revocation');
