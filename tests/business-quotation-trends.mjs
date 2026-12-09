import assert from 'node:assert/strict';
import {quotationTrendWindow,summarizeQuotationTrends} from '../server/proposals/business-quotation-trends.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const q=(n,c,createdAt,planId='featured-weekly',status='quote_review')=>({requestId:id(n),companyId:id(c),createdAt,planId,status,privateNote:'PRIVATE'});
const window={startDate:'2026-12-01',endDate:'2026-12-04',period:'day'};
assert.equal(quotationTrendWindow(window).startUtc,'2026-11-30T17:00:00.000Z');
assert.equal(quotationTrendWindow(window).endUtc,'2026-12-03T17:00:00.000Z');
const quotes=[q(1,90,'2026-11-30T17:00:00.000000Z'),q(2,90,'2026-12-01T16:59:59.999999Z','free-employer','cancelled'),q(3,91,'2026-12-02T17:00:00.000000Z')];
const input={...window,quotes,complete:true},result=summarizeQuotationTrends(input);
assert.deepEqual(result.buckets.map(b=>[b.requests,b.currentlyCancelled,b.paidRequests,b.distinctRequestingCompanies]),[[2,1,1,1],[0,0,0,0],[1,0,1,1]]);
assert.equal(result.requestCount,3);assert.equal(result.distinctRequestingCompanies,2);
assert.ok(!JSON.stringify(result).includes('PRIVATE'));assert.ok(!JSON.stringify(result).includes(id(90)));
assert.equal(result.revenueVerified,false);assert.equal(result.salesVerified,false);assert.equal(result.activationEnabled,false);
assert.deepEqual(summarizeQuotationTrends({...input,quotes:[...quotes].reverse()}),result);
assert.deepEqual(quotationTrendWindow({startDate:'2026-12-05',endDate:'2026-12-15',period:'week'}).buckets.map(b=>b.endDate),['2026-12-07','2026-12-14','2026-12-15']);
assert.deepEqual(quotationTrendWindow({startDate:'2024-02-28',endDate:'2024-04-02',period:'month'}).buckets.map(b=>b.endDate),['2024-03-01','2024-04-01','2024-04-02']);
assert.deepEqual(quotationTrendWindow({startDate:'2025-12-31',endDate:'2027-01-02',period:'year'}).buckets.map(b=>b.endDate),['2026-01-01','2027-01-01','2027-01-02']);
for(const invalid of [{...input,complete:false},{...input,quotes:[...quotes,quotes[0]]},{...input,quotes:[q(4,90,'2026-12-03T17:00:00.000000Z')]},{...input,quotes:[q(4,90,'2026-11-30T16:59:59.999999Z')]},{...input,quotes:[q(4,90,'2026-02-30T00:00:00.000000Z')]},{...input,startDate:'2026-02-30'},{...input,endDate:window.startDate},{...input,endDate:'2029-12-04'},{...input,period:'hour'}])assert.throws(()=>summarizeQuotationTrends(invalid));
assert.ok(summarizeQuotationTrends({...input,quotes:[]}).buckets.every(b=>b.requests===0));
console.log('PASS Cambodia calendar quotation cohorts, exact boundaries, empty periods, privacy and nonactivation');

