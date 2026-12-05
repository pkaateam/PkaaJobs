import assert from 'node:assert/strict';
import {notificationAnalyticsFilter as window,projectFounderNotificationAnalytics as project,exportFounderNotificationAnalyticsCsv as csv,createFounderNotificationAnalyticsClient as create} from '../client/proposals/founder-notification-analytics-client.mjs';
import {summarizeFounderNotificationAnalytics as summarize} from '../server/proposals/telegram-founder-notification-analytics.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const filter={startDate:'2026-11-30',endDate:'2027-01-02',period:'month'};
const row=(n,day,outcome,kind)=>({receiptId:id(n),eventId:id(n+100),botRole:'founder',kind,outcome,createdAt:day+'T00:00:00.000001Z',authorizedAt:['delivered','uncertain'].includes(outcome)?day+'T00:00:00.000002Z':null});
const rows=[row(1,'2026-11-30','claimed','daily_report'),row(2,'2026-12-01','delivered','ci_result'),row(3,'2026-12-01','uncertain','security_alert')];
const report=summarize({...filter,rows,complete:true}),expected=project(report,filter);
assert.equal(expected.totals.receiptCount,3);assert.equal(expected.totals.manualReviewRequired,2);
assert.deepEqual(expected.buckets.map(b=>b.receiptCount),[1,2,0]);
assert.ok(Object.isFrozen(expected.totals.outcomes));assert.deepEqual(window(filter).buckets,expected.buckets.map(({startDate,endDate})=>({startDate,endDate})));
for(const change of [r=>r.deliveryEnabled=true,r=>r.timeZone='Asia/Phnom_Penh',r=>r.buckets.reverse(),r=>r.buckets.pop(),r=>r.buckets[0].manualReviewRequired=0,r=>r.totals.receiptCount=5,r=>r.totals.categories.extra=0,r=>{r.totals.categories.daily_report=0;r.totals.categories.security_alert=2;},r=>r.buckets[0].outcomes.claimed=-1]){const bad=structuredClone(report);change(bad);assert.throws(()=>project(bad,filter));}
for(const invalid of [{...filter,actorId:id(50)},{...filter,startDate:'2026-02-30'},{...filter,endDate:filter.startDate},{...filter,period:'week'},{...filter,startDate:'2020-01-01',period:'day'}])assert.throws(()=>window(invalid));
const file=csv({...report,privateNote:'=PRIVATE',buckets:report.buckets.map(b=>({...b,rawId:id(1)}))},filter);assert.equal(file.recordCount,3);assert.equal(file.content.trim().split('\r\n').length,4);assert.match(file.content,/reservation_cohort_current_outcome,2026-12-01,2027-01-01,2/);assert.doesNotMatch(file.content,/PRIVATE|rawId|00000000/);
const origin='https://fixture.invalid',founderId=id(50),initial={owner:founderId,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,calls=[],mode='normal',pending;
const config={origin,founderId,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 calls.push({url,options});if(mode==='pending')await new Promise(resolve=>pending=resolve);
 return new Response(mode==='oversize'?' '.repeat(262145):JSON.stringify({status:'ok',report:mode==='unsafe'?{...report,mutationEnabled:true}:report}),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>create(config).load(filter));assert.equal(calls.length,0);
const client=create({...config,enabled:true});assert.deepEqual(await client.load(filter),expected);
assert.equal(calls[0].url,origin+'/business-admin/notification-analytics');assert.deepEqual(JSON.parse(calls[0].options.body),filter);assert.equal(calls[0].options.credentials,'omit');
for(const scenario of ['unsafe','oversize']){mode=scenario;await assert.rejects(()=>client.load(filter));}
session={...initial,owner:id(51)};const before=calls.length;await assert.rejects(()=>client.load(filter));assert.equal(calls.length,before);
session=initial;mode='pending';let task=client.load(filter);await new Promise(resolve=>setImmediate(resolve));client.cancel();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).options.signal.aborted,true);
task=client.load(filter);await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};client.sync();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).options.signal.aborted,true);
console.log('PASS founder historical notification browser: aggregate reconciliation, UTC windows, CSV privacy, bounded transport and session isolation');

 // Denied analytics responses must be disposed without reading or parsing.
 for(const failure of ['stale-session','wrong-content-type','non-success']){
  session={...initial,generation:10};let unreadAnalyticsCancelled=0;
  const denied=create({...config,enabled:true,fetchImpl:async()=>{
   if(failure==='stale-session')session={...session,generation:11};
   const stream=new ReadableStream({cancel(){unreadAnalyticsCancelled++;}});
   return new Response(stream,{status:failure==='non-success'?403:200,headers:{'content-type':failure==='wrong-content-type'?'text/plain':'application/json'}});
  }});
  await assert.rejects(()=>denied.load(filter));assert.equal(unreadAnalyticsCancelled,1);
 }
 console.log('PASS founder analytics denied response stream disposal');

