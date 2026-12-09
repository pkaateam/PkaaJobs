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


// Catalog is a bounded read with strict plan, price and account validation.
session={...initial,generation:40};mode='normal';let catalogMode='ok',catalogCalls=[];
const catalogPlans=[
 {id:'free-employer',kind:'free',status:'baseline',price:{amount:'0.00',currency:'USD',revision:null}},
 {id:'featured-single',kind:'paid',status:'unavailable',price:null},
 {id:'featured-weekly',kind:'paid',status:'quote_review',price:{amount:'12.50',currency:'USD',revision:'v1'}},
 {id:'sponsorship-monthly',kind:'paid',status:'unavailable',price:null}
].map(p=>({...p,checkoutEnabled:false,automaticActivation:false,privateNote:'discard'}));
const catalogConfig={...config,fetchImpl:async(url,options)=>{
 catalogCalls.push({url,options});
 if(catalogMode==='pending')await new Promise(resolve=>pending=resolve);
 const body={status:'ok',companyId:company,plans:structuredClone(catalogPlans),paymentActionsEnabled:false};
 if(catalogMode==='foreign')body.companyId=id(9);
 if(catalogMode==='duplicate')body.plans[3]=body.plans[2];
 if(catalogMode==='unpublished')body.plans[1].price={amount:'1.00',currency:'USD',revision:'hidden'};
 if(catalogMode==='unsafe')body.plans[2].checkoutEnabled=true;
 if(catalogMode==='zero')body.plans[2].price.amount='0.00';
 if(catalogMode==='missing')body.plans.pop();
 if(catalogMode==='payment')body.paymentActionsEnabled=true;
 return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createEmployerServiceClient(catalogConfig).catalog({companyId:company}));
const reader=createEmployerServiceClient({...catalogConfig,enabled:true});
await assert.rejects(()=>reader.catalog({companyId:id(9)}));assert.equal(catalogCalls.length,0);
const catalog=await reader.catalog({companyId:company});
assert.equal(catalogCalls[0].url,origin+'/business/employer/service-catalog');
assert.deepEqual(JSON.parse(catalogCalls[0].options.body),{companyId:company});
assert.deepEqual(catalog.plans[2].price,{amount:'12.50',currency:'USD',revision:'v1'});
assert.ok(!Object.hasOwn(catalog.plans[2],'privateNote'));
assert.ok(Object.isFrozen(catalog.plans)&&Object.isFrozen(catalog.plans[2].price));
for(const failure of ['foreign','duplicate','unpublished','unsafe','zero','missing','payment']){
 catalogMode=failure;await assert.rejects(()=>reader.catalog({companyId:company}));
}
catalogMode='pending';const catalogTask=reader.catalog({companyId:company});await new Promise(r=>setImmediate(r));
await assert.rejects(()=>reader.submit(free));
session={...initial,generation:41};reader.sync();pending();await assert.rejects(()=>catalogTask);
assert.equal(catalogCalls.at(-1).options.signal.aborted,true);
console.log('PASS protected employer catalog client, response integrity, unpublished price protection and session isolation');

session={...initial,generation:50};const ts='2026-12-03T11:00:00.000001Z';let historyFailure=false,cursorMode='none',boundaryCalls=0;
const boundaryClient=createEmployerServiceClient({...config,enabled:true,fetchImpl:async(url)=>{
 boundaryCalls++;
 if(historyFailure)throw Error('Synthetic history unavailable');
 if(!url.endsWith('/service-history'))throw Error('Unexpected mutation');
 const row={requestId:cancelId,companyId:company,planId:'free-employer',priceRevision:null,amount:null,currency:null,status:'quote_review',createdAt:ts};
 const nextCursor=cursorMode==='none'?null:{id:cancelId,created_at:ts,...(cursorMode==='extra'?{extra:true}:{})};
 return new Response(JSON.stringify({status:'ok',records:[row],nextCursor,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
}});
await assert.rejects(()=>boundaryClient.history({companyId:company,cursor:{id:cancelId,created_at:ts,extra:true}}));assert.equal(boundaryCalls,0);
cursorMode='extra';await assert.rejects(()=>boundaryClient.history({companyId:company,limit:1}));
cursorMode='valid';assert.deepEqual((await boundaryClient.history({companyId:company,limit:1})).nextCursor,{id:cancelId,created_at:ts});
cursorMode='none';await boundaryClient.history({companyId:company,requestId:cancelId});
historyFailure=true;await assert.rejects(()=>boundaryClient.history({companyId:company,requestId:cancelId}));
const beforeStale=boundaryCalls;
await assert.rejects(()=>boundaryClient.cancel(cancellation));assert.equal(boundaryCalls,beforeStale);
console.log('PASS employer history strict pagination and failed exact refresh prevents stale cancellation');


session={...initial,generation:60};mode='normal';let reviewMode='normal',reviewCalls=[];
const reviewRequest={companyId:company,requestId:id(88)};
const reviewClient=createEmployerServiceClient({...config,enabled:true,fetchImpl:async(url,options)=>{
 reviewCalls.push({url,options});
 if(reviewMode==='pending')await new Promise(resolve=>pending=resolve);
 const review={...reviewRequest,planId:'featured-weekly',quotedPrice:{revision:'v1',amount:'12.50',currency:'USD'},readiness:reviewMode==='cancelled'?'cancelled':'manual_review_required',eligibleForManualReview:reviewMode!=='cancelled',subscriptionCreated:false,entitlementGranted:false,paymentCollected:false,autoRenewalEnabled:false,activationEnabled:false,startsAt:null,expiresAt:null,privateNote:'discard'};
 if(reviewMode==='foreign')review.companyId=id(99);
 if(reviewMode==='unsafe')review.activationEnabled=true;
 if(reviewMode==='zero')review.quotedPrice.amount='0.00';
 if(reviewMode==='mismatch')review.requestId=id(99);
 return new Response(JSON.stringify({status:'ok',review}),{status:200,headers:{'content-type':'application/json'}});
}});
await assert.rejects(()=>reviewClient.subscriptionReadiness({...reviewRequest,companyId:id(99)}));assert.equal(reviewCalls.length,0);
const readiness=await reviewClient.subscriptionReadiness(reviewRequest);
assert.equal(reviewCalls[0].url,origin+'/business/employer/subscription-readiness');assert.deepEqual(JSON.parse(reviewCalls[0].options.body),reviewRequest);
assert.equal(readiness.readiness,'manual_review_required');assert.ok(!Object.hasOwn(readiness,'privateNote'));assert.ok(Object.isFrozen(readiness.quotedPrice));
for(const key of ['activationEnabled','paymentCollected','autoRenewalEnabled','subscriptionCreated','entitlementGranted'])assert.equal(readiness[key],false);
reviewMode='cancelled';assert.equal((await reviewClient.subscriptionReadiness(reviewRequest)).eligibleForManualReview,false);
for(const failure of ['foreign','unsafe','zero','mismatch']){reviewMode=failure;await assert.rejects(()=>reviewClient.subscriptionReadiness(reviewRequest));}
reviewMode='pending';const reviewTask=reviewClient.subscriptionReadiness(reviewRequest);await new Promise(r=>setImmediate(r));await assert.rejects(()=>reviewClient.catalog({companyId:company}));session={...initial,generation:61};reviewClient.sync();pending();await assert.rejects(()=>reviewTask);assert.equal(reviewCalls.at(-1).options.signal.aborted,true);
console.log('PASS subscription readiness client: owner isolation, strict response, no activation and session cancellation');


// Historical entitlement status is scoped, read-only and never proof of eligibility.
session={...initial,generation:100};let entitlementMode='normal',entitlementCalls=[];
const entitlementScope={companyId:company,requestId:id(91),targetKind:'job',targetId:id(92)};
const entitlementConfig={...config,enabled:true,fetchImpl:async(url,options)=>{
 entitlementCalls.push({url,options});
 if(entitlementMode==='pending')await new Promise(resolve=>pending=resolve);
 const review={...entitlementScope,planId:'featured-weekly',quotedPrice:{revision:'v1',amount:'12.50',currency:'USD'},quoteStatus:'quote_review',reviewStatus:'further_review_required',lastReviewedAt:'2026-12-05T01:00:00.000001Z',historicalReviewOnly:true,currentEligibilityVerified:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,startsAt:null,expiresAt:null,reason:'PRIVATE',actorId:id(99)};
 if(entitlementMode==='foreign')review.companyId=id(99);
 if(entitlementMode==='foreignTarget')review.targetId=id(99);
 if(entitlementMode==='foreignQuote')review.requestId=id(99);
 if(entitlementMode==='plan')review.planId='sponsorship-monthly';
 if(entitlementMode==='activated')review.entitlementGranted=true;
 if(entitlementMode==='eligible')review.currentEligibilityVerified=true;
 if(entitlementMode==='zero')review.quotedPrice.amount='0.00';
 if(entitlementMode==='badTimestamp')review.lastReviewedAt='2026-02-30T01:00:00.000001Z';
 if(entitlementMode==='inconsistent')review.quoteStatus='cancelled';
 if(entitlementMode==='cancelled'){review.quoteStatus='cancelled';review.reviewStatus='quotation_cancelled';}
 if(entitlementMode==='empty'){review.reviewStatus='not_reviewed';review.lastReviewedAt=null;}
 return new Response(JSON.stringify({status:'ok',review}),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createEmployerServiceClient({...entitlementConfig,enabled:false}).entitlementReviewStatus(entitlementScope));
const entitlementClient=createEmployerServiceClient(entitlementConfig);
await assert.rejects(()=>entitlementClient.entitlementReviewStatus({...entitlementScope,companyId:id(99)}));assert.equal(entitlementCalls.length,0);
const entitlement=await entitlementClient.entitlementReviewStatus(entitlementScope);
assert.equal(entitlementCalls[0].url,origin+'/business/employer/entitlement-review-status');
assert.deepEqual(JSON.parse(entitlementCalls[0].options.body),entitlementScope);
assert.equal(entitlement.reviewStatus,'further_review_required');assert.equal(entitlement.currentEligibilityVerified,false);
assert.ok(!JSON.stringify(entitlement).includes('PRIVATE'));assert.ok(!Object.hasOwn(entitlement,'actorId'));assert.ok(Object.isFrozen(entitlement.quotedPrice));
for(const mode of ['foreign','foreignTarget','foreignQuote','plan','activated','eligible','zero','badTimestamp','inconsistent']){entitlementMode=mode;await assert.rejects(()=>entitlementClient.entitlementReviewStatus(entitlementScope));}
entitlementMode='cancelled';assert.equal((await entitlementClient.entitlementReviewStatus(entitlementScope)).reviewStatus,'quotation_cancelled');
entitlementMode='empty';assert.equal((await entitlementClient.entitlementReviewStatus(entitlementScope)).lastReviewedAt,null);
entitlementMode='pending';const entitlementTask=entitlementClient.entitlementReviewStatus(entitlementScope);await new Promise(r=>setImmediate(r));
await assert.rejects(()=>entitlementClient.catalog({companyId:company}));
session={...initial,generation:101};entitlementClient.sync();pending();await assert.rejects(()=>entitlementTask);assert.equal(entitlementCalls.at(-1).options.signal.aborted,true);
console.log('PASS employer entitlement status client: ownership, historical state, privacy, no activation and logout cleanup');

session={...initial,generation:70};mode='normal';let promotionMode='normal',promotionCalls=[];
const promotionScope={companyId:company,requestId:id(89),targetKind:'job',targetId:id(91)};
const promotionConfig={...config,fetchImpl:async(url,options)=>{
 const scope=JSON.parse(options.body);promotionCalls.push({url,options});
 if(promotionMode==='pending')await new Promise(resolve=>pending=resolve);
 const review={...scope,planId:scope.targetKind==='job'?'featured-weekly':'sponsorship-monthly',quotedPrice:{revision:'v1',amount:'12.50',currency:'USD',internal:'discard'},quoteStatus:'quote_review',reviewStatus:'further_review_required',lastReviewedAt:'2026-12-05T01:00:00.000001Z',historicalReviewOnly:true,currentEligibilityVerified:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,startsAt:null,expiresAt:null,reason:'PRIVATE',evidenceFingerprint:'PRIVATE'};
 if(promotionMode==='cancelled'){review.quoteStatus='cancelled';review.reviewStatus='quotation_cancelled';}
 if(promotionMode==='empty'){review.reviewStatus='not_reviewed';review.lastReviewedAt=null;}
 if(promotionMode==='foreign')review.companyId=id(99);
 if(promotionMode==='wrongRequest')review.requestId=id(99);
 if(promotionMode==='wrongTarget')review.targetId=id(99);
 if(promotionMode==='wrongKind')review.targetKind='advertisement';
 if(promotionMode==='wrongPlan')review.planId='sponsorship-monthly';
 if(promotionMode==='zero')review.quotedPrice.amount='0.00';
 if(promotionMode==='currency')review.quotedPrice.currency='EUR';
 if(promotionMode==='activation')review.promotionActivated=true;
 if(promotionMode==='payment')review.paymentCollected=true;
 if(promotionMode==='eligibility')review.currentEligibilityVerified=true;
 if(promotionMode==='notHistorical')review.historicalReviewOnly=false;
 if(promotionMode==='missingTime')review.lastReviewedAt=null;
 if(promotionMode==='invalidTime')review.lastReviewedAt='2026-02-30T01:00:00.000001Z';
 if(promotionMode==='cancelMismatch')review.quoteStatus='cancelled';
 if(promotionMode==='expiry')review.expiresAt='2026-12-31T00:00:00Z';
 return new Response(JSON.stringify({status:'ok',review}),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createEmployerServiceClient(promotionConfig).entitlementReviewStatus(promotionScope));
const promotionClient=createEmployerServiceClient({...promotionConfig,enabled:true});
await assert.rejects(()=>promotionClient.entitlementReviewStatus({...promotionScope,companyId:id(99)}));
await assert.rejects(()=>promotionClient.entitlementReviewStatus({...promotionScope,targetKind:'unknown'}));assert.equal(promotionCalls.length,0);
const promotion=await promotionClient.entitlementReviewStatus(promotionScope);
assert.equal(promotionCalls[0].url,origin+'/business/employer/entitlement-review-status');assert.deepEqual(JSON.parse(promotionCalls[0].options.body),promotionScope);
assert.equal(promotion.reviewStatus,'further_review_required');assert.equal(promotion.historicalReviewOnly,true);assert.equal(promotion.currentEligibilityVerified,false);assert.ok(!JSON.stringify(promotion).includes('PRIVATE'));assert.ok(!Object.hasOwn(promotion.quotedPrice,'internal'));assert.ok(Object.isFrozen(promotion)&&Object.isFrozen(promotion.quotedPrice));
const ad=await promotionClient.entitlementReviewStatus({...promotionScope,targetKind:'advertisement'});assert.equal(ad.planId,'sponsorship-monthly');
for(const [m,status] of [['cancelled','quotation_cancelled'],['empty','not_reviewed']]){promotionMode=m;assert.equal((await promotionClient.entitlementReviewStatus(promotionScope)).reviewStatus,status);}
for(const failure of ['foreign','wrongRequest','wrongTarget','wrongKind','wrongPlan','zero','currency','activation','payment','eligibility','notHistorical','missingTime','invalidTime','cancelMismatch','expiry']){promotionMode=failure;await assert.rejects(()=>promotionClient.entitlementReviewStatus(promotionScope));}
promotionMode='pending';const promotionTask=promotionClient.entitlementReviewStatus(promotionScope);await new Promise(r=>setImmediate(r));
await assert.rejects(()=>promotionClient.catalog({companyId:company}));session={...initial,generation:71,verifiedEmployer:false};promotionClient.sync();pending();await assert.rejects(()=>promotionTask);assert.equal(promotionCalls.at(-1).options.signal.aborted,true);
console.log('PASS employer promotion historical status client ownership, response projection, nonactivation and session isolation');


// Employer lifecycle is a bounded read-only operation with exact scope.
session={...initial,generation:110};let lifecycleMode='normal',lifecycleCalls=[];
const lifecycleScope={companyId:company,requestId:id(110),targetKind:'job',targetId:id(111),noticeDays:7};
const lifecycleConfig={...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);lifecycleCalls.push({url,options});
 if(lifecycleMode==='pending')await new Promise(resolve=>pending=resolve);
 const review={...body,planId:body.targetKind==='job'?'featured-weekly':'sponsorship-monthly',quotedPrice:{revision:'v1',amount:'12.50',currency:'USD'},quoteStatus:'quote_review',targetWindow:'expiring_within_horizon',targetStartsAt:null,targetExpiresAt:'2026-12-12T02:00:00.000Z',targetExpiryReviewNeeded:true,renewalReview:'verified_service_period_required',lastReviewedAt:'2026-12-05T01:00:00.000001Z',historicalReviewOnly:true,currentEligibilityVerified:false,servicePeriodVerified:false,renewalAuthorized:false,renewalCreated:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,notificationSent:false,startsAt:null,expiresAt:null,reason:'PRIVATE',evidenceFingerprint:'PRIVATE'};
 if(lifecycleMode==='foreign')review.companyId=id(99);
 if(lifecycleMode==='wrongTarget')review.targetId=id(99);
 if(lifecycleMode==='horizon')review.noticeDays=30;
 if(lifecycleMode==='wrongPlan')review.planId='sponsorship-monthly';
 if(lifecycleMode==='zero')review.quotedPrice.amount='0.00';
 if(lifecycleMode==='activation')review.entitlementGranted=true;
 if(lifecycleMode==='renewal')review.renewalAuthorized=true;
 if(lifecycleMode==='notification')review.notificationSent=true;
 if(lifecycleMode==='wrongWindow')review.targetExpiryReviewNeeded=false;
 if(lifecycleMode==='invalidDate')review.targetExpiresAt='2026-02-30T02:00:00.000Z';
 if(lifecycleMode==='noHistory')review.lastReviewedAt=null;
 if(lifecycleMode==='wrongRenewal')review.renewalReview='target_ended';
 if(lifecycleMode==='cancelled'){review.quoteStatus='cancelled';review.renewalReview='quotation_cancelled';}
 if(lifecycleMode==='ended'){review.targetWindow='ended';review.renewalReview='target_ended';}
 if(lifecycleMode==='empty'){review.lastReviewedAt=null;review.renewalReview='founder_review_required';}
 return new Response(JSON.stringify({status:'ok',review}),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createEmployerServiceClient({...lifecycleConfig,enabled:false}).lifecycleReview(lifecycleScope));
const lifecycleClient=createEmployerServiceClient(lifecycleConfig);
await assert.rejects(()=>lifecycleClient.lifecycleReview({...lifecycleScope,companyId:id(99)}));
for(const noticeDays of [0,31,1.5,'7'])await assert.rejects(()=>lifecycleClient.lifecycleReview({...lifecycleScope,noticeDays}));
assert.equal(lifecycleCalls.length,0);
const lifecycleResult=await lifecycleClient.lifecycleReview(lifecycleScope);
assert.equal(lifecycleCalls[0].url,origin+'/business/employer/service-lifecycle-review');
assert.deepEqual(JSON.parse(lifecycleCalls[0].options.body),lifecycleScope);
assert.equal(lifecycleResult.renewalReview,'verified_service_period_required');assert.equal(lifecycleResult.targetExpiryReviewNeeded,true);
assert.ok(Object.isFrozen(lifecycleResult)&&Object.isFrozen(lifecycleResult.quotedPrice));assert.ok(!JSON.stringify(lifecycleResult).includes('PRIVATE'));
for(const k of ['currentEligibilityVerified','servicePeriodVerified','renewalAuthorized','renewalCreated','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled','notificationSent'])assert.equal(lifecycleResult[k],false);
for(const m of ['foreign','wrongTarget','horizon','wrongPlan','zero','activation','renewal','notification','wrongWindow','invalidDate','noHistory','wrongRenewal']){
 lifecycleMode=m;await assert.rejects(()=>lifecycleClient.lifecycleReview(lifecycleScope));
}
for(const [m,status] of [['cancelled','quotation_cancelled'],['ended','target_ended'],['empty','founder_review_required']]){
 lifecycleMode=m;assert.equal((await lifecycleClient.lifecycleReview(lifecycleScope)).renewalReview,status);
}
lifecycleMode='pending';const lifecycleTask=lifecycleClient.lifecycleReview(lifecycleScope);await new Promise(r=>setImmediate(r));
await assert.rejects(()=>lifecycleClient.catalog({companyId:company}));
session={...initial,generation:111,verifiedEmployer:false};lifecycleClient.sync();pending();await assert.rejects(()=>lifecycleTask);assert.equal(lifecycleCalls.at(-1).options.signal.aborted,true);
console.log('PASS employer lifecycle browser client exact scope, expiry consistency, privacy, nonactivation and session isolation');