const {createBusinessQuotationTrendsHandler}=await import('../server/proposals/business-quotation-trends-http.mjs');
const {createBusinessAdministrationRouter}=await import('../server/proposals/business-administration-router.mjs');
const actor=id(100),origin='https://fixture.invalid',token='synthetic.fixture.token',clock=Date.parse('2026-12-05T12:00:00Z');
const rows=quotes.map(q=>({id:q.requestId,company_id:q.companyId,plan_id:q.planId,status:q.status,created_at:q.createdAt,privateNote:'PRIVATE'}));
let mode='normal',connections=0,queries=[],released=[];
const config={origin,now:()=>clock,verifyCredential:async supplied=>{assert.equal(supplied,token);return {sub:actor,session_id:id(101),role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{
 const connection=++connections;let checks=0;
 return {query:async(sql,p=[])=>{
  queries.push(sql);
  if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
  if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
  if(sql.startsWith('select set_config'))return {rows:[{}]};
  if(sql.startsWith('select id from auth.users')){assert.deepEqual(p,[actor]);return {rows:mode==='missingAccount'?[]:[{id:actor}]};}
  if(sql.startsWith('select id from auth.sessions')){assert.deepEqual(p,[id(101),actor]);return {rows:mode==='noSession'||(mode==='sessionRevoked'&&checks===2)?[]:[{id:id(101)}]};}
  if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&connection===2&&checks===2)}]};}
  if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:mode!=='limited'}]};
  if(sql.startsWith('select id,company_id,plan_id,status,')){
   assert.deepEqual(p,['2026-11-30T17:00:00.000Z','2026-12-03T17:00:00.000Z']);
   assert.match(sql,/limit 10001$/);
   return {rows:mode==='overflow'?Array(10001).fill(rows[0]):mode==='duplicate'?[...rows,rows[0]]:mode==='outside'?[{...rows[0],created_at:'2026-12-03T17:00:00.000000Z'}]:rows};
  }
  throw Error('Unexpected SQL');
 },release:async destroy=>released.push(destroy)};
}};
const endpoint='/business-admin/quotation-trends';
const req=(body=window,options={})=>new Request(origin+(options.path??endpoint),{method:options.method??'POST',headers:{origin:options.origin??origin,authorization:options.authorization??'Bearer '+token,'content-type':'application/json'},...(options.method==='GET'?{}:{body:JSON.stringify(body)})});
assert.equal((await createBusinessQuotationTrendsHandler(config)(req())).status,503);
assert.equal((await createBusinessAdministrationRouter({...config,enabled:true})(req())).status,503);
const router=createBusinessAdministrationRouter({...config,enabled:true,features:{quotationTrends:true}});
assert.equal((await router(req(window,{method:'GET'}))).status,405);
assert.equal((await router(req(window,{origin:'https://foreign.invalid'}))).status,403);
assert.equal((await router(req(window,{authorization:'invalid'}))).status,401);
assert.equal((await router(req(window,{path:endpoint+'?actor=forged'}))).status,400);
assert.equal(connections,0);
assert.equal((await router(req({...window,actorId:actor}))).status,400);
assert.equal((await router(req({...window,startDate:'2026-02-30'}))).status,400);
connections=0;queries=[];released=[];
let response=await router(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store, private');assert.deepEqual((await response.json()).report,result);assert.equal(connections,2);
assert.ok(!queries.some(sql=>/^(insert|update|delete) /i.test(sql)));
for(const [failure,status,expected] of [['denied',403,1],['limited',429,1],['revoked',503,2],['missingAccount',403,1],['noSession',403,1],['sessionRevoked',503,2],['duplicate',503,2],['overflow',503,2],['outside',503,2]]){
 mode=failure;connections=0;queries=[];released=[];response=await router(req());assert.equal(response.status,status);assert.equal(connections,expected);assert.ok(!(await response.text()).includes('PRIVATE'));
 if(expected===2){assert.equal(queries.at(-1),'rollback');assert.equal(released.at(-1),true);}
 if(['missingAccount','noSession'].includes(failure)){assert.ok(queries.includes('rollback'));assert.ok(!queries.some(sql=>sql.startsWith('select private.consume_account_access_rate_limit')||sql.startsWith('select id,company_id,plan_id,status,')));}

}
console.log('PASS protected quotation trends API, exact UTC scope, aggregate privacy and authorization');

 // A report is private even after a successful query. If disposal of the
 // report connection fails, the endpoint must not disclose its contents
 // or retry the rate-limit debit or reporting transaction.
 mode='normal';connections=0;queries=[];released=[];
 let quotationReportReleaseAttempts=0;
 const failedRelease=createBusinessQuotationTrendsHandler({...config,enabled:true,connect:async()=>{
  const db=await config.connect();
  if(connections!==2)return db;
  return {...db,release:async discard=>{
   quotationReportReleaseAttempts++;assert.equal(discard,false);
   throw Error('Report connection release unconfirmed');
  }};
 }});
 const releaseDenied=await failedRelease(req());
 assert.equal(releaseDenied.status,503);
 assert.deepEqual(await releaseDenied.json(),{status:'unavailable'});
 assert.equal(connections,2);assert.equal(quotationReportReleaseAttempts,1);
 assert.equal(queries.filter(q=>q.startsWith('select private.consume_account_access_rate_limit')).length,1);
 assert.equal(queries.filter(q=>q.startsWith('select id,company_id,plan_id,status,')).length,1);
 console.log('PASS historical quotation report release failure: private response withheld and no retry');


const {createBusinessQuotationTrendsClient,projectQuotationTrends,quotationTrendFilter}=await import('../client/proposals/business-quotation-trends-client.mjs');
for(const filter of [window,{startDate:'2026-12-05',endDate:'2026-12-15',period:'week'},{startDate:'2024-02-28',endDate:'2024-04-02',period:'month'},{startDate:'2025-12-31',endDate:'2027-01-02',period:'year'}]){
 assert.deepEqual(quotationTrendFilter(filter).buckets,quotationTrendWindow(filter).buckets);
 const emptyReport=summarizeQuotationTrends({...filter,quotes:[],complete:true});
 assert.equal(projectQuotationTrends(emptyReport,filter).requestCount,0);
}
const initial={owner:actor,generation:1,verifiedAdmin:true,accessToken:token};let session=initial,clientCalls=[],clientMode='normal',pending;
const clientConfig={origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 clientCalls.push({url,options});
 if(clientMode==='pending')await new Promise(resolve=>pending=resolve);
 if(clientMode==='integrated'){const headers=new Headers(options.headers);headers.set('origin',origin);return router(new Request(url,{...options,headers}));}
 const report=structuredClone(result);report.privateNote='PRIVATE';report.buckets[0].privateNote='PRIVATE';
 if(clientMode==='wrongDate')report.endDate='2026-12-05';
 if(clientMode==='wrongZone')report.timeZone='UTC';
 if(clientMode==='wrongPeriod')report.period='week';
 if(clientMode==='missingBucket')report.buckets.pop();
 if(clientMode==='swapped')report.buckets.reverse();
 if(clientMode==='negative')report.buckets[0].requests=-1;
 if(clientMode==='excess')report.buckets[0].currentlyCancelled=3;
 if(clientMode==='zeroCompanies')report.buckets[0].distinctRequestingCompanies=0;
 if(clientMode==='total')report.requestCount=9;
 if(clientMode==='companies')report.distinctRequestingCompanies=3;
 if(clientMode==='activation')report.activationEnabled=true;
 if(clientMode==='revenue')report.revenueVerified=true;
 if(clientMode==='oversized')report.privateNote='x'.repeat(140000);
 return new Response(JSON.stringify({status:'ok',report}),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createBusinessQuotationTrendsClient(clientConfig).load(window));assert.equal(clientCalls.length,0);
const trends=createBusinessQuotationTrendsClient({...clientConfig,enabled:true});
for(const invalid of [{...window,actorId:actor},{...window,startDate:'2026-02-30'},{...window,period:'hour'}])await assert.rejects(()=>trends.load(invalid));
assert.equal(clientCalls.length,0);
const projected=await trends.load(window);
assert.equal(projected.requestCount,3);assert.ok(!JSON.stringify(projected).includes('PRIVATE'));assert.ok(Object.isFrozen(projected.buckets)&&Object.isFrozen(projected.buckets[0]));
assert.equal(clientCalls[0].url,origin+endpoint);assert.deepEqual(JSON.parse(clientCalls[0].options.body),window);assert.equal(clientCalls[0].options.redirect,'error');
for(const failure of ['wrongDate','wrongZone','wrongPeriod','missingBucket','swapped','negative','excess','zeroCompanies','total','companies','activation','revenue','oversized']){clientMode=failure;await assert.rejects(()=>trends.load(window));}
clientMode='pending';const old=trends.load(window);await new Promise(resolve=>setImmediate(resolve));const signal=clientCalls.at(-1).options.signal;
clientMode='normal';const replacement=await trends.load(window);assert.equal(replacement.requestCount,3);assert.equal(signal.aborted,true);pending();await assert.rejects(()=>old);
clientMode='pending';const task=trends.load(window);await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};trends.sync();pending();await assert.rejects(()=>task);assert.equal(clientCalls.at(-1).options.signal.aborted,true);
session={...initial,generation:3};clientMode='integrated';mode='normal';connections=0;
assert.deepEqual(await trends.load(window),projected);assert.equal(connections,2);
console.log('PASS historical quotation trends browser client: server calendar parity, exact response, privacy, cancellation and protected router integration');

const {mountBusinessQuotationTrendsView}=await import('../client/proposals/business-quotation-trends-view.mjs');
class TrendElement{
 constructor(){this.value='';this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 setAttribute(k,v){this[k]=v;}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){if(!this.disabled)return this.events.get(k)?.();}
}
const trendNames=['Controls','Start','End','Period','Load','Status','Summary','Chart','Table'];
const trendNodes=new Map(trendNames.map(k=>['adminQuotationTrends'+k,new TrendElement()]));
const tn=k=>trendNodes.get('adminQuotationTrends'+k),trendDocument={getElementById:k=>trendNodes.get(k),createElement:()=>new TrendElement()};
let trendLocale='en',viewMode='normal',viewCalls=[],viewPending;
session={...initial,generation:4};
const viewConfig={origin,document:trendDocument,getSession:()=>session,getLocale:()=>trendLocale,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 viewCalls.push({url,options});const selected=JSON.parse(options.body);
 if(viewMode==='pending')await new Promise(resolve=>viewPending=resolve);
 if(viewMode==='error')throw Error('Unavailable');
 const report=summarizeQuotationTrends({...selected,quotes:viewMode==='empty'?[]:quotes,complete:true});
 return new Response(JSON.stringify({status:'ok',report}),{status:200,headers:{'content-type':'application/json'}});
}};
let trendView=mountBusinessQuotationTrendsView(viewConfig);assert.equal(tn('Controls').disabled,true);assert.equal(tn('Load').disabled,true);assert.equal(viewCalls.length,0);trendView.destroy();
trendView=mountBusinessQuotationTrendsView({...viewConfig,enabled:true});assert.equal(tn('Load').disabled,true);
function chooseTrend(){tn('Start').value=window.startDate;tn('Start').fire('input');tn('End').value=window.endDate;tn('End').fire('input');tn('Period').value='day';tn('Period').fire('change');}
chooseTrend();assert.equal(tn('Load').disabled,false);
await tn('Load').fire('click');assert.deepEqual(JSON.parse(viewCalls.at(-1).options.body),window);
assert.match(tn('Status').children[0].textContent,/Not sales or revenue/);
assert.equal(tn('Summary').children[0].children[1].textContent,'3');assert.equal(tn('Summary').children[0].children[7].textContent,'2');
assert.equal(tn('Chart').children.length,4);assert.equal(tn('Chart').children[2].children[1].value,0);assert.match(tn('Chart').children[1].children[1]['aria-label'],/2026-12-01/);
assert.equal(tn('Table').children[0].children[2].children.length,3);
trendLocale='zh';trendView.sync();assert.match(tn('Summary').children[0].children[0].textContent,/报价申请/);
trendLocale='km';trendView.sync();assert.match(tn('Chart').children[0].textContent,/\p{Script=Khmer}/u);
trendLocale='en';viewMode='empty';await tn('Load').fire('click');assert.match(tn('Status').children[1].textContent,/No quotation records/);assert.equal(tn('Summary').children[0].children[1].textContent,'0');
viewMode='error';await tn('Load').fire('click');assert.match(tn('Status').children[0].textContent,/unavailable/);assert.equal(tn('Chart').children.length,0);
viewMode='pending';const staleView=tn('Load').fire('click');await new Promise(resolve=>setImmediate(resolve));assert.equal(tn('Load').disabled,true);
tn('End').value='2026-12-05';tn('End').fire('input');assert.equal(viewCalls.at(-1).options.signal.aborted,true);viewPending();await staleView;assert.equal(tn('Summary').children.length,0);assert.equal(tn('Load').disabled,false);
chooseTrend();const logoutView=tn('Load').fire('click');await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:5,verifiedAdmin:false};trendView.sync();viewPending();await logoutView;
assert.equal(viewCalls.at(-1).options.signal.aborted,true);assert.equal(tn('Start').value,'');assert.equal(tn('Load').disabled,true);
for(const k of ['Status','Summary','Chart','Table'])assert.equal(tn(k).children.length,0);
trendView.destroy();assert.equal(tn('Load').events.size,0);assert.equal(tn('Start').events.size,0);
console.log('PASS historical quotation dashboard controls, locale, accessible chart, filter invalidation and session cleanup');

