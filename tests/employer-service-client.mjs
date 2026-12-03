import assert from 'node:assert/strict';
import {createEmployerServiceClient} from '../client/proposals/employer-service-client.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const owner=id(1),company=id(2),origin='https://fixture.example.invalid',token='synthetic.fixture.token';
const initial={owner,generation:1,verifiedEmployer:true,accessToken:token,companies:[{id:company,owner_id:owner,verification_status:'verified'}]};
const free={companyId:company,planId:'free-employer',expectedRevision:null,expectedAmount:'0.00',expectedCurrency:'USD'};
const paid={companyId:company,planId:'featured-weekly',expectedRevision:'v1',expectedAmount:'12.50',expectedCurrency:'USD'};
let session=initial,mode='normal',calls=[],counter=10,refresh=0,pending;
const config={origin,getSession:()=>session,ensureSession:async()=>{refresh++;if(mode==='refreshChange')session={...session,generation:2};},newId:()=>id(++counter),fetchImpl:async(url,options)=>{
 calls.push({url,options});const data=JSON.parse(options.body);
 if(mode==='network')throw Error('private network');
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 const price=data.planId==='free-employer'?{amount:'0.00',currency:'USD',revision:null}:{amount:mode==='priceMismatch'?'13.50':'12.50',currency:'USD',revision:'v1'};
 return new Response(JSON.stringify({status:'recorded',requestId:data.requestId,companyId:data.companyId,planId:data.planId,price,reviewStatus:'quote_review',paymentCollected:mode==='unsafe',entitlementGranted:false}),{status:201,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createEmployerServiceClient(config).submit(free));assert.equal(refresh,0);
const client=createEmployerServiceClient({...config,enabled:true});
session={...initial,companies:[]};await assert.rejects(()=>client.submit(free));assert.equal(calls.length,0);session=initial;
mode='refreshChange';await assert.rejects(()=>client.submit(free));assert.equal(calls.length,0);session=initial;mode='normal';
const result=await client.submit(free);assert.equal(result.price.amount,'0.00');assert.equal(result.paymentCollected,false);assert.equal(client.status(company,'free-employer').state,'recorded');
assert.equal(calls[0].url,origin+'/business/employer/service-requests');assert.equal(calls[0].options.redirect,'error');assert.deepEqual(Object.keys(JSON.parse(calls[0].options.body)).sort(),['companyId','expectedRevision','planId','requestId']);
await assert.rejects(()=>client.submit(free));assert.equal(calls.length,1);
mode='priceMismatch';await assert.rejects(()=>client.submit(paid));assert.equal(client.status(company,paid.planId).state,'unconfirmed');await assert.rejects(()=>client.submit(paid));assert.equal(calls.length,2);
for(const failure of ['network','unsafe']){session={...initial,generation:session.generation+1};mode=failure;await assert.rejects(()=>client.submit(free));assert.equal(client.status(company,free.planId).state,'unconfirmed');}
session={...initial,generation:session.generation+1};mode='pending';const task=client.submit(free);await new Promise(r=>setImmediate(r));await assert.rejects(()=>client.submit(paid));session={...initial,generation:session.generation+1};client.sync();pending();await assert.rejects(()=>task);assert.equal(client.status(company,free.planId),null);assert.equal(calls.at(-1).options.signal.aborted,true);
console.log('PASS employer quotation client ownership, duplicate and uncertain writes, exact quote response and session isolation');
