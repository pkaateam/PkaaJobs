import assert from 'node:assert/strict';
import {projectFounderNotificationHistory as project,createFounderNotificationHistoryReader as create} from '../server/proposals/telegram-founder-notification-history.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const at='2026-12-05T08:00:00.000001Z',authorized='2026-12-05T08:00:00.000002Z';
const row=(n,outcome,authorizedAt=authorized)=>({receiptId:id(n),eventId:id(n+100),botRole:'founder',kind:'daily_report',outcome,createdAt:at,authorizedAt,chatId:42,text:'PRIVATE'});
const rows=[row(4,'delivered'),row(3,'uncertain'),row(2,'claimed',null),row(1,'not_sent',null)];
const page=project(rows,{limit:3});assert.equal(page.records.length,3);assert.deepEqual(page.nextCursor,{receiptId:id(2),createdAt:at});assert.equal(page.records[0].manualReviewRequired,false);assert.equal(page.records[1].manualReviewRequired,true);assert.equal(page.records[2].manualReviewRequired,true);
assert.equal(project([rows[3]],{cursor:page.nextCursor,limit:3}).nextCursor,null);
assert.ok(Object.isFrozen(page.records));assert.ok(Object.isFrozen(page.records[0]));assert.doesNotMatch(JSON.stringify(page),/PRIVATE|chatId/);
for(const k of ['deliveryEnabled','retryEnabled','mutationEnabled'])assert.equal(page[k],false);
for(const bad of [[{...rows[0],botRole:'user'}],[{...rows[0],authorizedAt:null}],[{...rows[1],authorizedAt:null}],[{...rows[0],authorizedAt:'2026-12-05T08:00:00.000000Z'}],[{...rows[0],kind:'unknown'}],[rows[1],rows[0]],[rows[0],rows[0]],[rows[0],{...rows[1],eventId:rows[0].eventId}]])assert.throws(()=>project(bad));
for(const bad of [{limit:0},{limit:51},{kind:'recruitment_status'},{outcome:'sent'},{cursor:{...page.nextCursor,extra:true}},{actorId:id(50)}])assert.throws(()=>project([],bad));
assert.throws(()=>project([rows[0]],{cursor:page.nextCursor}));assert.throws(()=>project([rows[0]],{outcome:'claimed'}));
let reads=0,checks=0,mode='normal';
const founderId=id(50),token='synthetic';
const config={founderId,authorizeFounder:async credential=>{assert.equal(credential,token);checks++;return {id:mode==='foreign'?id(51):founderId,verified:true,active:!(mode==='revoked'&&checks===2),role:'admin'};},loadPage:async scope=>{reads++;assert.equal(scope.botRole,'founder');assert.equal(scope.limit,4);assert.ok(Object.isFrozen(scope));return mode==='mixed'?[{...rows[0],botRole:'user'}]:rows;}};
await assert.rejects(()=>create(config)(token,{limit:3}));assert.equal(reads,0);
const read=create({...config,enabled:true});
assert.deepEqual(await read(token,{limit:3}),page);assert.equal(checks,2);assert.equal(reads,1);
mode='foreign';await assert.rejects(()=>read(token,{limit:3}));assert.equal(reads,1);
mode='revoked';checks=0;await assert.rejects(()=>read(token,{limit:3}));assert.equal(checks,2);
mode='mixed';await assert.rejects(()=>read(token,{limit:3}));assert.equal(reads,3);
console.log('PASS founder receipt audit history: scope, cursor, privacy, ambiguous outcomes and authorization recheck');

