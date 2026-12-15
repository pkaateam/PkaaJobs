import assert from 'node:assert/strict';
import {createFounderPublicationClient} from '../client/proposals/founder-publication-client.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),origin='https://fixture.example.invalid',token='synthetic.fixture.token',ts='2026-12-03T11:00:00.000001Z',planId='featured-weekly';
const initial={owner:founder,generation:1,verifiedAdmin:true,accessToken:token};
const input={planId,revision:'v1',expectedAmount:'12.50',expectedCurrency:'USD',expectedPreviousEventId:null,decision:'publish',confirmed:true};
let session=initial,head=null,events=[],mode='normal',counter=10,calls=[],pending;
const config={origin,founderId:founder,getSession:()=>session,ensureSession:async()=>{},newId:()=>id(++counter),fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);calls.push({url,body,signal:options.signal});
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 if(url.endsWith('/price-publication-decision')){
  const event={eventId:body.eventId,planId:body.planId,revision:body.revision,previousEventId:body.expectedPreviousEventId,decision:body.decision,amount:body.expectedAmount,currency:body.expectedCurrency,createdAt:ts};
  head={...event,selectedForQuotation:body.decision==='publish'};events.unshift(event);
  if(mode==='lost')throw Error('Lost response');
  return new Response(JSON.stringify({status:'recorded',event:{...event,selectedForQuotation:head.selectedForQuotation,recorded:true,paymentActionsEnabled:false,entitlementGranted:false,publicLaunchEnabled:mode==='unsafe'}}),{status:201,headers:{'content-type':'application/json'}});
 }
 const rows=body.eventId?events.filter(e=>e.eventId===body.eventId):events.slice(0,body.limit);
 return new Response(JSON.stringify({status:'ok',page:{current:head,records:mode==='missing'?[]:rows.map(e=>({...e,amount:mode==='mismatch'&&e.eventId!==head?.eventId?'13.50':e.amount,actorId:'PRIVATE'})),nextCursor:null,paymentActionsEnabled:false,publicLaunchEnabled:false}}),{status:200,headers:{'content-type':'application/json'}});
}};
const disabled=createFounderPublicationClient(config);await assert.rejects(()=>disabled.history({planId}));assert.equal(calls.length,0);
const client=createFounderPublicationClient({...config,enabled:true});
session={...initial,owner:id(9)};await assert.rejects(()=>client.history({planId}));assert.equal(calls.length,0);session=initial;
await assert.rejects(()=>client.decide(input));assert.equal(calls.length,0);
await client.history({planId});await assert.rejects(()=>client.decide({...input,confirmed:false}));
let result=await client.decide(input);assert.equal(result.selectedForQuotation,true);assert.equal(result.publicLaunchEnabled,false);assert.equal(result.paymentActionsEnabled,false);
await assert.rejects(()=>client.decide({...input,expectedPreviousEventId:result.eventId,decision:'withdraw'}));
let page=await client.history({planId});assert.equal(page.current.eventId,result.eventId);assert.ok(!JSON.stringify(page).includes('PRIVATE'));
await assert.rejects(()=>client.decide({...input,expectedPreviousEventId:null,decision:'withdraw'}));
const withdrawal={...input,expectedPreviousEventId:page.current.eventId,decision:'withdraw'};
mode='lost';await assert.rejects(()=>client.decide(withdrawal));const uncertain=client.pending(planId);assert.equal(uncertain.decision,'withdraw');
await assert.rejects(()=>client.decide(withdrawal));
mode='normal';await client.history({planId});assert.equal(client.pending(planId).eventId,uncertain.eventId);
await client.history({planId,eventId:uncertain.eventId});assert.equal(client.pending(planId),null);
mode='unsafe';await assert.rejects(()=>client.decide({...input,expectedPreviousEventId:uncertain.eventId}));assert.ok(client.pending(planId));
mode='normal';await client.history({planId,eventId:client.pending(planId).eventId});assert.equal(client.pending(planId),null);
mode='pending';const task=client.history({planId});await new Promise(r=>setImmediate(r));session={...initial,generation:2};client.sync();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).signal.aborted,true);assert.equal(client.pending(planId),null);await assert.rejects(()=>client.decide(input));
// Failed refresh invalidates the previously verified decision head.
mode='normal';await client.history({planId});
const oldHead=head.eventId;
const before=calls.length;
await assert.rejects(()=>client.history({planId,cursor:{event_id:oldHead,created_at:ts,extra:true}}));
assert.equal(calls.length,before);
mode='missing';await assert.rejects(()=>client.history({planId,eventId:oldHead}));
mode='normal';const afterFailure=calls.length;
await assert.rejects(()=>client.decide({...input,decision:'withdraw',expectedPreviousEventId:oldHead}));
assert.equal(calls.length,afterFailure);
await client.history({planId});assert.equal((await client.decide({...input,decision:'withdraw',expectedPreviousEventId:oldHead})).selectedForQuotation,false);
console.log('PASS publication refresh failure invalidates old head and malformed cursor rejected locally');
console.log('PASS founder publication client consent, fresh head, exact recovery, withdrawal, payment isolation and session cleanup');