const {previousQuotationFilter,compareQuotationTrends}=await import('../client/proposals/business-quotation-trends-comparison.mjs');
const prior=previousQuotationFilter(window);
assert.deepEqual(prior,{startDate:'2026-11-28',endDate:'2026-12-01',period:'day'});
const priorQuotes=[q(11,90,'2026-11-28T00:00:00.000000Z'),q(12,90,'2026-11-29T00:00:00.000000Z','free-employer','cancelled')];
const previous=summarizeQuotationTrends({...prior,quotes:priorQuotes,complete:true});
const comparison=compareQuotationTrends(result,previous);
assert.equal(comparison.days,3);
assert.deepEqual(comparison.metrics.map(m=>[m.code,m.current,m.previous,m.change,m.changeBasisPoints]),[['requests',3,2,1,5000],['paidRequests',2,1,1,10000],['distinctRequestingCompanies',2,1,1,10000],['currentlyCancelled',1,1,0,0]]);
assert.equal(comparison.revenueVerified,false);assert.equal(comparison.salesVerified,false);assert.ok(Object.isFrozen(comparison.metrics));
const noPrior=summarizeQuotationTrends({...prior,quotes:[],complete:true});
assert.ok(compareQuotationTrends(result,noPrior).metrics.every(m=>m.changeBasisPoints===null));
const noCurrent=summarizeQuotationTrends({...window,quotes:[],complete:true});
assert.ok(compareQuotationTrends(noCurrent,previous).metrics.every(m=>m.changeBasisPoints===-10000));
assert.throws(()=>compareQuotationTrends(result,result));assert.throws(()=>compareQuotationTrends(result,{...previous,revenueVerified:true}));
assert.throws(()=>previousQuotationFilter({startDate:'2000-01-01',endDate:'2000-01-02',period:'day'}));
assert.deepEqual(previousQuotationFilter({startDate:'2024-03-01',endDate:'2024-04-01',period:'month'}),{startDate:'2024-01-30',endDate:'2024-03-01',period:'month'});
console.log('PASS equal-duration quotation cohort comparison, zero baseline, leap month and non-revenue scope');

