// Review-only subscription readiness. A quote is not a subscription,
// payment, renewal authorization or entitlement. No billing policy assumed.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const catalogPlans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
const recurringPlans=new Set(['featured-weekly','sponsorship-monthly']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const price=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
export function reviewEmployerSubscription({verifiedEmployer=false,actorId,company,quote,catalog}={}){
 if(verifiedEmployer!==true||!uuid(actorId)||!uuid(company?.id)||company.ownerId!==actorId||company.approved!==true)throw Error('Verified employer ownership required');
 if(!quote||!uuid(quote.requestId)||quote.companyId!==company.id||!recurringPlans.has(quote.planId)||!['quote_review','cancelled'].includes(quote.status)||!revision(quote.priceRevision)||!price(quote.amount)||!['USD','KHR'].includes(quote.currency))throw Error('Invalid recurring service quote');
 if(!catalog||catalog.companyId!==company.id||catalog.paymentActionsEnabled!==false||!Array.isArray(catalog.plans)||catalog.plans.length!==4)throw Error('Verified company catalog required');
 const seen=new Set();
 for(const entry of catalog.plans){
  if(!catalogPlans.has(entry?.id)||seen.has(entry.id))throw Error('Service configuration unconfirmed');
  seen.add(entry.id);
 }
 const matched=catalog.plans.filter(p=>p?.id===quote.planId);
 if(matched.length!==1)throw Error('Service configuration unconfirmed');
 const plan=matched[0];
 if(plan.checkoutEnabled!==false||plan.automaticActivation!==false||!['quote_review','unavailable'].includes(plan.status))throw Error('Service configuration unconfirmed');
 if(plan.status==='quote_review'&&(!revision(plan.price?.revision)||!price(plan.price?.amount)||!['USD','KHR'].includes(plan.price.currency)))throw Error('Service pricing unconfirmed');
 if(plan.status==='unavailable'&&plan.price!==null)throw Error('Unavailable service cannot expose price');
 const current=plan.status==='quote_review'&&plan.price.revision===quote.priceRevision&&plan.price.amount===quote.amount&&plan.price.currency===quote.currency;
 const readiness=quote.status==='cancelled'?'cancelled':plan.status==='unavailable'?'service_unavailable':!current?'price_changed':'manual_review_required';
 return Object.freeze({
  companyId:company.id,requestId:quote.requestId,planId:quote.planId,
  quotedPrice:Object.freeze({revision:quote.priceRevision,amount:quote.amount,currency:quote.currency}),
  readiness,eligibleForManualReview:readiness==='manual_review_required',
  subscriptionCreated:false,entitlementGranted:false,paymentCollected:false,
  autoRenewalEnabled:false,activationEnabled:false,startsAt:null,expiresAt:null
 });
}
