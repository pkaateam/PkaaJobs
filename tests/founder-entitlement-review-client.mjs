import assert from 'node:assert/strict';
import {createFounderEntitlementReviewClient} from '../client/proposals/founder-entitlement-review-client.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const founder=id(1),scope={companyId:id(2),requestId:id(3),targetKind:'job',targetId:id(4)},eventId=id(5),ts='2026-12-05T00:00:00.000001Z',origin='https://fixture.example.invalid',fingerprint='a'.repeat(64);
const initial={owner:founder,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
const flags={entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false};
const quote={companyId:scope.companyId,requestId:scope.requestId,requestedBy:id(6),planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review'};
const target={id:scope.targetId,companyId:scope.companyId,kind:'job',status:'approved',isSponsored:false,expiresAt:null};
const readiness={...scope,planId:quote.planId,priceRevision:quote.priceRevision,publicationEventId:id(7),subscriptionReviewEventId:id(8),reviewStatus:'financial_and_policy_review_required',blockers:[],eligibleForFurtherReview:true,financialAcceptanceVerified:false,startsAt:null,expiresAt:null,...flags};
const decision={...scope,expectedFingerprint:fingerprint,expectedPreviousEventId:null,decision:'defer',reason:'Synthetic promotion review',confirmed:true};
let session=initial,mode='normal',current=null,calls=[],pending;
const config={origin,founderId:founder,getSession:()=>session,ensureSession:async()=>{},newId:()=>eventId,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);calls.push({url,body,signal:options.signal});
 let status=200,payload;
 if(url.endsWith('/entitlement-review-inspect')){
  if(mode==='pending')await new Promise(resolve=>pending=resolve);
  payload={status:'ok',review:{quote:{...quote,private:'PRIVATE'},target,readiness:{...readiness,promotionActivated:mode==='activation'},previousEventId:current?.eventId??null,evidenceFingerprint:current?'b'.repeat(64):fingerprint,...flags}};
 }else if(url.endsWith('/entitlement-review-decision')){
  current={...scope,planId:quote.planId,priceRevision:quote.priceRevision,eventId:body.eventId,previousEventId:body.expectedPreviousEventId,publicationEventId:id(7),subscriptionReviewEventId:id(8),decision:body.decision,reason:body.reason,evidenceFingerprint:body.expectedFingerprint,createdAt:ts};
  if(mode==='lost')throw Error('Lost response');
  status=201;payload={status:'recorded',event:{...current,recorded:true,...flags}};
 }else{
  const records=current?[{...current,reason:mode==='mismatch'?'Different review reason':current.reason}]:[];
  if(mode==='absent')records.length=0;
  if(mode==='foreign-event'&&records.length)records[0]={...records[0],eventId:id(99)};
  payload={status:'ok',page:{...scope,current:mode==='absent'?null:current,records,nextCursor:mode==='unexpected-cursor'?{event_id:eventId,created_at:ts}:null,...flags,paymentCollected:mode==='history-activation'}};
 }
 return new Response(JSON.stringify(payload),{status,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createFounderEntitlementReviewClient(config).inspect(scope));
const client=createFounderEntitlementReviewClient({...config,enabled:true});
await assert.rejects(()=>client.decide(decision));assert.equal(calls.length,0);
const snapshot=await client.inspect(scope);assert.equal(snapshot.evidenceFingerprint,fingerprint);assert.ok(!JSON.stringify(snapshot).includes('PRIVATE'));
await assert.rejects(()=>client.decide({...decision,expectedFingerprint:'b'.repeat(64)}));
await assert.rejects(()=>client.decide({...decision,confirmed:false}));assert.equal(calls.length,1);
mode='activation';await assert.rejects(()=>client.inspect(scope));await assert.rejects(()=>client.decide(decision));
mode='normal';await client.inspect(scope);mode='lost';await assert.rejects(()=>client.decide(decision));assert.equal(client.status(scope).state,'unconfirmed');
await assert.rejects(()=>client.decide(decision));
mode='mismatch';await assert.rejects(()=>client.history({...scope,eventId,limit:1}));assert.equal(client.status(scope).state,'unconfirmed');
for(const invalid of ['foreign-event','unexpected-cursor','history-activation']){
 mode=invalid;await assert.rejects(()=>client.history({...scope,eventId,limit:1}));assert.equal(client.status(scope).state,'unconfirmed');
}
mode='absent';const absent=await client.history({...scope,eventId,limit:1});assert.equal(absent.records.length,0);assert.equal(client.status(scope).state,'unconfirmed');
await assert.rejects(()=>client.decide(decision));
mode='normal';await client.history({...scope,eventId,limit:1});assert.equal(client.status(scope).state,'recorded');
await assert.rejects(()=>client.decide({...decision,expectedPreviousEventId:eventId,expectedFingerprint:'b'.repeat(64)}));
assert.equal(calls.filter(c=>c.url.endsWith('/entitlement-review-decision')).length,1);
const fresh=await client.inspect(scope);assert.equal(fresh.previousEventId,eventId);assert.equal(fresh.evidenceFingerprint,'b'.repeat(64));
mode='pending';const task=client.inspect(scope);await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};client.sync();pending();await assert.rejects(()=>task);
assert.equal(calls.at(-1).signal.aborted,true);assert.equal(client.status(scope),null);
console.log('PASS founder promotion client fresh evidence, exact recovery, inactive flags and session isolation');
