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
// Reject malformed client pagination cursors before transport; reject malformed server cursors.
session={...initial,generation:12};mode='normal';
const before=calls.length;
for(const cursor of [{revision:'v1',approved_at:ts,extra:true},{revision:'v1'},{revision:'v1',approved_at:'invalid'}]){
 await assert.rejects(()=>client.history({planId:price.planId,cursor}));assert.equal(calls.length,before);
}
const arrayCursor=Object.assign([],{revision:'v1',approved_at:ts});
await assert.rejects(()=>client.history({planId:price.planId,cursor:arrayCursor}));assert.equal(calls.length,before);
let nextCursor={revision:'v1',approved_at:ts};
const pageClient=createFounderPricingClient({...config,enabled:true,fetchImpl:async()=>new Response(JSON.stringify({status:'ok',page:{records:[{...price,approvedAt:ts}],nextCursor,paymentActionsEnabled:false,publicationActionsEnabled:false}}),{status:200,headers:{'content-type':'application/json'}})});
assert.deepEqual((await pageClient.history({planId:price.planId,limit:1})).nextCursor,nextCursor);
nextCursor={...nextCursor,extra:true};
await assert.rejects(()=>pageClient.history({planId:price.planId,limit:1}));
console.log('PASS strict founder price history pagination cursors');
console.log('PASS founder pricing client explicit confirmation, exact revision recovery, private projection and session isolation');


// Publication decisions require a current verified head and explicit consent.
session={...initial,generation:20};let pubMode='normal',pubCalls=[],pubHead=null,pubEvent=null;
const pubId=id(70);
const publisher=createFounderPricingClient({...config,enabled:true,newId:()=>pubId,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);pubCalls.push({url,body,signal:options.signal});
 if(url.endsWith('/price-publication-decision')){
  pubEvent={planId:body.planId,revision:body.revision,amount:body.expectedAmount,currency:body.expectedCurrency,eventId:body.eventId,previousEventId:body.expectedPreviousEventId,decision:body.decision,createdAt:ts};
  pubHead={...pubEvent,selectedForQuotation:true};
  throw Error('Response lost');
 }
 if(pubMode==='pending')await new Promise(resolve=>pending=resolve);
 const records=pubEvent&&pubMode!=='missing'?[{...pubEvent,amount:pubMode==='mismatch'?'13.50':pubEvent.amount}]:[];
 const current=pubMode==='mismatch'?{...pubHead,amount:'13.50'}:pubHead;
 return new Response(JSON.stringify({status:'ok',page:{current,records,nextCursor:null,paymentActionsEnabled:false,publicLaunchEnabled:false}}),{status:200,headers:{'content-type':'application/json'}});
}});
const decision={planId:price.planId,revision:price.revision,expectedAmount:price.amount,expectedCurrency:price.currency,expectedPreviousEventId:null,decision:'publish',confirmed:true};
await assert.rejects(()=>publisher.publicationDecision(decision));assert.equal(pubCalls.length,0);
await publisher.publicationHistory({planId:price.planId});
await assert.rejects(()=>publisher.publicationDecision({...decision,confirmed:false}));assert.equal(pubCalls.length,1);
await assert.rejects(()=>publisher.publicationDecision(decision));assert.equal(publisher.publicationStatus(price.planId).state,'unconfirmed');
await assert.rejects(()=>publisher.publicationDecision(decision));assert.equal(pubCalls.length,2);
pubMode='mismatch';await publisher.publicationHistory({planId:price.planId,eventId:pubId,limit:1});assert.equal(publisher.publicationStatus(price.planId).state,'unconfirmed');
pubMode='normal';const publication=await publisher.publicationHistory({planId:price.planId,eventId:pubId,limit:1});assert.equal(publication.current.eventId,pubId);assert.equal(publisher.publicationStatus(price.planId).state,'recorded');assert.equal(publication.publicLaunchEnabled,false);
assert.equal(pubCalls.filter(c=>c.url.endsWith('/price-publication-decision')).length,1);
pubMode='pending';const publicationTask=publisher.publicationHistory({planId:price.planId});await new Promise(r=>setImmediate(r));session={...initial,generation:21};publisher.sync();pending();await assert.rejects(()=>publicationTask);
assert.equal(pubCalls.at(-1).signal.aborted,true);assert.equal(publisher.publicationStatus(price.planId),null);
console.log('PASS founder publication client consent, exact event recovery and account isolation');

// The mounted dashboard uses this combined client, not the standalone publication transport.
let refreshFails=false,refreshCalls=0;
const mountedClient=createFounderPricingClient({...config,enabled:true,newId:()=>id(80),fetchImpl:async(url)=>{
 refreshCalls++;
 if(refreshFails||url.endsWith('/price-publication-decision'))throw Error('Synthetic unavailable response');
 return new Response(JSON.stringify({status:'ok',page:{current:null,records:[],nextCursor:null,paymentActionsEnabled:false,publicLaunchEnabled:false}}),{status:200,headers:{'content-type':'application/json'}});
}});
await mountedClient.publicationHistory({planId:price.planId});
await assert.rejects(()=>mountedClient.publicationHistory({planId:price.planId,cursor:{event_id:pubId,created_at:ts,extra:true}}));
assert.equal(refreshCalls,1);
refreshFails=true;await assert.rejects(()=>mountedClient.publicationHistory({planId:price.planId}));
refreshFails=false;await assert.rejects(()=>mountedClient.publicationDecision(decision));assert.equal(refreshCalls,2);
await mountedClient.publicationHistory({planId:price.planId});
await assert.rejects(()=>mountedClient.publicationDecision(decision));assert.equal(refreshCalls,4);
assert.equal(mountedClient.publicationStatus(price.planId).state,'unconfirmed');
console.log('PASS mounted publication client rejects malformed cursors and invalidates failed refresh head');

