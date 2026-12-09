import assert from 'node:assert/strict';
import {createBusinessDirectoryHandler} from '../server/proposals/business-directory-http.mjs';
const origin='https://fixture.example.invalid',token='synthetic.fixture.token';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),company=id(2),payment=id(3);
const service='/business-admin/service-requests',audit='/business-admin/financial-audit';
const page={records:[],nextCursor:null,paymentActionsEnabled:false};
let calls=[],admission={actorId:actor,allowed:true},failAuth=false,failList=false,result=page;
const config={origin,authorizeRequest:async t=>{assert.equal(t,token);calls.push('authorize');if(failAuth)throw Error('private');return admission;},listServiceRequests:async(t,a,f)=>{assert.equal(t,token);assert.equal(a,actor);calls.push(['service',f]);if(failList)throw Error('private');return result;},listFinancialAudit:async(t,a,f)=>{assert.equal(t,token);assert.equal(a,actor);calls.push(['audit',f]);if(failList)throw Error('private');return result;}};
const req=(path=service,body,method='POST',headers={})=>new Request(origin+path,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)});
const disabled=createBusinessDirectoryHandler(config);assert.equal((await disabled(req())).status,503);
const handler=createBusinessDirectoryHandler({...config,enabled:true});
for(const [r,status] of [[req(service,undefined,'GET'),405],[req(service,undefined,'POST',{origin:'https://foreign.invalid'}),403],[req(service,undefined,'POST',{authorization:'Bearer invalid'}),401],[req(service+'?actor=forged'),400],[req('/unknown'),404]])assert.equal((await handler(r)).status,status);
assert.deepEqual(calls,[]);
for(const bad of [{actorId:actor},{companyId:'invalid'},{status:'approved'},{limit:51},{cursor:{id:id(8),created_at:'bad'}},[],null,'{broken',JSON.stringify({limit:1,pad:'a'.repeat(4096)})]){calls=[];assert.equal((await handler(req(service,bad))).status,400);assert.deepEqual(calls,['authorize']);}
assert.equal((await handler(req(service,{},'POST',{'content-type':'text/plain'}))).status,400);
calls=[];const cursor={id:id(8),created_at:'2026-12-03T11:00:00.000001Z'};
const filter={companyId:company,status:'quote_review',limit:10,cursor};
let response=await handler(req(service,filter));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await response.json(),{status:'ok',page});assert.deepEqual(calls,['authorize',['service',filter]]);
calls=[];const af={paymentId:payment,decision:'investigate',limit:5,cursor:{request_id:id(9),created_at:cursor.created_at}};
response=await handler(req(audit,af));assert.equal(response.status,200);assert.deepEqual(calls,['authorize',['audit',af]]);
assert.equal((await handler(req(audit,{cursor}))).status,400);
calls=[];admission={actorId:actor,allowed:false};assert.equal((await handler(req())).status,429);assert.deepEqual(calls,['authorize']);
admission={actorId:actor,allowed:true};failAuth=true;assert.equal((await handler(req())).status,403);failAuth=false;failList=true;response=await handler(req());assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});failList=false;
result={...page,paymentActionsEnabled:true};assert.equal((await handler(req())).status,503);
result={...page,records:[{},{}]};assert.equal((await handler(req(service,{limit:1}))).status,503);
console.log('PASS business directory HTTP release gate, exact origin, bounded filter body, authorization, rate limiting and route isolation');


import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
const cancellations='/business-admin/service-cancellations';
const paths=[cancellations,'/business/sponsorship-report','/business-review','/business-review/export','/business-review/decisions','/business-review/history',audit,service];
const fullyDisabled=createBusinessAdministrationRouter({origin,features:{sponsorship:true,overview:true,decisions:true,history:true,services:true,cancellations:true}});
for(const path of paths)assert.equal((await fullyDisabled(req(path))).status,503);
assert.equal((await fullyDisabled(req('/business-review/payment/approve'))).status,404);
const time=Date.parse('2026-12-03T12:00:00Z');
let opened=0,readQueries=[];
const routerConfig={origin,enabled:true,now:()=>time,verifyCredential:async credential=>{assert.equal(credential,token);return {sub:actor,session_id:id(9),role:'authenticated',is_anonymous:false,exp:time/1000+60};},connect:async()=>{opened++;return {query:async(sql,params=[])=>{
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:true}]};
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[actor]);return {rows:[{id:actor}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[id(9),actor]);return {rows:[{id:id(9)}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:true}]};
 if(sql.startsWith('select e.event_id')||sql.startsWith('select request_id')||sql.startsWith('select r.id,r.company_id')||sql.startsWith('select id, amount::text')){readQueries.push({sql,params});return {rows:[]};}
 throw Error('Unexpected query');
 },release:async()=>{}};}};