for(const k of ['Compare','Comparison'])trendNodes.set('adminQuotationTrends'+k,new TrendElement());
session={...initial,generation:6};trendLocale='en';let compareMode='normal',compareCalls=[],comparePending;
trendView=mountBusinessQuotationTrendsView({...viewConfig,enabled:true,fetchImpl:async(url,options)=>{
 const filter=JSON.parse(options.body);compareCalls.push({filter,signal:options.signal});
 if(filter.startDate===prior.startDate){
  if(compareMode==='pending')await new Promise(resolve=>comparePending=resolve);
  if(compareMode==='error')throw Error('Unavailable');
  const report=compareMode==='empty'?noPrior:previous;
  return new Response(JSON.stringify({status:'ok',report}),{status:200,headers:{'content-type':'application/json'}});
 }
 return new Response(JSON.stringify({status:'ok',report:result}),{status:200,headers:{'content-type':'application/json'}});
}});
assert.equal(tn('Compare').disabled,true);chooseTrend();await tn('Load').fire('click');assert.equal(tn('Compare').disabled,false);
await tn('Compare').fire('click');assert.deepEqual(compareCalls.at(-1).filter,prior);
assert.match(tn('Comparison').children[1].textContent,/not sales or revenue growth/);
const compareRows=()=>tn('Comparison').children[4].children[1].children;
assert.equal(compareRows()[0].children[4].textContent,'+50%');
compareMode='empty';await tn('Compare').fire('click');assert.match(compareRows()[0].children[4].textContent,/zero baseline/);
trendLocale='zh';trendView.sync();assert.match(compareRows()[0].children[4].textContent,/基数为零/);
trendLocale='en';compareMode='error';await tn('Compare').fire('click');assert.match(tn('Comparison').children[0].textContent,/unavailable/);assert.equal(tn('Summary').children.length,1);
compareMode='pending';const compareStale=tn('Compare').fire('click');await new Promise(resolve=>setImmediate(resolve));assert.equal(tn('Load').disabled,true);
tn('End').value='2026-12-05';tn('End').fire('input');assert.equal(compareCalls.at(-1).signal.aborted,true);comparePending();await compareStale;assert.equal(tn('Comparison').children.length,0);
chooseTrend();await tn('Load').fire('click');const compareLogout=tn('Compare').fire('click');await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:7,verifiedAdmin:false};trendView.sync();comparePending();await compareLogout;
assert.equal(compareCalls.at(-1).signal.aborted,true);assert.equal(tn('Comparison').children.length,0);assert.equal(tn('Compare').disabled,true);
trendView.destroy();assert.equal(tn('Compare').events.size,0);
console.log('PASS interactive historical comparison dashboard, zero baseline, localization, stale filters and logout');

