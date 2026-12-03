import assert from 'node:assert/strict';
import {createEmployerServiceCancellationHandler} from '../server/proposals/employer-service-cancellation-http.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),actor=id(1),company=id(2),session=id(3),requestId=id(4),eventId=id(5),origin='https://fixture.example.invalid',token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z'),ts='2026-12-03T11:00:00.000001Z';
const path='/business/employer/service-cancellations',data={companyId:company,requestId,eventId,reason:'No longer required'};
let mode='normal',admissions=0,connections=0,queries=[],releases=[];
const row={id:requestId,company_id:company,requested_by:actor,status:'quote_review'};
const config={origin,now:()=>clock,authorizeRequest:async t=>{assert.equal(t,token);admissions++;if(mode==='denied')throw Error('Private failure');return {actorId:actor,allowed:mode!=='limited'};},verifyCredential:async t=>{assert.equal(t,token);return {sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params)=>{
 queries.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:actor}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='revoked'?[]:[{id:session}]};
 if(sql.startsWith('select user_id'))return {rows:[{user_id:actor}]};
 if(sql.startsWith('select id from public.companies'))return {rows:mode==='foreign'?[]:[{id:company}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,employer:true,session:true,company:true}]};
 if(sql.startsWith('select id,company_id'))return {rows:[{...row,status:mode==='duplicate'?'cancelled':'quote_review'}]};
 if(sql.startsWith('update private.business_service_requests'))return {rows:[{...row,status:'cancelled'}]};
 if(sql.startsWith('insert into private.business_service_cancellations')){if(mode==='auditFailure')throw Error('Private audit failure');return {rows:[{request_id:requestId,event_id:eventId,actor_id:actor,created_at:ts}]};}
 throw Error('Unexpected SQL');
 },release:async destroy=>releases.push(destroy)};}};
const req=(payload=data,url=path,headers={},method='POST')=>new Request(origin+url,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},body:method==='POST'?JSON.stringify(payload):undefined});
assert.equal((await createEmployerServiceCancellationHandler(config)(req())).status,503);assert.equal(admissions,0);
const handler=createEmployerServiceCancellationHandler({...config,enabled:true});
for(const [request,status] of [[req(data,path,{},'GET'),405],[req(data,path,{origin:'https://foreign.invalid'}),403],[req(data,path,{authorization:'Bearer invalid'}),401],[req(data,path+'?actor=forged'),400],[req(data,'/unknown'),404]])assert.equal((await handler(request)).status,status);
assert.equal(admissions,0);
assert.equal((await handler(new Request('https://foreign.invalid'+path,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)}))).status,403);
assert.equal(admissions,0);assert.equal(connections,0);
for(const payload of [null,[],{}, {...data,actorId:actor},{...data,reason:'short'},{...data,reason:'Invalid\nreason'},{...data,eventId:'invalid'},{...data,reason:'x'.repeat(5000)}])assert.equal((await handler(req(payload))).status,400);
assert.equal(connections,0);
mode='denied';assert.equal((await handler(req())).status,403);mode='limited';assert.equal((await handler(req())).status,429);assert.equal(connections,0);
mode='normal';let response=await handler(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await response.json(),{status:'cancelled',requestId,companyId:company,eventId,createdAt:ts,paymentChanged:false,entitlementGranted:false});
assert.equal(queries.at(-1).sql,'commit');assert.deepEqual(releases,[false]);assert.deepEqual(queries.find(q=>q.sql.startsWith('insert into')).params,[requestId,eventId,actor,data.reason]);
for(const failure of ['foreign','revoked','duplicate','auditFailure']){mode=failure;queries=[];response=await handler(req());assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});assert.equal(queries.at(-1).sql,'rollback');if(failure!=='auditFailure')assert.ok(!queries.some(q=>q.sql.startsWith('update private')));}
console.log('PASS protected employer cancellation API, authorization, bounded input, audit rollback and payment isolation');
