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
