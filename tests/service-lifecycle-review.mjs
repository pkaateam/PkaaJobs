import assert from 'node:assert/strict';
import {reviewServiceLifecycle} from '../server/proposals/service-lifecycle-review.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),now=Date.parse('2026-12-05T02:00:00Z'),day=86400000;
const company={id:id(1),ownerId:id(2),verified:true};
const quote={requestId:id(3),companyId:company.id,requestedBy:company.ownerId,planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review'};
const target={id:id(4),companyId:company.id,kind:'job',status:'approved',isSponsored:false,expiresAt:new Date(now+7*day).toISOString()};
const publication={eventId:id(5),planId:quote.planId,revision:quote.priceRevision,amount:quote.amount,currency:quote.currency,decision:'publish'};
const subscriptionReview={eventId:id(6),requestId:quote.requestId,companyId:company.id,planId:quote.planId,priceRevision:quote.priceRevision,decision:'eligible_for_review'};
const evidence={company,quote,target,publication,subscriptionReview,now};
const latestReview={eventId:id(7),companyId:company.id,requestId:quote.requestId,planId:quote.planId,priceRevision:quote.priceRevision,targetId:target.id,targetKind:target.kind,decision:'eligible_for_further_review',createdAt:'2026-12-04T02:00:00.000001Z'};
const check=(input,window,renewal,needed)=>{
 const r=reviewServiceLifecycle(input);assert.equal(r.targetWindow,window);assert.equal(r.renewalReview,renewal);assert.equal(r.targetExpiryReviewNeeded,needed);
 for(const k of ['servicePeriodVerified','renewalAuthorized','renewalCreated','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled','notificationSent'])assert.equal(r[k],false);
 assert.equal(r.startsAt,null);assert.equal(r.expiresAt,null);assert.match(r.currentEvidenceFingerprint,/^[a-f0-9]{64}$/);assert.ok(Object.isFrozen(r));
 return r;
};
check({evidence},'expiring_within_horizon','founder_review_required',true);
check({evidence,latestReview},'expiring_within_horizon','verified_service_period_required',true);
check({evidence,latestReview:{...latestReview,decision:'defer'}},'expiring_within_horizon','historical_review_deferred',true);
check({evidence,latestReview:{...latestReview,decision:'reject'}},'expiring_within_horizon','historical_review_rejected',true);
check({evidence,latestReview,noticeDays:6},'not_due','verified_service_period_required',false);
check({evidence:{...evidence,now:now+7*day},latestReview},'ended','current_review_blocked',true);
check({evidence:{...evidence,target:{...target,expiresAt:null}},latestReview},'no_expiry_recorded','verified_service_period_required',false);
check({evidence:{...evidence,target:{...target,status:'closed'}},latestReview},'ended','current_review_blocked',true);
check({evidence:{...evidence,quote:{...quote,status:'cancelled'}},latestReview},'expiring_within_horizon','quotation_cancelled',true);
check({evidence:{...evidence,publication:{...publication,decision:'withdraw'}},latestReview},'expiring_within_horizon','current_review_blocked',true);
const single={...evidence,quote:{...quote,planId:'featured-single'},publication:{...publication,planId:'featured-single'},subscriptionReview:null};
check({evidence:single},'expiring_within_horizon','not_recurring',true);
const sponsor={...evidence,quote:{...quote,planId:'sponsorship-monthly'},publication:{...publication,planId:'sponsorship-monthly'},subscriptionReview:{...subscriptionReview,planId:'sponsorship-monthly'},target:{id:target.id,companyId:company.id,kind:'advertisement',status:'approved',startsAt:new Date(now+day).toISOString(),expiresAt:new Date(now+3*day).toISOString()}};
check({evidence:sponsor},'scheduled','founder_review_required',true);
for(const change of [{companyId:id(99)},{requestId:id(99)},{priceRevision:'v2'},{targetId:id(99)},{decision:'active'},{createdAt:'2026-12-06T02:00:00.000001Z'}])assert.throws(()=>reviewServiceLifecycle({evidence,latestReview:{...latestReview,...change}}));
for(const noticeDays of [0,31,1.5,'7'])assert.throws(()=>reviewServiceLifecycle({evidence,noticeDays}));
console.log('PASS review-only service lifecycle target expiry, renewal safeguards, historical scope and no activation');


// Notification planning only: deduplicate by audience and actual target expiry,
// not quotation, arbitrary time bucket, or selected review horizon.
const {prepareServiceExpirationNotifications}=await import('../server/proposals/service-expiration-notification-review.mjs');
const prepare=(overrides={})=>prepareServiceExpirationNotifications({enabled:true,evidence,latestReview,...overrides});
assert.equal(prepare({enabled:false}).status,'unavailable');
const prepared=prepare();assert.equal(prepared.status,'prepared');assert.equal(prepared.proposals.length,2);
assert.deepEqual(prepared.proposals.map(p=>p.audience),['founder','employer']);
assert.equal(new Set(prepared.proposals.map(p=>p.key)).size,2);
for(const p of prepared.proposals){
 assert.equal(p.code,'target_expiring');assert.equal(p.targetExpiresAt,target.expiresAt);
 assert.equal(p.reviewOnly,true);assert.equal(p.paidServicePeriodVerified,false);assert.equal(p.recipientVerified,false);assert.equal(p.consentVerified,false);
 for(const k of ['deliveryEnabled','notificationSent','renewalAuthorized','renewalCreated','paymentCollected','entitlementGranted','promotionActivated','autoRenewalEnabled'])assert.equal(p[k],false);
 for(const k of ['requestId','priceRevision','amount','reason','ownerId','latestReviewEventId'])assert.ok(!Object.hasOwn(p,k));
 assert.ok(Object.isFrozen(p));
}
const keys=prepared.proposals.map(p=>p.key);
assert.deepEqual(prepare({noticeDays:14}).proposals.map(p=>p.key),keys);
assert.deepEqual(prepare({evidence:{...evidence,now:now+day}}).proposals.map(p=>p.key),keys);
const alternateQuote={...quote,requestId:id(90)};
assert.deepEqual(prepare({evidence:{...evidence,quote:alternateQuote,subscriptionReview:{...subscriptionReview,requestId:alternateQuote.requestId}},latestReview:null}).proposals.map(p=>p.key),keys);
const duplicate=prepare({previousKeys:keys});assert.equal(duplicate.status,'duplicate_review_suppressed');assert.equal(duplicate.suppressedDuplicates,2);assert.equal(duplicate.proposals.length,0);
const partial=prepare({previousKeys:[keys[0]]});assert.equal(partial.suppressedDuplicates,1);assert.equal(partial.proposals[0].audience,'employer');
const expired=prepare({evidence:{...evidence,now:now+7*day},previousKeys:keys});assert.equal(expired.proposals.length,2);assert.equal(expired.proposals[0].code,'target_expired');assert.ok(!keys.includes(expired.proposals[0].key));
for(const changed of [{...target,status:'closed'},{...target,status:'rejected'},{...target,status:'draft'},{...target,status:'expired'},{...target,expiresAt:null}]){
 assert.equal(prepare({evidence:{...evidence,target:changed}}).proposals.length,0);
}
assert.equal(prepare({noticeDays:6}).proposals.length,0);
assert.equal(prepare({evidence:{...evidence,quote:{...quote,status:'cancelled'}}}).proposals.length,0);
assert.equal(prepare({evidence:{...evidence,company:{...company,verified:false}}}).proposals.length,0);
assert.equal(prepare({evidence:sponsor,latestReview:null}).proposals.length,0);
const moved=prepare({evidence:{...evidence,target:{...target,expiresAt:new Date(now+6*day).toISOString()}},previousKeys:keys});assert.equal(moved.proposals.length,2);
for(const previousKeys of [null,['invalid'],[keys[0],keys[0]],new Array(1),[keys[0],,],Array.from({length:1001},(_,i)=>i.toString(16).padStart(64,'0'))])assert.throws(()=>prepare({previousKeys}));
const successor=id(91);
const ownershipReview=prepare({evidence:{...evidence,company:{...company,ownerId:successor},quote:{...quote,requestedBy:successor}},latestReview:null,previousKeys:keys});
assert.equal(ownershipReview.suppressedDuplicates,1);
assert.equal(ownershipReview.proposals.length,1);
assert.equal(ownershipReview.proposals[0].audience,'employer');
assert.ok(!keys.includes(ownershipReview.proposals[0].key));
assert.ok(!Object.hasOwn(ownershipReview.proposals[0],'ownerId'));
// A previous owner's quotation cannot authorize a review for the successor.
assert.equal(prepare({evidence:{...evidence,company:{...company,ownerId:id(98)}},previousKeys:keys,latestReview:null}).proposals.length,0);
// Equivalent UTC timestamps must not produce duplicate review proposals.
assert.equal(prepare({evidence:{...evidence,target:{...target,expiresAt:target.expiresAt.replace('.000Z','Z')}},previousKeys:keys}).status,'duplicate_review_suppressed');
console.log('PASS expiry notification planning: exact target expiry, audience deduplication, consent pending and no delivery');


// Recipient assessment is separate from delivery. Recompute current target
// evidence and refuse historical notices following consent or link changes.
const {reviewExpirationRecipient}=await import('../server/proposals/service-expiration-recipient-review.mjs');
const createdAt=new Date(now-day/2).toISOString(),earlier=new Date(now-day).toISOString(),later=new Date(now-1000).toISOString();
const employerNotice={...prepared.proposals[1],ownerId:company.ownerId,createdAt};
const founderNotice={...prepared.proposals[0],ownerId:null,createdAt};
const employerRecipient={userId:company.ownerId,chatId:123456,role:'employer',roleCount:1,accountActive:true,linkVerified:true,enabled:true,locale:'km',linkedAt:earlier,consentSince:earlier};
const founderRecipient={userId:id(100),chatId:654321,role:'admin',roleCount:1,accountActive:true};
const founderConfig={verified:true,userId:founderRecipient.userId,chatId:founderRecipient.chatId,enabled:true,configuredSince:earlier,consentSince:earlier};
const assess=(overrides={})=>reviewExpirationRecipient({enabled:true,evidence,latestReview,notice:employerNotice,recipient:employerRecipient,...overrides});
assert.equal(assess({enabled:false}).status,'unavailable');
for(const args of [{},{notice:founderNotice,recipient:founderRecipient,founderConfig}]){
 const r=assess(args);assert.equal(r.status,'recipient_review_passed');assert.equal(r.recipientVerified,true);assert.equal(r.consentVerified,true);
 for(const k of ['deliveryEnabled','deliveryAuthorized','queueCreated','notificationSent','renewalAuthorized','paymentCollected','promotionActivated'])assert.equal(r[k],false);
 for(const k of ['userId','chatId','ownerId','locale','message'])assert.ok(!Object.hasOwn(r,k));
 assert.ok(Object.isFrozen(r));
}
for(const change of [{key:'0'.repeat(64)},{ownerId:id(99)},{targetId:id(99)},{companyId:id(99)},{code:'target_expired'}])assert.equal(assess({notice:{...employerNotice,...change}}).status,'notice_unconfirmed');
for(const createdAt of [new Date(now+1).toISOString(),new Date(now-day-1).toISOString(),'2026-02-30T00:00:00.000Z'])assert.equal(assess({notice:{...employerNotice,createdAt}}).status,'notice_stale');
for(const change of [{userId:id(99)},{role:'candidate'},{roleCount:2},{accountActive:false},{linkVerified:false},{chatId:0},{locale:'invalid'}])assert.equal(assess({recipient:{...employerRecipient,...change}}).status,'recipient_unconfirmed');
for(const change of [{enabled:false},{linkedAt:later},{consentSince:later},{consentSince:null}])assert.equal(assess({recipient:{...employerRecipient,...change}}).status,'consent_unconfirmed');
for(const change of [{verified:false},{chatId:999},{userId:id(99)}])assert.equal(assess({notice:founderNotice,recipient:founderRecipient,founderConfig:{...founderConfig,...change}}).status,'recipient_unconfirmed');
for(const change of [{enabled:false},{configuredSince:later},{consentSince:later}])assert.equal(assess({notice:founderNotice,recipient:founderRecipient,founderConfig:{...founderConfig,...change}}).status,'consent_unconfirmed');
assert.equal(assess({evidence:{...evidence,quote:{...quote,status:'cancelled'}}}).status,'notice_unconfirmed');
assert.equal(assess({evidence:{...evidence,target:{...target,expiresAt:new Date(now+6*day).toISOString()}}}).status,'notice_unconfirmed');
console.log('PASS expiry recipient consent review: identity, opt-in continuity, stale evidence, revocation and no delivery');
