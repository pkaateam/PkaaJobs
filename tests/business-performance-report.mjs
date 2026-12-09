import assert from 'node:assert/strict';
import {summarizeBusinessPerformance as summarize} from '../server/proposals/business-performance-report.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const quote=(n,c,planId,status='quote_review')=>({requestId:id(n),companyId:id(c),planId,status,privateNote:'PRIVATE'});
const quotes=[quote(1,90,'free-employer'),quote(2,90,'featured-single'),quote(3,91,'featured-weekly'),quote(4,92,'sponsorship-monthly'),quote(5,92,'featured-weekly','cancelled'),quote(6,91,'sponsorship-monthly'),quote(7,90,'featured-weekly')];
const head=(q,decision)=>({requestId:q.requestId,companyId:q.companyId,planId:q.planId,decision,reason:'PRIVATE'});
const reviewHeads=[head(quotes[2],'eligible_for_review'),head(quotes[3],'defer'),head(quotes[4],'eligible_for_review'),head(quotes[5],'reject')];
const input={quotes,reviewHeads,complete:true},result=summarize(input);
assert.equal(result.requestCount,7);assert.equal(result.distinctRequestingCompanies,3);assert.equal(result.awaitingReview,6);assert.equal(result.cancelled,1);
assert.deepEqual(result.plans.find(p=>p.planId==='featured-weekly'),{planId:'featured-weekly',requests:3,awaitingReview:2,cancelled:1});
assert.deepEqual(result.recurring,{requests:5,cancelled:1,distinctRequestingCompanies:3,currentReview:{unreviewed:1,eligible_for_review:1,defer:1,reject:1}});
for(const key of ['paymentActionsEnabled','subscriptionActivationEnabled','entitlementActivationEnabled'])assert.equal(result[key],false);
assert.ok(!JSON.stringify(result).includes('PRIVATE'));assert.ok(!JSON.stringify(result).includes(id(90)));
assert.deepEqual(summarize({...input,quotes:[...quotes].reverse(),reviewHeads:[...reviewHeads].reverse()}),result);
assert.equal(summarize({quotes:[],reviewHeads:[],complete:true}).requestCount,0);
for(const bad of [{...input,complete:false},{...input,quotes:[...quotes,quotes[0]]},{...input,quotes:[...quotes,{...quotes[0],requestId:id(99),status:'paid'}]},{...input,reviewHeads:[...reviewHeads,reviewHeads[0]]},{...input,reviewHeads:[head(quotes[0],'defer')]},{...input,reviewHeads:[{...reviewHeads[0],companyId:id(99)}]},{...input,reviewHeads:[{...reviewHeads[0],requestId:id(99)}]},{...input,reviewHeads:[{...reviewHeads[0],decision:'activate'}]}])assert.throws(()=>summarize(bad));
console.log('PASS aggregate business performance, deduplicated companies, recurring review states, cancelled quotation separation and nonactivation');

import {createBusinessPerformanceHandler} from '../server/proposals/business-performance-http.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
const actor=id(100),origin='https://fixture.invalid',token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z');
const dbRows=quotes.map(q=>{
 const h=reviewHeads.find(h=>h.requestId===q.requestId);
 return {id:q.requestId,company_id:q.companyId,plan_id:q.planId,status:q.status,event_id:h?id(200+quotes.indexOf(q)):null,review_request_id:h?.requestId??null,review_company_id:h?.companyId??null,review_plan_id:h?.planId??null,decision:h?.decision??null,reason:'PRIVATE'};
});
let mode='normal',connections=0,queries=[],released=[];
const config={origin,now:()=>clock,verifyCredential:async supplied=>{assert.equal(supplied,token);return {sub:actor,session_id:id(101),role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{
 const connection=++connections;let checks=0;
 return {query:async(sql,params=[])=>{
  queries.push(sql);
  if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
  if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
  if(sql.startsWith('select set_config'))return {rows:[{}]};
  if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&connection===2&&checks===2)}]};}
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[actor]);return {rows:[{id:actor}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[id(101),actor]);return {rows:[{id:id(101)}]};}
  if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:mode!=='limited'}]};
  if(sql.startsWith('select q.id,q.company_id'))return {rows:mode==='duplicate'?[...dbRows,dbRows[0]]:mode==='overflow'?Array(10001).fill(dbRows[0]):mode==='inconsistent'?[{...dbRows[0],decision:'defer'}]:mode==='swappedHeads'?dbRows.map((r,i)=>i===2||i===3?{...r,...Object.fromEntries(['event_id','review_request_id','review_company_id','review_plan_id','decision'].map(k=>[k,dbRows[i===2?3:2][k]]))}:r):mode==='duplicateEvent'?dbRows.map((r,i)=>i===3?{...r,event_id:dbRows[2].event_id}:r):dbRows};
  throw Error('Unexpected SQL');
 },release:async destroy=>released.push(destroy)};
}};
const req=(urlOrigin=origin,path='/business-admin/performance',method='POST')=>new Request(urlOrigin+path,{method,headers:{origin,authorization:'Bearer '+token}});
assert.equal((await createBusinessPerformanceHandler(config)(req())).status,503);
assert.equal((await createBusinessAdministrationRouter({...config,enabled:true})(req())).status,503);
const router=createBusinessAdministrationRouter({...config,enabled:true,features:{performance:true}});
assert.equal((await router(req('https://foreign.invalid'))).status,403);
assert.equal((await router(req(origin,'/business-admin/performance?actor=forged'))).status,400);
assert.equal((await router(req(origin,'/business-admin/performance','GET'))).status,405);
assert.equal(connections,0);
let response=await router(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual((await response.json()).report,result);assert.equal(connections,2);
assert.ok(!queries.some(sql=>/^(insert|update|delete) /i.test(sql)));
for(const [failure,status,expected] of [['denied',403,1],['limited',429,1],['revoked',503,2],['duplicate',503,2],['overflow',503,2],['inconsistent',503,2],['swappedHeads',503,2],['duplicateEvent',503,2]]){
 mode=failure;connections=0;queries=[];released=[];response=await router(req());assert.equal(response.status,status);assert.equal(connections,expected);assert.ok(!(await response.text()).includes('PRIVATE'));
 if(expected===2){assert.equal(queries.at(-1),'rollback');assert.equal(released.at(-1),true);}
}
console.log('PASS integrated business performance API, release gate, authorization, bounded snapshot and aggregate privacy');
