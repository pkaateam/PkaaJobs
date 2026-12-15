import assert from 'node:assert/strict';
import {createEmployerEntitlementReview} from '../server/proposals/employer-entitlement-review.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const owner=id(1),companyId=id(2),requestId=id(3),targetId=id(4),session=id(5),eventId=id(6),now=()=>Date.parse('2026-12-05T02:00:00Z');
const scope={companyId,requestId,targetId,targetKind:'job'},token='synthetic.fixture.token';
let mode='normal',connections=0,checks=0,calls=[],releases=[];
const config={now,verifyCredential:async()=>({sub:owner,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push(sql);
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:owner}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:[{id:session}]};
 if(sql.startsWith('select user_id from public.user_roles'))return {rows:[{user_id:owner}]};
 if(sql.startsWith('select id from public.companies'))return {rows:mode==='foreignCompany'?[]:[{id:companyId}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:owner,active:!(mode==='revoked'&&checks===2),employer:true,session:true,company:true}]};}
 if(sql.includes('from private.business_service_requests r'))return {rows:[{id:requestId,company_id:companyId,requested_by:mode==='foreignQuote'?id(99):owner,plan_id:'featured-weekly',price_revision:'v1',status:mode==='cancelled'?'cancelled':'quote_review',amount:'12.50',currency:'USD'}]};
 if(sql.includes('from public.jobs'))return {rows:[{id:targetId,company_id:mode==='foreignTarget'?id(99):companyId,status:mode==='closed'?'closed':'approved',expires_at:mode==='badExpiry'?'2026-02-30T02:00:00.000Z':mode==='noExpiry'?null:mode==='expired'?'2026-12-05T02:00:00.000Z':'2026-12-12T02:00:00.000Z'}]};
 if(sql.includes('from private.business_entitlement_review_events e')){
  const row={event_id:eventId,request_id:mode==='foreignEventRequest'?id(99):requestId,company_id:mode==='foreignEventCompany'?id(99):companyId,plan_id:'featured-weekly',price_revision:mode==='wrongRevision'?'v2':'v1',target_kind:'job',target_id:mode==='foreignEventTarget'?id(99):targetId,decision:mode==='defer'?'defer':mode==='reject'?'reject':mode==='invalidDecision'?'activated':'eligible_for_further_review',created_at:mode==='invalidTimestamp'?'2026-02-30T01:00:00.000001Z':'2026-12-05T01:00:00.000001Z',reason:'PRIVATE',actor_id:id(99),evidence_fingerprint:'PRIVATE'};
  return {rows:mode==='empty'?[]:mode==='multipleHeads'?[row,{...row,event_id:id(7)}]:[row]};
 }
 throw Error('Unexpected query: '+sql);
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createEmployerEntitlementReview(config)(token,owner,scope));assert.equal(connections,0);
const read=createEmployerEntitlementReview({...config,enabled:true});
await assert.rejects(()=>read(token,id(99),scope));assert.equal(connections,0);
for(const [m,status] of [['normal','further_review_required'],['empty','not_reviewed'],['cancelled','quotation_cancelled'],['defer','review_deferred'],['reject','review_rejected']]){
 mode=m;checks=0;calls=[];const result=await read(token,owner,scope);assert.equal(result.reviewStatus,status);assert.equal(result.historicalReviewOnly,true);assert.equal(result.currentEligibilityVerified,false);
 for(const k of ['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'])assert.equal(result[k],false);
 assert.equal(result.startsAt,null);assert.equal(result.expiresAt,null);assert.ok(!JSON.stringify(result).includes('PRIVATE'));assert.ok(!Object.hasOwn(result,'actorId'));assert.ok(!calls.some(s=>/^(insert|update|delete) /i.test(s)));assert.equal(releases.at(-1),false);
}
for(const m of ['foreignCompany','foreignQuote','foreignTarget','wrongRevision','revoked','foreignEventRequest','foreignEventCompany','foreignEventTarget','invalidDecision','invalidTimestamp','multipleHeads']){
 mode=m;checks=0;calls=[];await assert.rejects(()=>read(token,owner,scope));assert.equal(calls.at(-1),'rollback');assert.equal(releases.at(-1),true);
}
console.log('PASS employer entitlement historical status, ownership, privacy, revocation and no activation');