import {createFounderNotificationHistoryHandler} from '../server/proposals/telegram-founder-notification-history-http.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
{
 const origin='https://fixture.invalid',jwt='synthetic.fixture.token';
 let admissions=0,authorizations=0,loads=0,mode='normal';
 const httpConfig={enabled:true,origin,founderId,authorizeRequest:async credential=>{assert.equal(credential,jwt);admissions++;return {actorId:mode==='foreign'?id(99):founderId,allowed:mode!=='limited'};},authorizeFounder:async credential=>{assert.equal(credential,jwt);authorizations++;return {id:founderId,verified:true,active:!(mode==='revoked'&&authorizations===2),role:'admin'};},loadPage:async scope=>{loads++;assert.equal(scope.botRole,'founder');assert.equal(scope.limit,4);return mode==='mixed'?[{...rows[0],botRole:'user'}]:rows;}};
 const req=({url=origin+'/business-admin/notification-history',method='POST',headerOrigin=origin,credential=jwt,body='{"limit":3}',contentType='application/json'}={})=>new Request(url,{method,headers:{origin:headerOrigin,authorization:'Bearer '+credential,'content-type':contentType},...(method==='POST'?{body}:{})});
 const handler=createFounderNotificationHistoryHandler(httpConfig);
 assert.equal((await createFounderNotificationHistoryHandler({...httpConfig,enabled:false})(req())).status,503);
 assert.equal((await createBusinessAdministrationRouter({enabled:true,origin})(req())).status,503);
 assert.equal((await handler(req({url:'https://foreign.invalid/business-admin/notification-history'}))).status,403);
 assert.equal((await handler(req({headerOrigin:'https://foreign.invalid'}))).status,403);
 assert.equal((await handler(req({method:'GET'}))).status,405);
 assert.equal((await handler(req({url:origin+'/business-admin/notification-history?actor=forged'}))).status,400);
 assert.equal((await handler(req({credential:'invalid'}))).status,401);
 assert.equal(admissions,0);
 for(const body of ['null','[]','{"limit":51}','{"actorId":"forged"}','x'.repeat(2049)])assert.equal((await handler(req({body}))).status,400);
 assert.equal((await handler(req({contentType:'text/plain'}))).status,400);
 assert.equal(loads,0);assert.equal(authorizations,0);
 const response=await handler(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual((await response.json()).page,page);
 assert.equal(loads,1);assert.equal(authorizations,2);
 mode='foreign';assert.equal((await handler(req())).status,403);assert.equal(loads,1);
 mode='limited';assert.equal((await handler(req())).status,429);assert.equal(loads,1);
 mode='revoked';authorizations=0;assert.equal((await handler(req())).status,503);assert.equal(loads,2);
 mode='mixed';assert.equal((await handler(req())).status,503);assert.equal(loads,3);
}
console.log('PASS founder notification history HTTP: closed route, exact origin, admission, filters, privacy and revocation');

import {createFounderNotificationHistoryDatabaseReader} from '../server/proposals/telegram-founder-notification-history-db.mjs';
{
 const sessionId=id(70),clock=Date.parse('2026-12-05T08:00:00Z'),credential='synthetic.fixture.token';
 let mode='normal',connections=0,verified=0,queries=[],released=[];
 const databaseRows=rows.map(r=>({receipt_id:r.receiptId,event_id:r.eventId,bot_role:r.botRole,kind:r.kind,outcome:r.outcome,created_at:r.createdAt,authorized_at:r.authorizedAt,private_note:'PRIVATE'}));
 const config={enabled:true,founderId,now:()=>clock,verifyCredential:async value=>{assert.equal(value,credential);verified++;return {sub:mode==='foreign'?id(71):founderId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{
  connections++;let checks=0;
  return {query:async(sql,params)=>{
   queries.push({sql,params});
   if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
   if(sql.startsWith('select set_config'))return {rows:[{}]};
   if(sql.startsWith('select id from auth.users'))return {rows:[{id:founderId}]};
   if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='missing_session'?[]:[{id:sessionId}]};
   if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founderId,active:true,administrator:!(mode==='revoked'&&checks===2)}]};}
   if(sql.startsWith('select r.receipt_id')){assert.ok(sql.includes("r.bot_role='founder' and q.user_id is null"));assert.deepEqual(params,[null,null,null,null,4]);return {rows:mode==='mixed'?[{...databaseRows[0],bot_role:'user'}]:databaseRows};}
   throw Error('Unexpected query');
  },release:async discard=>released.push(discard)};
 }};
 await assert.rejects(()=>createFounderNotificationHistoryDatabaseReader({...config,enabled:false})(credential,{limit:3}));assert.equal(connections,0);
 const read=createFounderNotificationHistoryDatabaseReader(config);
 assert.deepEqual(await read(credential,{limit:3}),page);assert.equal(connections,1);assert.equal(verified,4); // Includes the required post-commit credential recheck.
 assert.deepEqual(released,[false]);assert.equal(queries.at(-1).sql,'commit');
 mode='foreign';await assert.rejects(()=>read(credential,{limit:3}));assert.equal(connections,1);
 for(const failure of ['missing_session','mixed','revoked']){
  mode=failure;queries=[];await assert.rejects(()=>read(credential,{limit:3}));assert.equal(queries.at(-1).sql,'rollback');assert.equal(released.at(-1),true);
  if(failure==='missing_session')assert.ok(!queries.some(q=>q.sql.startsWith('select r.receipt_id')));
 }
}
console.log('PASS dedicated founder notification history database: fixed read query, live session, role revocation and connection disposal');
