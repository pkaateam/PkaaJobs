import assert from 'node:assert/strict';
import {reviewServiceEntitlement,fingerprintServiceEntitlement} from '../server/proposals/service-entitlement-review.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),now=Date.parse('2026-12-03T12:00:00Z');
const company={id:id(1),ownerId:id(2),verified:true};
const quote={requestId:id(3),companyId:company.id,requestedBy:company.ownerId,planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review'};
const target={id:id(4),companyId:company.id,kind:'job',status:'approved',isSponsored:false,expiresAt:'2026-12-10T12:00:00Z'};
const publication={eventId:id(5),planId:quote.planId,revision:quote.priceRevision,amount:quote.amount,currency:quote.currency,decision:'publish'};
const subscriptionReview={eventId:id(6),requestId:quote.requestId,companyId:company.id,planId:quote.planId,priceRevision:quote.priceRevision,decision:'eligible_for_review'};
const input={company,quote,target,publication,subscriptionReview,now};
let result=reviewServiceEntitlement(input);assert.equal(result.reviewStatus,'financial_and_policy_review_required');assert.equal(result.eligibleForFurtherReview,true);assert.deepEqual(result.blockers,[]);
for(const k of ['financialAcceptanceVerified','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'])assert.equal(result[k],false);
assert.equal(result.startsAt,null);assert.equal(result.expiresAt,null);
for(const [changes,blocker] of [
 [{company:{...company,verified:false}},'company_not_eligible'],
 [{quote:{...quote,requestedBy:id(9)}},'company_not_eligible'],
 [{quote:{...quote,status:'cancelled'}},'quotation_cancelled'],
 [{publication:null},'price_not_current'],
 [{publication:{...publication,decision:'withdraw'}},'price_not_current'],
 [{publication:{...publication,revision:'v2'}},'price_not_current'],
 [{publication:{...publication,amount:'13.50'}},'price_not_current'],
 [{publication:{...publication,currency:'KHR'}},'price_not_current'],
 [{target:{...target,status:'pending'}},'target_not_approved'],
 [{target:{...target,expiresAt:'2026-12-03T12:00:00Z'}},'target_expired'],
 [{target:{...target,isSponsored:true}},'existing_promotion_requires_review'],
 [{subscriptionReview:null},'subscription_review_required'],
 [{subscriptionReview:{...subscriptionReview,decision:'reject'}},'subscription_review_required']
]){result=reviewServiceEntitlement({...input,...changes});assert.equal(result.reviewStatus,'blocked');assert.ok(result.blockers.includes(blocker));assert.equal(result.entitlementGranted,false);}
for(const changes of [{target:{...target,companyId:id(9)}},{target:{...target,kind:'advertisement'}},{target:{...target,expiresAt:'2026-02-30T00:00:00Z'}},{subscriptionReview:{...subscriptionReview,requestId:id(9)}},{publication:{...publication,planId:'featured-single'}},{now:undefined}])assert.throws(()=>reviewServiceEntitlement({...input,...changes}));
const single={...input,quote:{...quote,planId:'featured-single'},publication:{...publication,planId:'featured-single'},subscriptionReview:null};
assert.equal(reviewServiceEntitlement(single).eligibleForFurtherReview,true);
const sponsor={...input,quote:{...quote,planId:'sponsorship-monthly'},publication:{...publication,planId:'sponsorship-monthly'},subscriptionReview:{...subscriptionReview,planId:'sponsorship-monthly'},target:{id:target.id,companyId:company.id,kind:'advertisement',status:'approved',startsAt:'2026-12-04T12:00:00Z',expiresAt:'2026-12-31T12:00:00Z'}};
assert.equal(reviewServiceEntitlement(sponsor).eligibleForFurtherReview,true);
assert.ok(reviewServiceEntitlement({...sponsor,target:{...sponsor.target,status:'active'}}).blockers.includes('existing_promotion_requires_review'));
assert.throws(()=>reviewServiceEntitlement({...sponsor,target:{...sponsor.target,startsAt:'2027-01-01T00:00:00Z'}}));
for(const evidence of [{...publication,amount:undefined},{...publication,currency:undefined},{...publication,amount:'0.00'},{...publication,currency:'EUR'}])assert.throws(()=>reviewServiceEntitlement({...input,publication:evidence}),/Invalid price publication evidence/);
console.log('PASS entitlement review target ownership, quotation validity, publication, subscription evidence and zero activation');

const fingerprint=fingerprintServiceEntitlement(input);
assert.match(fingerprint,/^[a-f0-9]{64}$/);
assert.equal(fingerprintServiceEntitlement({...input,company:{verified:true,ownerId:company.ownerId,id:company.id,private:'ignored'},now:now+1000}),fingerprint);
for(const change of [
 {company:{...company,ownerId:id(99)}},
 {quote:{...quote,amount:'13.50'}},
 {target:{...target,id:id(90)}},
 {target:{...target,expiresAt:'2026-12-11T12:00:00Z'}},
 {publication:{...publication,eventId:id(91)}},
 {subscriptionReview:{...subscriptionReview,eventId:id(92)}},
 {now:Date.parse(target.expiresAt)}
])assert.notEqual(fingerprintServiceEntitlement({...input,...change}),fingerprint);
assert.throws(()=>fingerprintServiceEntitlement({...input,target:{...target,companyId:id(99)}}));
console.log('PASS canonical entitlement evidence fingerprint binds quote, target, approvals and expiry without activation');
