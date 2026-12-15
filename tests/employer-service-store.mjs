import assert from 'node:assert/strict';
import {createEmployerServiceStore} from '../server/proposals/employer-service-store.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),company=id(2),requestId=id(3),credential='synthetic.fixture.token';
const request={companyId:company,requestId,planId:'featured-weekly',expectedRevision:'fixture-1'};
const price={planId:request.planId,amount:'12.50',currency:'USD',revision:'fixture-1'};
let calls=[],transactions=0,ownership=true,wrongOwner=false,wrongPrice=false,wrongResult=false,failInsert=false,commercialEnabled=true;
const config={runEmployerTransaction:async(token,actorId,companyId,work)=>{
 assert.equal(token,credential);assert.equal(actorId,actor);assert.equal(companyId,company);transactions++;
 return work({query:async(sql,params)=>{
 calls.push({sql,params});
 if(sql.startsWith('select c.id'))return {rows:ownership?[{id:company,owner_id:wrongOwner?id(9):actor,verification_status:'verified'}]:[]};
 if(sql.startsWith('select amount'))return {rows:[{amount:wrongPrice?'0.01':price.amount,currency:price.currency}]};
 if(sql.startsWith('insert into')){if(failInsert)throw Error('duplicate');return {rows:[{id:params[0],company_id:params[1],requested_by:wrongResult?id(9):params[2],plan_id:params[3],price_revision:params[4],status:'quote_review'}]};}
 throw Error('Unexpected SQL');
 }});
},loadConfiguration:async()=>({approvedPrices:[price],commercialEnabled})};
const disabled=createEmployerServiceStore(config);
await assert.rejects(()=>disabled(credential,actor,request));assert.equal(transactions,0);
const store=createEmployerServiceStore({...config,enabled:true});
let result=await store(credential,actor,request);
assert.equal(result.requestId,requestId);assert.equal(result.price.amount,'12.50');assert.equal(result.paymentCollected,false);assert.equal(result.entitlementGranted,false);
assert.deepEqual(calls.at(-1).params,[requestId,company,actor,request.planId,price.revision]);
assert.ok(calls[0].sql.includes("r.role='employer'"));assert.ok(calls[0].sql.includes('private.account_access_allowed()'));
assert.ok(!calls.some(c=>/^(update|delete) /i.test(c.sql)));
calls=[];result=await store(credential,actor,{...request,planId:'free-employer',expectedRevision:null});assert.equal(result.price.amount,'0.00');assert.equal(calls.length,2);assert.equal(calls.at(-1).params[4],null);
for(const scenario of ['ownership','wrongOwner','wrongPrice','wrongResult','failInsert','disabledCommercial','stale']){
 calls=[];ownership=true;wrongOwner=wrongPrice=wrongResult=failInsert=false;commercialEnabled=true;let input=request;
 if(scenario==='ownership')ownership=false;
 if(scenario==='wrongOwner')wrongOwner=true;
 if(scenario==='wrongPrice')wrongPrice=true;
 if(scenario==='wrongResult')wrongResult=true;
 if(scenario==='failInsert')failInsert=true;
 if(scenario==='disabledCommercial')commercialEnabled=false;
 if(scenario==='stale')input={...request,expectedRevision:'old'};
 await assert.rejects(()=>store(credential,actor,input));
 if(!['wrongResult','failInsert'].includes(scenario))assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
}
const count=transactions;
for(const bad of [{...request,companyId:'bad'},{...request,requestId:'bad'},{...request,planId:'unknown'},{...request,expectedRevision:null},{...request,planId:'free-employer'}])await assert.rejects(()=>store(credential,actor,bad));
assert.equal(transactions,count);
console.log('PASS owner-scoped employer service quote persistence, trusted price revision, disabled activation and failed request handling');
