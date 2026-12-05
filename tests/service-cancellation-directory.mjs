import assert from 'node:assert/strict';
import {createServiceCancellationDirectory} from '../server/proposals/service-cancellation-directory.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),actor=id(1),company=id(2),session=id(3),token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z'),ts='2026-12-03T11:00:00.000001Z';
const row=(n,overrides={})=>({event_id:id(n),request_id:id(n+20),company_id:company,plan_id:'featured-weekly',status:'cancelled',created_at:ts,reason:'PRIVATE REASON',actor_id:id(99),...overrides});
let rows=[row(6),row(5),row(4)],mode='normal',calls=[],checks=0,connections=0,releases=[];
const config={now:()=>clock,verifyCredential:async t=>{assert.equal(t,token);return {sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params)=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select e.event_id'))return {rows};
 throw Error('Unexpected SQL');
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createServiceCancellationDirectory(config)(token,actor,{}));assert.equal(connections,0);
const directory=createServiceCancellationDirectory({...config,enabled:true});
let page=await directory(token,actor,{companyId:company,limit:2});
assert.deepEqual(page.records.map(r=>r.eventId),[id(6),id(5)]);assert.deepEqual(page.nextCursor,{event_id:id(5),created_at:ts});
assert.equal(page.paymentActionsEnabled,false);assert.ok(!JSON.stringify(page).includes('PRIVATE REASON'));assert.ok(!JSON.stringify(page).includes(id(99)));
assert.deepEqual(calls.find(c=>c.sql.startsWith('select e.event_id')).params,[company,null,null,null,3]);assert.equal(calls.at(-1).sql,'commit');assert.deepEqual(releases,[false]);
rows=[row(4)];page=await directory(token,actor,{companyId:company,cursor:{event_id:id(5),created_at:ts},limit:2});assert.equal(page.records[0].eventId,id(4));assert.equal(page.nextCursor,null);
page=await directory(token,actor,{requestId:id(24)});assert.equal(page.records[0].requestId,id(24));
rows=[];assert.deepEqual((await directory(token,actor,{})).records,[]);
for(const filter of [{limit:51},{actorId:actor},{cursor:{event_id:id(5),created_at:'invalid'}},{requestId:id(24),cursor:{event_id:id(5),created_at:ts}}]){const before=connections;await assert.rejects(()=>directory(token,actor,filter));assert.equal(connections,before);}
for(const invalid of [[row(4,{status:'quote_review'})],[row(4),row(4)],[row(4),row(5)],[row(4,{company_id:id(9)})],[row(5,{request_id:id(24)}),row(4)]]){rows=invalid;await assert.rejects(()=>directory(token,actor,{companyId:company}));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);}
rows=[row(4)];for(const failure of ['denied','revoked']){mode=failure;checks=0;calls=[];await assert.rejects(()=>directory(token,actor,{}));assert.equal(calls.at(-1).sql,'rollback');if(failure==='denied')assert.ok(!calls.some(c=>c.sql.startsWith('select e.event_id')));}
console.log('PASS administrator cancellation directory, privacy projection, exact lookup, paging and late authorization denial');
