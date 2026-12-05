import assert from 'node:assert/strict';
import {createEmployerServiceHistory} from '../server/proposals/employer-service-history.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),actor=id(1),company=id(2),session=id(3),token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z');
const ts='2026-12-03T11:00:00.000001Z';
const row=(n,overrides={})=>({id:id(n),company_id:company,plan_id:'featured-weekly',price_revision:'v1',status:'quote_review',created_at:ts,amount:'12.50',currency:'USD',...overrides});
let rows=[row(6),row(5),row(4)],mode='normal',calls=[],checks=0,releases=[],connections=0;
const config={now:()=>clock,verifyCredential:async t=>{assert.equal(t,token);return {sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params)=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:actor}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='revoked'?[]:[{id:session}]};
 if(sql.startsWith('select user_id'))return {rows:[{user_id:actor}]};
 if(sql.startsWith('select id from public.companies'))return {rows:mode==='foreign'?[]:[{id:company}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,employer:true,session:true,company:!(mode==='lateRevocation'&&checks===2)}]};}
 if(sql.startsWith('select r.id'))return {rows};
 throw Error('Unexpected query');
 },release:async destroy=>releases.push(destroy)};}};
const disabled=createEmployerServiceHistory(config);
await assert.rejects(()=>disabled(token,actor,{companyId:company}));assert.equal(connections,0);
const history=createEmployerServiceHistory({...config,enabled:true});
let result=await history(token,actor,{companyId:company,limit:2});assert.deepEqual(result.records.map(r=>r.requestId),[id(6),id(5)]);assert.deepEqual(result.nextCursor,{id:id(5),created_at:ts});assert.equal(result.paymentActionsEnabled,false);assert.equal(result.records[0].amount,'12.50');assert.ok(!Object.hasOwn(result.records[0],'requested_by'));
const query=calls.find(c=>c.sql.startsWith('select r.id'));assert.match(query.sql,/r.requested_by=\$1::uuid/);assert.match(query.sql,/c.owner_id=\$1::uuid/);assert.deepEqual(query.params,[actor,company,null,null,null,null,3]);assert.deepEqual(releases,[false]);
rows=[row(4,{plan_id:'free-employer',price_revision:null,amount:null,currency:null})];result=await history(token,actor,{companyId:company,cursor:{id:id(5),created_at:ts},limit:2});assert.equal(result.records[0].requestId,id(4));assert.equal(result.nextCursor,null);
result=await history(token,actor,{companyId:company,requestId:id(4)});assert.equal(result.records.length,1);
rows=[];assert.deepEqual((await history(token,actor,{companyId:company,requestId:id(9)})).records,[]);
for(const bad of [{companyId:company,limit:51},{companyId:company,actorId:actor},{companyId:company,cursor:{id:id(4),created_at:'invalid'}},{companyId:company,requestId:id(4),cursor:{id:id(5),created_at:ts}}]){const before=connections;await assert.rejects(()=>history(token,actor,bad));assert.equal(connections,before);}
for(const invalid of [[row(4,{company_id:id(9)})],[row(4),row(4)],[row(4),row(5)],[row(4,{amount:'0.00'})]]){rows=invalid;await assert.rejects(()=>history(token,actor,{companyId:company}));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);}
rows=[row(4)];for(const failure of ['foreign','revoked','lateRevocation']){mode=failure;checks=0;calls=[];await assert.rejects(()=>history(token,actor,{companyId:company}));assert.equal(calls.at(-1).sql,'rollback');if(failure!=='lateRevocation')assert.ok(!calls.some(c=>c.sql.startsWith('select r.id')));}
console.log('PASS owner-scoped employer quotation history, exact lookup, paging, price integrity and authorization recheck');
