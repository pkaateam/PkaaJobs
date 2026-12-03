import assert from 'node:assert/strict';
import {createFounderPricingClient} from '../client/proposals/founder-pricing-client.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),origin='https://fixture.example.invalid',token='synthetic.fixture.token',ts='2026-12-03T11:00:00.000001Z';
const price={planId:'featured-weekly',revision:'v1',amount:'12.50',currency:'USD'},initial={owner:founder,verifiedAdmin:true,generation:1,accessToken:token};
let session=initial,calls=[],mode='normal',pending;
const config={origin,founderId:founder,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 const input=JSON.parse(options.body);calls.push({url,input,signal:options.signal});
 if(mode==='pending')await new Promise(r=>pending=r);
 if(url.endsWith('/price-record')){
  if(mode==='network')throw Error('Private network failure');
  return new Response(JSON.stringify({status:'recorded',price:{...price,recorded:true,published:mode==='unsafe',checkoutEnabled:false,entitlementGranted:false}}),{status:201,headers:{'content-type':'application/json'}});
 }
 return new Response(JSON.stringify({status:'ok',page:{records:mode==='missing'?[]:[{...price,amount:mode==='mismatch'?'13.50':price.amount,approvedAt:ts,approvedBy:id(99)}],nextCursor:null,paymentActionsEnabled:false,publicationActionsEnabled:false}}),{status:200,headers:{'content-type':'application/json'}});
}};
const disabled=createFounderPricingClient(config);await assert.rejects(()=>disabled.history({planId:price.planId}));assert.equal(calls.length,0);
const client=createFounderPricingClient({...config,enabled:true});session={...initial,owner:id(2)};await assert.rejects(()=>client.record({...price,confirmed:true}));assert.equal(calls.length,0);session=initial;
await assert.rejects(()=>client.record(price));await assert.rejects(()=>client.record({...price,confirmed:true,amount:'0'}));assert.equal(calls.length,0);
let result=await client.record({...price,confirmed:true});assert.equal(result.published,false);assert.equal(client.status(price.planId,price.revision),'recorded');await assert.rejects(()=>client.record({...price,confirmed:true}));assert.equal(calls.length,1);
assert.equal(calls[0].url,origin+'/business-admin/price-record');assert.deepEqual(calls[0].input,{...price,confirmed:true});
for(const failure of ['network','unsafe']){
 session={...initial,generation:session.generation+1};mode=failure;
 await assert.rejects(()=>client.record({...price,confirmed:true}));assert.equal(client.status(price.planId,price.revision),'unconfirmed');
 await assert.rejects(()=>client.record({...price,confirmed:true}));
 mode='missing';await client.history({planId:price.planId,revision:price.revision});assert.equal(client.status(price.planId,price.revision),'unconfirmed');
 mode='mismatch';await client.history({planId:price.planId,revision:price.revision});assert.equal(client.status(price.planId,price.revision),'unconfirmed');
 mode='normal';result=await client.history({planId:price.planId,revision:price.revision});assert.equal(client.status(price.planId,price.revision),'recorded');assert.ok(!Object.hasOwn(result.records[0],'approvedBy'));
}
session={...initial,generation:10};mode='pending';const task=client.record({...price,confirmed:true});await new Promise(r=>setImmediate(r));session={...initial,generation:11};client.sync();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).signal.aborted,true);assert.equal(client.status(price.planId,price.revision),null);
console.log('PASS founder pricing client explicit confirmation, exact revision recovery, private projection and session isolation');