const historyOnly=createBusinessAdministrationRouter({...routerConfig,features:{history:true}});
for(const path of paths.filter(p=>p!==audit&&p!=='/business-review/history'))assert.equal((await historyOnly(req(path))).status,503);
assert.equal(opened,0);
assert.equal((await historyOnly(req(audit,{limit:2},'POST',{origin:'https://foreign.invalid'}))).status,403);
assert.equal(opened,0);
assert.equal((await historyOnly(req('/business-review/history?actor=forged',{limit:2}))).status,400);
assert.equal(opened,0);
let routed=await historyOnly(req('/business-review/history',{limit:2}));
assert.equal(routed.status,200);assert.deepEqual(await routed.json(),{status:'ok',page});
assert.equal(readQueries.at(-1).params.at(-1),3);
const serviceOnly=createBusinessAdministrationRouter({...routerConfig,features:{services:true}});
assert.equal((await serviceOnly(req(audit))).status,503);
routed=await serviceOnly(req(service,{limit:1}));assert.equal(routed.status,200);assert.deepEqual(await routed.json(),{status:'ok',page});
assert.ok(readQueries.at(-1).sql.startsWith('select r.id,r.company_id'));
const sponsorOnly=createBusinessAdministrationRouter({...routerConfig,features:{sponsorship:true}});
routed=await sponsorOnly(req('/business/sponsorship-report'));assert.equal(routed.status,200);assert.equal((await routed.json()).report.recordCount,0);
assert.equal((await sponsorOnly(req('/business-review'))).status,503);
assert.equal((await sponsorOnly(req('/business-review/payment/approve'))).status,404);
console.log('PASS unified business administration router, independent release gates, exact routes and read-only integration');


import {createBusinessDashboardClient} from '../client/proposals/business-dashboard-client.mjs';
let currentSession={actorId:actor,verified:true,role:'admin',accessToken:token},browserCalls=[],browserMode='ok',resolveBrowser;
const clientConfig={getSession:async()=>currentSession,fetchImpl:async(path,options)=>{
 browserCalls.push({path,options});
 if(browserMode==='delay')await new Promise(resolve=>{resolveBrowser=resolve;});
 if(browserMode==='denied')return new Response('{}',{status:403,headers:{'content-type':'application/json'}});
 return new Response(JSON.stringify({status:'ok',page:browserMode==='bad'?{...page,paymentActionsEnabled:true}:page,review:{paymentActionsEnabled:false},report:{recordCount:0,currencies:[]}}),{headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createBusinessDashboardClient(clientConfig).load('history'));assert.equal(browserCalls.length,0);
const dashboard=createBusinessDashboardClient({...clientConfig,enabled:true});
assert.deepEqual(await dashboard.load('history',{limit:10}),page);
assert.equal(browserCalls[0].path,audit);assert.equal(browserCalls[0].options.redirect,'error');assert.equal(browserCalls[0].options.cache,'no-store');assert.equal(browserCalls[0].options.headers.Authorization,'Bearer '+token);
assert.deepEqual(await dashboard.load('overview'),{paymentActionsEnabled:false});
await assert.rejects(()=>dashboard.load('decisions',{}));await assert.rejects(()=>dashboard.load('https://foreign.invalid'));
currentSession={...currentSession,role:'employer'};await assert.rejects(()=>dashboard.load('services'));
currentSession={...currentSession,role:'admin'};
for(const failure of ['denied','bad']){browserMode=failure;await assert.rejects(()=>dashboard.load('history'));}
browserMode='delay';let pendingRequest=dashboard.load('history');await Promise.resolve();await Promise.resolve();
dashboard.reset();assert.equal(browserCalls.at(-1).options.signal.aborted,true);resolveBrowser();await assert.rejects(()=>pendingRequest);
browserMode='delay';pendingRequest=dashboard.load('history');await Promise.resolve();await Promise.resolve();
currentSession={...currentSession,accessToken:'changed.fixture.token'};resolveBrowser();await assert.rejects(()=>pendingRequest);
console.log('PASS dashboard transport default gate, fixed read-only routes, session invalidation, abort and denied responses');


// The cancellation directory is a separately gated, read-only admin route.
calls=[];result=page;admission={actorId:actor,allowed:true};
const cancelHandler=createBusinessDirectoryHandler({...config,enabled:true,listServiceCancellations:async(t,a,f)=>{assert.equal(t,token);assert.equal(a,actor);calls.push(['cancellations',f]);return page;}});
const cancelFilter={companyId:company,limit:2,cursor:{event_id:id(8),created_at:cursor.created_at}};
response=await cancelHandler(req(cancellations,cancelFilter));assert.equal(response.status,200);assert.deepEqual(calls,['authorize',['cancellations',cancelFilter]]);
for(const bad of [{requestId:id(4),cursor:cancelFilter.cursor},{cursor:{id:id(8),created_at:cursor.created_at}},{status:'cancelled'},{requestId:'invalid'},{actorId:actor}])assert.equal((await cancelHandler(req(cancellations,bad))).status,400);
assert.equal((await serviceOnly(req(cancellations))).status,503);
const cancellationOnly=createBusinessAdministrationRouter({...routerConfig,features:{cancellations:true}});
const beforeCancellation=opened;
for(const path of paths.filter(p=>p!==cancellations))assert.equal((await cancellationOnly(req(path))).status,503);
assert.equal(opened,beforeCancellation);
routed=await cancellationOnly(req(cancellations,{companyId:company,requestId:id(4),limit:1}));
assert.equal(routed.status,200);assert.deepEqual(await routed.json(),{status:'ok',page});
assert.ok(readQueries.at(-1).sql.startsWith('select e.event_id'));
assert.deepEqual(readQueries.at(-1).params,[company,id(4),null,null,2]);
assert.equal((await cancellationOnly(req('/business/employer/service-cancellations'))).status,404);
console.log('PASS cancellation audit HTTP filters, exact lookup, global and feature gates, and read-only route isolation');