const {exportQuotationTrendsCsv,exportQuotationComparisonCsv}=await import('../client/proposals/business-quotation-trends-export.mjs');
const trendFile=exportQuotationTrendsCsv({...result,privateNote:'=PRIVATE',buckets:result.buckets.map(b=>({...b,privateNote:'=PRIVATE'}))},window);
assert.equal(trendFile.filename,'pkaajobs-quotation-trends-2026-12-01-to-2026-12-04.csv');
assert.ok(trendFile.content.startsWith('\uFEFF'));
assert.ok(trendFile.content.includes('"2026-12-01","2026-12-02","2","1","1","1"'));
assert.ok(trendFile.content.includes('"2026-12-02","2026-12-03","0","0","0","0"'));
assert.ok(trendFile.content.includes('"distinct_requesting_companies_entire_range","2"'));
assert.ok(trendFile.content.includes('"revenue_verified","false"'));
assert.ok(!trendFile.content.includes('PRIVATE'));assert.ok(Object.isFrozen(trendFile));
assert.ok(trendFile.content.endsWith('\r\n'));
const comparisonFile=exportQuotationComparisonCsv(result,previous,window);
assert.equal(comparisonFile.filename,'pkaajobs-quotation-comparison-2026-12-01-to-2026-12-04.csv');
assert.ok(comparisonFile.content.includes('"requests","3","2","1","50.00","available"'));
assert.ok(comparisonFile.content.includes('"snapshot_note","separate_report_snapshots"'));
assert.ok(exportQuotationComparisonCsv(result,noPrior,window).content.includes('"requests","3","0","3","","zero_baseline"'));
assert.ok(exportQuotationComparisonCsv(noCurrent,previous,window).content.includes('"requests","0","2","-2","-100.00","available"'));
assert.throws(()=>exportQuotationTrendsCsv({...result,requestCount:99},window));
assert.throws(()=>exportQuotationTrendsCsv(result,{...window,period:'year'}));
assert.throws(()=>exportQuotationComparisonCsv(result,result,window));
assert.throws(()=>exportQuotationComparisonCsv(result,{...previous,activationEnabled:true},window));
assert.throws(()=>exportQuotationTrendsCsv({...result,buckets:[{...result.buckets[0],startDate:'=FORMULA'},...result.buckets.slice(1)]},window));
console.log('PASS validated historical quotation CSV, exact ranges, zero baseline, privacy and formula injection boundaries');

