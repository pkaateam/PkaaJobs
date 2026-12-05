import assert from 'node:assert/strict';
import {createExecutiveFinancialClient} from '../client/proposals/executive-financial-client.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
import {executiveSnapshotSql} from '../server/proposals/executive-financial-snapshot.mjs';
import {projectExecutiveFinancialSummary} from '../client/proposals/executive-financial-projection.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0'),founderId=id(1),sessionId=id(2),origin='https://fixture.invalid',token='founder.fixture.token',clock=Date.parse('2026-12-05T03:38:00Z');
const snapshot={captured_at:new Date(clock).toISOString(),quotes:[{requestId:id(3),companyId:id(4),planId:'featured-weekly',status:'quote_review'}],review_heads:[],payments:[{id:id(5),amount:'12.34',currency:'USD',status:'paid'}],audit_events:[{requestId:id(6),paymentId:id(5),decision:'investigate',disposition:'missing_statement'}]};
let mode='normal',connections=0,reads=0,checks=0,release=[];
const config={enabled:true,origin,founderId,features:{executiveFinancialReview:true},now:()=>clock,verifyCredential:async t=>({sub:t===token?founderId:id(9),session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+60}),connect:async()=>{connections++;checks=0;return {query:async(sql,p=[])=>{
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users')){assert.deepEqual(p,[founderId]);return {rows:[{id:founderId}]};}
 if(sql.startsWith('select id from auth.sessions')){assert.deepEqual(p,[sessionId,founderId]);return {rows:mode==='revoked'?[]:[{id:sessionId}]};}
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor:founderId,active:true,administrator:mode!=='denied'&&!(mode==='late-denial'&&++checks>1)}]};
 if(sql==='select private.consume_account_access_rate_limit() as allowed')return {rows:[{allowed:mode!=='limited'}]};
 if(sql===executiveSnapshotSql){reads++;return {rows:[mode==='overflow'?{...snapshot,payments:Array(10001).fill(snapshot.payments[0])}:mode==='orphan'?{...snapshot,audit_events:[{...snapshot.audit_events[0],paymentId:id(99)}]}:snapshot]};}
 throw Error('Unexpected SQL');
},release:async discard=>{release.push(discard);if(mode==='release-failure')throw Error('Release failed');}};}};
const route='/business-admin/executive-financial-review',req=(path=route,opts={})=>new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+token},...opts});
assert.equal((await createBusinessAdministrationRouter({origin,features:config.features})(req())).status,503);
assert.equal((await createBusinessAdministrationRouter({...config,features:{}})(req())).status,503);
assert.throws(()=>createBusinessAdministrationRouter({...config,founderId:undefined}));
const router=createBusinessAdministrationRouter(config);
assert.equal((await router(req('/business-admin/payment-activate'))).status,404);
assert.equal((await router(req('/business-admin/performance'))).status,503);
assert.equal((await router(req(route,{headers:{origin,authorization:'Bearer other.fixture.token'}}))).status,403);
assert.equal((await router(req(route,{headers:{origin:'https://other.invalid'}}))).status,403);
assert.equal((await router(req(route,{body:'{}'}))).status,400);
assert.equal(connections,0);
for(const failure of ['revoked','denied','late-denial','overflow','orphan','release-failure']){
 mode=failure;assert.equal((await router(req())).status,503);
}
mode='limited';const before=reads;assert.equal((await router(req())).status,429);assert.equal(reads,before);
mode='normal';const response=await router(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store, private');
const raw=await response.json();const report=projectExecutiveFinancialSummary(raw.report);
assert.equal(report.pipeline.requestCount,1);assert.equal(report.recordedPayments.currencies[0].statuses.paid.recordedAmount,'12.34');
assert.equal(report.audit.eventCount,1);assert.equal(report.reconciliation.status,'evidence-unavailable');assert.equal(report.recognizedRevenue,null);
assert.ok(!JSON.stringify(raw).includes(id(5)));assert.equal(release.at(-1),false);
console.log('PASS executive financial router and snapshot contract: owner isolation, live session, bounded data, rate admission, fail closed and aggregate projection');

mode='normal';
let session={owner:founderId,generation:1,verifiedAdmin:true,accessToken:token},requests=0;
const options={enabled:true,origin,founderId,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,opts)=>{
 requests++;assert.equal(url,origin+route);assert.equal(opts.body,undefined);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');return router(new Request(url,{...opts,headers:{...opts.headers,origin}}));
}};
await assert.rejects(createExecutiveFinancialClient({...options,enabled:false})());assert.equal(requests,0);
const client=createExecutiveFinancialClient(options);
const projected=await client();
assert.equal(projectExecutiveFinancialSummary(projected).recordedPayments.recordCount,1);
assert.ok(!JSON.stringify(projected).includes(id(5)));
for(const failure of ['session-change','non-json','denied']){
 session={owner:founderId,generation:2,verifiedAdmin:true,accessToken:token};let cancelled=0;
 const denied=createExecutiveFinancialClient({...options,fetchImpl:async()=>{
  if(failure==='session-change')session={...session,generation:3};
  return new Response(new ReadableStream({cancel(){cancelled++;}}),{status:failure==='denied'?403:200,headers:{'content-type':failure==='non-json'?'text/plain':'application/json'}});
 }});
 await assert.rejects(denied());assert.equal(cancelled,1);
}
session={owner:id(9),generation:4,verifiedAdmin:true,accessToken:token};await assert.rejects(client());assert.equal(requests,1);
console.log('PASS executive financial browser transport: composed router, revalidated projection, denied stream cancellation and founder isolation');
