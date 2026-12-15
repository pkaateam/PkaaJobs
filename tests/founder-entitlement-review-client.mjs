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


// Lifecycle reads share the founder session lock and cannot authorize decisions.
session={...initial,generation:20};let lifecycleMode='normal',lifecycleCalls=[];
const lifecycleScope={...scope,noticeDays:7};
const lifecycleClient=createFounderEntitlementReviewClient({...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);lifecycleCalls.push({url,body,signal:options.signal});
 if(url.endsWith('/entitlement-review-inspect'))return new Response(JSON.stringify({status:'ok',review:{quote,target,readiness,previousEventId:null,evidenceFingerprint:fingerprint,...flags}}),{status:200,headers:{'content-type':'application/json'}});
 assert.ok(url.endsWith('/service-lifecycle-review'));
 if(lifecycleMode==='pending')await new Promise(resolve=>pending=resolve);
 const review={...body,planId:'featured-weekly',priceRevision:'v1',targetWindow:'expiring_within_horizon',targetStartsAt:null,targetExpiresAt:'2026-12-12T00:00:00.000Z',targetExpiryReviewNeeded:true,renewalReview:'verified_service_period_required',latestReviewEventId:eventId,latestReviewDecision:'eligible_for_further_review',currentEvidenceFingerprint:fingerprint,currentBlockers:[],servicePeriodVerified:false,renewalAuthorized:false,renewalCreated:false,notificationSent:false,startsAt:null,expiresAt:null,...flags,privateNote:'PRIVATE'};
 if(lifecycleMode==='foreign')review.targetId=id(99);
 if(lifecycleMode==='horizon')review.noticeDays=30;
 if(lifecycleMode==='activation')review.promotionActivated=true;
 if(lifecycleMode==='renewal')review.renewalAuthorized=true;
 if(lifecycleMode==='notification')review.notificationSent=true;
 if(lifecycleMode==='wrongDecision')review.latestReviewDecision='reject';
 if(lifecycleMode==='blocker')review.currentBlockers=['quotation_cancelled'];
 if(lifecycleMode==='unknownBlocker')review.currentBlockers=['unknown'];
 if(lifecycleMode==='window')review.targetExpiryReviewNeeded=false;
 if(lifecycleMode==='missingDate')review.targetExpiresAt=null;
 if(lifecycleMode==='notReviewed'){review.latestReviewEventId=null;review.latestReviewDecision=null;review.renewalReview='founder_review_required';}
 if(lifecycleMode==='cancelled'){review.currentBlockers=['quotation_cancelled'];review.renewalReview='quotation_cancelled';}
 return new Response(JSON.stringify({status:'ok',review}),{status:200,headers:{'content-type':'application/json'}});
}});
await assert.rejects(()=>createFounderEntitlementReviewClient(config).lifecycle(lifecycleScope));
for(const noticeDays of [0,31,1.5,'7'])await assert.rejects(()=>lifecycleClient.lifecycle({...scope,noticeDays}));
assert.equal(lifecycleCalls.length,0);
await lifecycleClient.inspect(scope);
const life=await lifecycleClient.lifecycle(scope);assert.deepEqual(lifecycleCalls.at(-1).body,lifecycleScope);
assert.equal(life.renewalReview,'verified_service_period_required');assert.equal(life.targetExpiryReviewNeeded,true);
assert.ok(Object.isFrozen(life)&&Object.isFrozen(life.currentBlockers));assert.ok(!JSON.stringify(life).includes('PRIVATE'));
for(const k of ['servicePeriodVerified','renewalAuthorized','renewalCreated','notificationSent','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'])assert.equal(life[k],false);
const beforeDecision=lifecycleCalls.length;await assert.rejects(()=>lifecycleClient.decide(decision));assert.equal(lifecycleCalls.length,beforeDecision);
for(const invalid of ['foreign','horizon','activation','renewal','notification','wrongDecision','blocker','unknownBlocker','window','missingDate']){
 lifecycleMode=invalid;await assert.rejects(()=>lifecycleClient.lifecycle(lifecycleScope));
}
lifecycleMode='notReviewed';assert.equal((await lifecycleClient.lifecycle(scope)).renewalReview,'founder_review_required');
lifecycleMode='cancelled';assert.equal((await lifecycleClient.lifecycle(scope)).renewalReview,'quotation_cancelled');
lifecycleMode='pending';const lifeTask=lifecycleClient.lifecycle(scope);await new Promise(resolve=>setImmediate(resolve));await assert.rejects(()=>lifecycleClient.inspect(scope));
session={...initial,generation:21,verifiedAdmin:false};lifecycleClient.sync();pending();await assert.rejects(()=>lifeTask);assert.equal(lifecycleCalls.at(-1).signal.aborted,true);
console.log('PASS founder lifecycle client scope, read-only consent invalidation, consistency and logout cleanup');