for(const k of ['Export','ComparisonExport'])trendNodes.set('adminQuotationTrends'+k,new TrendElement());
session={...initial,generation:8};trendLocale='en';let downloads=[],refreshMode='normal',refreshResolve;
trendView=mountBusinessQuotationTrendsView({...viewConfig,enabled:true,ensureSession:async()=>{if(refreshMode==='pending')await new Promise(resolve=>refreshResolve=resolve);if(refreshMode==='error')throw Error('Session unavailable');},fetchImpl:async(url,options)=>{
 const requested=JSON.parse(options.body);return new Response(JSON.stringify({status:'ok',report:requested.startDate===prior.startDate?previous:result}),{status:200,headers:{'content-type':'application/json'}});
},saveFile:(name,content)=>downloads.push({filename:name,content})});
assert.equal(tn('Export').disabled,true);assert.equal(tn('ComparisonExport').disabled,true);
chooseTrend();await tn('Load').fire('click');assert.equal(tn('Export').disabled,false);assert.equal(tn('ComparisonExport').disabled,true);
await tn('Export').fire('click');assert.deepEqual(downloads[0],exportQuotationTrendsCsv(result,window));
await tn('Compare').fire('click');assert.equal(tn('ComparisonExport').disabled,false);
await tn('ComparisonExport').fire('click');assert.deepEqual(downloads[1],comparisonFile);
refreshMode='error';await tn('Export').fire('click');assert.equal(downloads.length,2);assert.match(tn('Status').children[1].textContent,/Export unavailable/);
refreshMode='pending';const staleExport=tn('ComparisonExport').fire('click');await new Promise(resolve=>setImmediate(resolve));assert.equal(tn('Load').disabled,true);assert.equal(tn('Export').disabled,true);
tn('End').value='2026-12-05';tn('End').fire('input');refreshResolve();await staleExport;assert.equal(downloads.length,2);assert.equal(tn('Export').disabled,true);
refreshMode='normal';chooseTrend();await tn('Load').fire('click');
refreshMode='pending';const logoutExport=tn('Export').fire('click');await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:9,verifiedAdmin:false};trendView.sync();refreshResolve();await logoutExport;assert.equal(downloads.length,2);assert.equal(tn('Export').disabled,true);assert.equal(tn('ComparisonExport').disabled,true);
trendView.destroy();assert.equal(tn('Export').events.size,0);assert.equal(tn('ComparisonExport').events.size,0);
console.log('PASS historical download controls, fresh session guard, exact report binding, filter change and logout denial');

