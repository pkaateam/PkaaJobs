import assert from 'node:assert/strict';
import {reviewEmployerSubscription} from '../server/proposals/employer-subscription-review.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actorId=id(1),company={id:id(2),ownerId:actorId,approved:true};
const quote={requestId:id(3),companyId:company.id,planId:'featured-weekly',status:'quote_review',priceRevision:'v1',amount:'12.50',currency:'USD'};
const plan={id:quote.planId,status:'quote_review',price:{revision:'v1',amount:'12.50',currency:'USD'},checkoutEnabled:false,automaticActivation:false};
const catalog={companyId:company.id,paymentActionsEnabled:false,plans:[{id:'free-employer'},{id:'featured-single'},plan,{id:'sponsorship-monthly'}]};
const input={verifiedEmployer:true,actorId,company,quote,catalog};
const result=reviewEmployerSubscription(input);
assert.equal(result.readiness,'manual_review_required');assert.equal(result.eligibleForManualReview,true);
for(const key of ['subscriptionCreated','entitlementGranted','paymentCollected','autoRenewalEnabled','activationEnabled'])assert.equal(result[key],false);
assert.equal(result.startsAt,null);assert.equal(result.expiresAt,null);assert.ok(Object.isFrozen(result.quotedPrice));
assert.equal(reviewEmployerSubscription({...input,quote:{...quote,status:'cancelled'}}).readiness,'cancelled');
const withPlan=p=>({...catalog,plans:catalog.plans.map(x=>x.id===plan.id?p:x)});
assert.equal(reviewEmployerSubscription({...input,catalog:withPlan({...plan,status:'unavailable',price:null})}).readiness,'service_unavailable');
assert.equal(reviewEmployerSubscription({...input,catalog:withPlan({...plan,price:{...plan.price,revision:'v2'}})}).readiness,'price_changed');
for(const invalid of [{verifiedEmployer:false},{actorId:id(9)},{company:{...company,approved:false}},{quote:{...quote,companyId:id(9)}},{quote:{...quote,planId:'featured-single'}},{quote:{...quote,status:'active'}},{catalog:{...catalog,paymentActionsEnabled:true}},{catalog:withPlan({...plan,checkoutEnabled:true})},{catalog:withPlan({...plan,status:'unavailable'})}])assert.throws(()=>reviewEmployerSubscription({...input,...invalid}));
// Every expected catalog entry must be present exactly once before review.
for(const plans of [
 [{id:'free-employer'},{id:'free-employer'},plan,{id:'sponsorship-monthly'}],
 [{id:'free-employer'},{id:'unknown'},plan,{id:'sponsorship-monthly'}],
 [{id:'free-employer'},null,plan,{id:'sponsorship-monthly'}],
 [{id:'free-employer'},{id:'featured-single'},plan,plan]
])assert.throws(()=>reviewEmployerSubscription({...input,catalog:{...catalog,plans}}));
assert.equal(reviewEmployerSubscription({...input,catalog:{...catalog,plans:[...catalog.plans].reverse()}}).readiness,'manual_review_required');
console.log('PASS complete unique catalog validation before subscription readiness');
console.log('PASS employer subscription readiness, ownership, exact price, cancellation and no activation');
