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


// Reconcile a positively matched original request; absence never proves failure.
let historyMode='missing',historyCalls=[],originalId;
session=initial;
const reconciler=createEmployerServiceClient({...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);historyCalls.push({url,body});
 if(url.endsWith('/service-requests')){originalId=body.requestId;throw Error('Unconfirmed write');}
 const row={requestId:originalId,companyId:company,planId:'featured-weekly',priceRevision:'v1',status:'quote_review',createdAt:'2026-12-03T11:00:00.000001Z',amount:'12.50',currency:'USD',privateNote:'not projected'};
 if(historyMode==='mismatch')row.amount='13.50';
 if(historyMode==='foreign')row.companyId=id(9);
 if(historyMode==='cancelled')row.status='cancelled';
 if(historyMode==='wrongId')row.requestId=id(9);
 return new Response(JSON.stringify({status:'ok',records:historyMode==='missing'?[]:[row],nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
}});
mode='normal';
await assert.rejects(()=>reconciler.submit(paid));
assert.equal(reconciler.status(company,paid.planId).state,'unconfirmed');
const lookup={companyId:company,requestId:originalId,limit:1};
assert.deepEqual((await reconciler.history(lookup)).records,[]);
assert.equal(reconciler.status(company,paid.planId).state,'unconfirmed');
historyMode='mismatch';await reconciler.history(lookup);assert.equal(reconciler.status(company,paid.planId).state,'unconfirmed');
for(const failure of ['foreign','wrongId']){historyMode=failure;await assert.rejects(()=>reconciler.history(lookup));assert.equal(reconciler.status(company,paid.planId).state,'unconfirmed');}
historyMode='normal';const recovered=await reconciler.history(lookup);
assert.equal(recovered.records[0].requestId,originalId);assert.ok(!Object.hasOwn(recovered.records[0],'privateNote'));
assert.equal(reconciler.status(company,paid.planId).state,'recorded');
historyMode='cancelled';await reconciler.history(lookup);assert.equal(reconciler.status(company,paid.planId).state,'cancelled');
await assert.rejects(()=>reconciler.submit(paid));assert.equal(historyCalls.filter(c=>c.url.endsWith('/service-requests')).length,1);
session={...initial,generation:2};reconciler.sync();assert.equal(reconciler.status(company,paid.planId),null);
console.log('PASS exact quotation reconciliation, missing and mismatched results remain uncertain, cancelled status and privacy projection');


// Cancellation requires verified history and explicit confirmation.
session={...initial,generation:20};let cancelMode='success',cancelCalls=[],rowState='quote_review',cancelId=id(90);
const cancelClient=createEmployerServiceClient({...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);cancelCalls.push({url,body,signal:options.signal});
 if(url.endsWith('/service-history'))return new Response(JSON.stringify({status:'ok',records:[{requestId:cancelId,companyId:company,planId:'free-employer',priceRevision:null,amount:null,currency:null,status:rowState,createdAt:'2026-12-03T11:00:00.000001Z'}],nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
 if(cancelMode==='network')throw Error('Unconfirmed response');
 if(cancelMode==='pending')await new Promise(resolve=>pending=resolve);
 return new Response(JSON.stringify({status:'cancelled',companyId:body.companyId,requestId:body.requestId,eventId:body.eventId,createdAt:'2026-12-03T11:00:00.000001Z',paymentChanged:cancelMode==='unsafe',entitlementGranted:false}),{status:200,headers:{'content-type':'application/json'}});
}});
const cancellation={companyId:company,requestId:cancelId,reason:'No longer required',confirmed:true};
await assert.rejects(()=>cancelClient.cancel(cancellation));assert.equal(cancelCalls.length,0);
await cancelClient.history({companyId:company,requestId:cancelId});
await assert.rejects(()=>cancelClient.cancel({...cancellation,confirmed:false}));assert.equal(cancelCalls.length,1);
const cancelled=await cancelClient.cancel(cancellation);assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.paymentChanged,false);assert.equal(cancelClient.cancellationStatus(company,cancelId).state,'cancelled');
await assert.rejects(()=>cancelClient.cancel(cancellation));assert.equal(cancelCalls.length,2);
for(const failure of ['network','unsafe']){
 session={...initial,generation:session.generation+1};rowState='quote_review';cancelMode=failure;
 await cancelClient.history({companyId:company,requestId:cancelId});
 await assert.rejects(()=>cancelClient.cancel(cancellation));assert.equal(cancelClient.cancellationStatus(company,cancelId).state,'unconfirmed');
 await assert.rejects(()=>cancelClient.cancel(cancellation));
 await cancelClient.history({companyId:company,requestId:cancelId});assert.equal(cancelClient.cancellationStatus(company,cancelId).state,'unconfirmed');
 rowState='cancelled';await cancelClient.history({companyId:company,requestId:cancelId});assert.equal(cancelClient.cancellationStatus(company,cancelId).state,'cancelled');
}
session={...initial,generation:30};rowState='quote_review';cancelMode='pending';
await cancelClient.history({companyId:company,requestId:cancelId});const cancelTask=cancelClient.cancel(cancellation);
await new Promise(r=>setImmediate(r));session={...initial,generation:31};cancelClient.sync();pending();await assert.rejects(()=>cancelTask);
assert.equal(cancelCalls.at(-1).signal.aborted,true);assert.equal(cancelClient.cancellationStatus(company,cancelId),null);
console.log('PASS confirmed cancellation client, original history evidence, uncertain outcomes and identity cleanup');