const {deriveQuotationStrategicInsights}=await import('../client/proposals/business-quotation-trends-intelligence.mjs');
const strategic=deriveQuotationStrategicInsights(result,window,previous);
assert.equal(strategic.method,'deterministic_rules');assert.equal(strategic.comparisonAvailable,true);
assert.equal(strategic.externalAIEnabled,false);assert.equal(strategic.automatedActionsEnabled,false);assert.equal(strategic.revenueVerified,false);
assert.deepEqual(strategic.currentShares.paid,{numerator:2,denominator:3,basisPoints:6667});
assert.deepEqual(strategic.previousShares.paid,{numerator:1,denominator:2,basisPoints:5000});
assert.deepEqual(strategic.insights.find(i=>i.code==='quotation_activity_increase').evidence,{current:3,previous:2,change:1,changeBasisPoints:5000});
assert.equal(strategic.insights.find(i=>i.code==='paid_quotation_share_changed').evidence.deltaBasisPoints,1667);
assert.equal(strategic.insights.find(i=>i.code==='current_cancellation_share_changed').evidence.deltaBasisPoints,-1667);
assert.ok(Object.isFrozen(strategic.insights)&&Object.isFrozen(strategic.insights[0].evidence));
assert.ok(!JSON.stringify(strategic).includes(id(90)));
const newActivity=deriveQuotationStrategicInsights(result,window,noPrior);
assert.equal(newActivity.insights.find(i=>i.code==='quotation_activity_new_activity').evidence.changeBasisPoints,null);
assert.ok(!newActivity.insights.some(i=>i.code.endsWith('_share_changed')));
const reduced=deriveQuotationStrategicInsights(noCurrent,window,previous);
assert.equal(reduced.insights.find(i=>i.code==='quotation_activity_decrease').evidence.changeBasisPoints,-10000);
assert.deepEqual(deriveQuotationStrategicInsights(noCurrent,window,noPrior).insights.map(i=>i.code),['collect_quotation_evidence']);
assert.equal(deriveQuotationStrategicInsights(result,window).insights.at(-1).code,'load_equal_duration_comparison');
assert.throws(()=>deriveQuotationStrategicInsights(result,window,result));
assert.throws(()=>deriveQuotationStrategicInsights({...result,revenueVerified:true},window,previous));
console.log('PASS historical strategic intelligence, validated evidence, exact shares, empty baselines, privacy and nonautomation');

