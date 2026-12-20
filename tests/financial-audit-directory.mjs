import assert from 'node:assert/strict';
import {createFinancialAuditDirectory} from '../server/proposals/financial-audit-directory.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),payment=id(2),credential='synthetic.fixture.token',time=Date.parse('2026-12-03T12:00:00Z');
const first={request_id:id(4),payment_id:payment,decision:'acknowledged',disposition:'recorded_paid_match',created_at:'2026-12-03T11:00:00.000002Z',reason:'private reason',actor_id:id(8),evidence_digest:'private evidence'};
const second={...first,request_id:id(3),created_at:'2026-12-03T11:00:00.000001Z'};
let calls=[],released=[],connections=0,checks=0,deny=false,lateDeny=false,rows=[first,second];
const config={now:()=>time,verifyCredential:async token=>{assert.equal(token,credential);return {sub:actor,session_id:id(9),role:'authenticated',is_anonymous:false,exp:time/1000+60};},connect:async()=>{connections++;return {query:async(sql,params=[])=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users where'))return {rows:[{id:actor}]};
 if(sql.startsWith('select id from auth.sessions where'))return {rows:[{id:id(9)}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:!deny&&!(lateDeny&&checks===2)}]};}
 if(sql.startsWith('select request_id'))return {rows};
 throw Error('Unexpected SQL');
 },release:async destroy=>released.push(destroy)};}};
const disabled=createFinancialAuditDirectory(config);await assert.rejects(()=>disabled(credential,actor));assert.equal(connections,0);
const list=createFinancialAuditDirectory({...config,enabled:true});
let result=await list(credential,actor,{paymentId:payment,decision:'acknowledged',limit:1});
assert.deepEqual(result.records,[{requestId:first.request_id,paymentId:payment,decision:first.decision,disposition:first.disposition,createdAt:first.created_at}]);assert.deepEqual(result.nextCursor,{request_id:first.request_id,created_at:first.created_at});assert.equal(result.paymentActionsEnabled,false);
assert.ok(!JSON.stringify(result).includes('private'));assert.deepEqual(calls.find(c=>c.sql.startsWith('select request_id')).params,[payment,'acknowledged',null,null,2]);assert.deepEqual(released,[false]);
rows=[second];result=await list(credential,actor,{cursor:result.nextCursor,limit:1});assert.equal(result.nextCursor,null);
rows=[];assert.deepEqual((await list(credential,actor)).records,[]);
for(const bad of [[second,first],[first,first],[{...first,disposition:'missing_statement'}],[{...first,decision:'approve_payment'}],[{...first,created_at:'2026-02-30T00:00:00.000000Z'}],[{...first,payment_id:id(8)}]]){
 rows=bad;checks=0;released=[];await assert.rejects(()=>list(credential,actor,{paymentId:payment}));assert.deepEqual(released,[true]);
}
rows=[first];for(const scenario of ['deny','lateDeny']){checks=0;released=[];deny=scenario==='deny';lateDeny=scenario==='lateDeny';await assert.rejects(()=>list(credential,actor));assert.deepEqual(released,[true]);}
deny=lateDeny=false;const before=connections;for(const filter of [{limit:51},{decision:'approve_payment'},{paymentId:'bad'},{cursor:{request_id:first.request_id,created_at:'bad'}}])await assert.rejects(()=>list(credential,actor,filter));assert.equal(connections,before);
console.log('PASS financial audit directory, cursor paging, review consistency, private field minimization and administrator authorization');


import {createFinancialAuditHandler} from '../server/proposals/financial-audit-http.mjs';
const origin='https://fixture.example.invalid';
let connectionsHttp=0,flow=[],disposals=[],mode='success';
const httpConfig={origin,now:()=>time,verifyCredential:async token=>{assert.equal(token,credential);if(mode==='token')throw Error('private token error');return {sub:actor,session_id:id(9),role:'authenticated',is_anonymous:false,exp:time/1000+60};},connect:async()=>{const connection=++connectionsHttp;let checks=0;return {query:async(sql,params=[])=>{
 flow.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users where'))return {rows:[{id:actor}]};
 if(sql.startsWith('select id from auth.sessions where'))return {rows:[{id:id(9)}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&connection===2&&checks===2)}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:mode!=='limited'}]};
 if(sql.startsWith('select request_id')){if(mode==='database')throw Error('private database error');return {rows:params[2]?[second]:[first,second]};}
 throw Error('Unexpected query');
 },release:async destroy=>disposals.push(destroy)};}};
const req=(body={},headers={},path='/business-review/history')=>new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+credential,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
const handler=createFinancialAuditHandler({...httpConfig,enabled:true});
assert.equal((await createFinancialAuditHandler(httpConfig)(req())).status,503);
assert.equal((await handler(req({}, {origin:'https://other.invalid'}))).status,403);
assert.equal((await handler(req({}, {},'/unknown'))).status,404);
assert.equal(connectionsHttp,0);
let response=await handler(req({paymentId:payment,decision:'acknowledged',limit:1}));
assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
let body=await response.json();assert.equal(body.history.records[0].requestId,first.request_id);assert.ok(!JSON.stringify(body).includes('private'));assert.equal(connectionsHttp,2);
connectionsHttp=0;response=await handler(req({limit:1,cursor:body.history.nextCursor}));assert.equal(response.status,200);body=await response.json();assert.equal(body.history.records[0].requestId,second.request_id);assert.equal(body.history.nextCursor,null);
for(const bad of [{actorId:actor},{limit:51},{decision:'approve_payment'},{cursor:{request_id:first.request_id,created_at:'bad'}},{paymentId:'x'.repeat(5000)}]){
 connectionsHttp=0;flow=[];response=await handler(req(bad));assert.equal(response.status,400);assert.equal(connectionsHttp,1);assert.ok(!flow.some(x=>x.sql.startsWith('select request_id')));
}
for(const [failure,status,count] of [['token',403,0],['denied',403,1],['limited',429,1],['revoked',503,2],['database',503,2]]){
 mode=failure;connectionsHttp=0;flow=[];disposals=[];response=await handler(req());assert.equal(response.status,status);assert.equal(connectionsHttp,count);
 assert.ok(!(await response.text()).includes('private'));
 if(count===2){assert.equal(flow.at(-1).sql,'rollback');assert.equal(disposals.at(-1),true);}
}
console.log('PASS integrated financial history HTTP, bounded filters, paging, privacy and role recheck');
