import assert from 'node:assert/strict';
import {createServiceReviewDirectory} from '../server/proposals/service-review-directory.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),company=id(2),credential='synthetic.fixture.token',time=Date.parse('2026-12-03T12:00:00Z');
const first={id:id(4),company_id:company,plan_id:'featured-weekly',price_revision:'fixture-1',status:'quote_review',created_at:'2026-12-03T11:00:00.000002Z',amount:'12.50',currency:'USD',requested_by:'private'};
const second={...first,id:id(3),created_at:'2026-12-03T11:00:00.000001Z'};
let calls=[],released=[],connections=0,checks=0,deny=false,lateDeny=false,rows=[first,second];
const config={now:()=>time,verifyCredential:async token=>{assert.equal(token,credential);return {sub:actor,session_id:id(9),role:'authenticated',is_anonymous:false,exp:time/1000+60};},connect:async()=>{connections++;return {query:async(sql,params=[])=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:!deny&&!(lateDeny&&checks===2)}]};}
 if(sql.startsWith('select r.id'))return {rows};
 throw Error('Unexpected SQL');
 },release:async destroy=>released.push(destroy)};}};
const disabled=createServiceReviewDirectory(config);await assert.rejects(()=>disabled(credential,actor));assert.equal(connections,0);
const list=createServiceReviewDirectory({...config,enabled:true});
let result=await list(credential,actor,{status:'quote_review',companyId:company,limit:1});
assert.equal(result.records.length,1);assert.equal(result.records[0].requestId,first.id);assert.equal(result.records[0].amount,'12.50');assert.deepEqual(result.nextCursor,{id:first.id,created_at:first.created_at});assert.equal(result.paymentActionsEnabled,false);
assert.ok(!JSON.stringify(result).includes('private'));assert.deepEqual(calls.find(c=>c.sql.startsWith('select r.id')).params,['quote_review',company,null,null,2]);assert.deepEqual(released,[false]);
rows=[second];result=await list(credential,actor,{cursor:result.nextCursor,limit:1});assert.equal(result.nextCursor,null);
rows=[{...first,plan_id:'free-employer',price_revision:null,amount:null,currency:null}];assert.equal((await list(credential,actor)).records[0].amount,null);
for(const bad of [[second,first],[first,first],[{...first,amount:'0'}],[{...first,created_at:'2026-02-30T00:00:00.000000Z'}],[{...first,price_revision:null}],[{...first,company_id:id(8)}]]){
 rows=bad;checks=0;released=[];await assert.rejects(()=>list(credential,actor,{companyId:company}));assert.deepEqual(released,[true]);
}
rows=[first];for(const scenario of ['deny','lateDeny']){checks=0;released=[];deny=scenario==='deny';lateDeny=scenario==='lateDeny';await assert.rejects(()=>list(credential,actor));assert.deepEqual(released,[true]);}
deny=lateDeny=false;const before=connections;for(const filter of [{limit:51},{status:'approved'},{companyId:'bad'},{cursor:{id:first.id,created_at:'bad'}}])await assert.rejects(()=>list(credential,actor,filter));assert.equal(connections,before);
console.log('PASS administrator service directory, exact cursor order, private field minimization, price integrity and role revocation checks');