trendNodes.set('adminQuotationTrendsIntelligence',new TrendElement());
session={...initial,generation:10};trendLocale='en';let insightMode='normal',insightPending;
trendView=mountBusinessQuotationTrendsView({...viewConfig,enabled:true,saveFile:()=>{},ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 const requested=JSON.parse(options.body);
 if(insightMode==='pending')await new Promise(resolve=>insightPending=resolve);
 const report=requested.startDate===prior.startDate?(insightMode==='emptyPrior'?noPrior:previous):(insightMode==='emptyCurrent'?noCurrent:result);
 return new Response(JSON.stringify({status:'ok',report}),{status:200,headers:{'content-type':'application/json'}});
}});
assert.equal(tn('Intelligence').children.length,0);
chooseTrend();await tn('Load').fire('click');
const observationText=()=>tn('Intelligence').children[2].children.map(n=>n.textContent).join('\n');
assert.match(tn('Intelligence').children[0].textContent,/rule-based/);
assert.match(observationText(),/2\/3 \(66.67%\)/);
assert.match(observationText(),/Load the preceding equal-duration period/);
await tn('Compare').fire('click');
assert.match(observationText(),/Quotation activity: Increased — 2 → 3; \+50%/);
assert.match(observationText(),/\+16.67 percentage points/);
assert.doesNotMatch(observationText(),/Load the preceding/);
trendLocale='zh';trendView.sync();assert.match(observationText(),/报价活动/);
trendLocale='km';trendView.sync();assert.match(tn('Intelligence').children[0].textContent,/\p{Script=Khmer}/u);
trendLocale='en';insightMode='emptyPrior';await tn('Compare').fire('click');assert.match(observationText(),/zero baseline/);assert.doesNotMatch(observationText(),/percentage points/);
insightMode='emptyCurrent';await tn('Load').fire('click');assert.match(observationText(),/Collect more quotation evidence/);
insightMode='normal';await tn('Load').fire('click');insightMode='pending';const pendingInsight=tn('Compare').fire('click');await new Promise(resolve=>setImmediate(resolve));tn('End').value='2026-12-05';tn('End').fire('input');assert.equal(tn('Intelligence').children.length,0);insightPending();await pendingInsight;assert.equal(tn('Intelligence').children.length,0);
insightMode='normal';chooseTrend();await tn('Load').fire('click');session={...initial,generation:11,verifiedAdmin:false};trendView.sync();assert.equal(tn('Intelligence').children.length,0);trendView.destroy();
console.log('PASS strategic intelligence dashboard rendering, evidence, locale, zero baseline, stale filters and logout');

const {founderQuotationFilters,formatFounderQuotationSummary}=await import('../server/proposals/telegram-founder-quotation-summary.mjs');
{
 const boundary=Date.parse('2026-12-05T17:00:00.000Z');
 assert.deepEqual(founderQuotationFilters('day',boundary-1).current,{startDate:'2026-12-04',endDate:'2026-12-05',period:'day'});
 assert.deepEqual(founderQuotationFilters('day',boundary).current,{startDate:'2026-12-05',endDate:'2026-12-06',period:'day'});
 assert.deepEqual(founderQuotationFilters('week',boundary).current,{startDate:'2026-11-23',endDate:'2026-11-30',period:'week'});
 assert.deepEqual(founderQuotationFilters('week',Date.parse('2026-12-06T17:00:00Z')).current,{startDate:'2026-11-30',endDate:'2026-12-07',period:'week'});
 assert.deepEqual(founderQuotationFilters('month',boundary).current,{startDate:'2026-11-01',endDate:'2026-12-01',period:'month'});
 assert.deepEqual(founderQuotationFilters('year',boundary).current,{startDate:'2025-01-01',endDate:'2026-01-01',period:'year'});
 assert.deepEqual(founderQuotationFilters('month',Date.parse('2024-03-01T00:00:00Z')).previous,{startDate:'2024-01-03',endDate:'2024-02-01',period:'month'});
 for(const invalid of [NaN,Infinity,-1,1.5,8640000000000000])assert.throws(()=>founderQuotationFilters('day',invalid));
 assert.throws(()=>founderQuotationFilters('hour',boundary));
 const filters={current:window,previous:prior},snapshot={complete:true,current:{...result,privateNote:'PRIVATE'},previous};
 const summary=formatFounderQuotationSummary(snapshot,{filters});
 assert.match(summary,/Quotation activity change: \+50%/);
 assert.match(summary,/Cancellation status is current, not historical cancellation events/);
 assert.match(summary,/not sales or revenue/);
 assert.doesNotMatch(summary,/PRIVATE/);
 assert.ok(!summary.includes(id(90)));
 assert.match(formatFounderQuotationSummary(snapshot,{filters,locale:'km'}),/\p{Script=Khmer}/u);
 assert.match(formatFounderQuotationSummary(snapshot,{filters,locale:'zh'}),/历史报价分析/);
 assert.match(formatFounderQuotationSummary({...snapshot,previous:noPrior},{filters}),/zero baseline/);
 assert.match(formatFounderQuotationSummary({...snapshot,previous:null},{filters}),/Comparison unavailable/);
 for(const bad of [{...snapshot,complete:false},{...snapshot,current:{...result,revenueVerified:true}},{...snapshot,previous:result}])assert.throws(()=>formatFounderQuotationSummary(bad,{filters}));
 assert.throws(()=>formatFounderQuotationSummary(snapshot,{filters:{current:window,previous:window}}));
}
console.log('PASS founder historical quotation summaries: Cambodia midnight and week boundaries, leap month, comparison scope, localization and aggregate privacy');