const {createEmployerEntitlementHandler}=await import('../server/proposals/employer-entitlement-http.mjs');
const origin='https://fixture.example.invalid',path='/business/employer/entitlement-review-status';
let admission={actorId:owner,allowed:true};
const httpConfig={...config,origin,authorizeRequest:async()=>admission};
const handler=createEmployerEntitlementHandler({...httpConfig,enabled:true});
const req=(body=scope,options={})=>new Request(origin+(options.path??path),{method:options.method??'POST',headers:{origin:options.origin??origin,authorization:options.authorization??'Bearer '+token,'content-type':'application/json'},...(options.method==='GET'?{}:{body:JSON.stringify(body)})});
const beforeHttp=connections;
assert.equal((await createEmployerEntitlementHandler(httpConfig)(req())).status,503);
assert.equal((await handler(req(scope,{method:'GET'}))).status,405);
assert.equal((await handler(req(scope,{origin:'https://foreign.invalid'}))).status,403);
assert.equal((await handler(req(scope,{authorization:'invalid'}))).status,401);
assert.equal((await handler(req(scope,{path:path+'?x=1'}))).status,400);
assert.equal((await handler(req({...scope,actorId:owner}))).status,400);
assert.equal((await handler(req({...scope,targetId:'invalid'}))).status,400);
admission={actorId:owner,allowed:false};assert.equal((await handler(req())).status,429);
assert.equal(connections,beforeHttp);
admission={actorId:owner,allowed:true};
for(const [m,status] of [['normal','further_review_required'],['empty','not_reviewed'],['cancelled','quotation_cancelled'],['defer','review_deferred'],['reject','review_rejected']]){
 mode=m;checks=0;const response=await handler(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store, private');
 const data=await response.json(),r=data.review;assert.equal(r.reviewStatus,status);assert.equal(r.historicalReviewOnly,true);assert.equal(r.currentEligibilityVerified,false);assert.equal(r.promotionActivated,false);assert.equal(r.paymentCollected,false);
 for(const k of ['actorId','actor_id','reason','evidenceFingerprint','evidence_fingerprint','eventId'])assert.ok(!Object.hasOwn(r,k));
 assert.ok(!JSON.stringify(data).includes('PRIVATE'));
}
for(const m of ['foreignCompany','foreignQuote','foreignTarget','revoked','wrongRevision']){mode=m;checks=0;const response=await handler(req());assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});}
console.log('PASS employer entitlement HTTP owner scope, private response, historical status, and closed activation');


// Review-only employer lifecycle projection must retain owner verification and
// never expose private founder records or infer the current paid service period.
const {createEmployerLifecycleReview}=await import('../server/proposals/employer-entitlement-review.mjs');
const lifeInput={...scope,noticeDays:7};
await assert.rejects(()=>createEmployerLifecycleReview(config)(token,owner,lifeInput));
const lifecycle=createEmployerLifecycleReview({...config,enabled:true});
for(const [m,window,renewal,needed] of [
 ['normal','expiring_within_horizon','verified_service_period_required',true],
 ['empty','expiring_within_horizon','founder_review_required',true],
 ['defer','expiring_within_horizon','historical_review_deferred',true],
 ['reject','expiring_within_horizon','historical_review_rejected',true],
 ['cancelled','expiring_within_horizon','quotation_cancelled',true],
 ['expired','ended','target_ended',true],['closed','ended','target_ended',true],
 ['noExpiry','no_expiry_recorded','verified_service_period_required',false]
]){
 mode=m;checks=0;calls=[];const r=await lifecycle(token,owner,lifeInput);
 assert.equal(r.targetWindow,window);assert.equal(r.renewalReview,renewal);assert.equal(r.targetExpiryReviewNeeded,needed);
 assert.equal(r.historicalReviewOnly,true);assert.equal(r.startsAt,null);assert.equal(r.expiresAt,null);
 for(const k of ['currentEligibilityVerified','servicePeriodVerified','renewalAuthorized','renewalCreated','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled','notificationSent'])assert.equal(r[k],false);
 for(const k of ['eventId','latestReviewEventId','actorId','reason','currentEvidenceFingerprint','currentBlockers'])assert.ok(!Object.hasOwn(r,k));
 assert.ok(!JSON.stringify(r).includes('PRIVATE'));assert.ok(!calls.some(sql=>/^(insert|update|delete) /i.test(sql)));
}
mode='normal';assert.equal((await lifecycle(token,owner,{...lifeInput,noticeDays:6})).targetWindow,'not_due');
const beforeLifecycle=connections;for(const noticeDays of [0,31,1.5,'7'])await assert.rejects(()=>lifecycle(token,owner,{...lifeInput,noticeDays}));assert.equal(connections,beforeLifecycle);
for(const m of ['foreignCompany','foreignQuote','foreignTarget','wrongRevision','revoked','badExpiry','multipleHeads']){mode=m;checks=0;calls=[];await assert.rejects(()=>lifecycle(token,owner,lifeInput));assert.equal(calls.at(-1),'rollback');}
console.log('PASS employer lifecycle expiry boundaries, historical renewal review, ownership and privacy');
