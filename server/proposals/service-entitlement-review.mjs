// Review-only entitlement readiness. Never creates paid rights or modifies jobs,
 // advertisements, payments or subscriptions. Inputs must be server-read evidence.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const policy=Object.freeze({'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'});
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
export function reviewServiceEntitlement({company,quote,target,publication=null,subscriptionReview=null,now}={}){
 if(!id(company?.id)||!id(company.ownerId)||typeof company.verified!=='boolean'||!id(quote?.requestId)||quote.companyId!==company.id||!id(quote.requestedBy)||!Object.hasOwn(policy,quote.planId)||!revision(quote.priceRevision)||!amount(quote.amount)||!['USD','KHR'].includes(quote.currency)||!['quote_review','cancelled'].includes(quote.status)||!Number.isSafeInteger(now)||now<0)throw Error('Invalid entitlement review evidence');
 const kind=policy[quote.planId],recurring=quote.planId!=='featured-single';
 if(!id(target?.id)||target.companyId!==company.id||target.kind!==kind||typeof target.status!=='string'||target.kind==='job'&&typeof target.isSponsored!=='boolean')throw Error('Target ownership or type unconfirmed');
 if(kind==='job'&&!['draft','pending','approved','rejected','closed','expired'].includes(target.status)||kind==='advertisement'&&!['pending','approved','active','paused','rejected','ended'].includes(target.status))throw Error('Unknown target status');
 const start=kind==='advertisement'?target.startsAt:null,end=target.expiresAt;
 if(start!==null&&!date(start)||end!==null&&!date(end)||start!==null&&end!==null&&Date.parse(start)>=Date.parse(end))throw Error('Invalid target validity window');
 if(publication!==null&&(!id(publication.eventId)||publication.planId!==quote.planId||!revision(publication.revision)||!amount(publication.amount)||!['USD','KHR'].includes(publication.currency)||!['publish','withdraw'].includes(publication.decision)))throw Error('Invalid price publication evidence');
 if(subscriptionReview!==null&&(!recurring||!id(subscriptionReview.eventId)||subscriptionReview.requestId!==quote.requestId||subscriptionReview.companyId!==company.id||subscriptionReview.planId!==quote.planId||subscriptionReview.priceRevision!==quote.priceRevision||!['eligible_for_review','defer','reject'].includes(subscriptionReview.decision)))throw Error('Invalid subscription review evidence');
 const blockers=[];
 if(!company.verified||quote.requestedBy!==company.ownerId)blockers.push('company_not_eligible');
 if(quote.status==='cancelled')blockers.push('quotation_cancelled');
 if(publication?.decision!=='publish'||publication.revision!==quote.priceRevision||publication.amount!==quote.amount||publication.currency!==quote.currency)blockers.push('price_not_current');
 if(target.status!=='approved')blockers.push('target_not_approved');
 if(kind==='job'&&target.isSponsored||kind==='advertisement'&&target.status==='active')blockers.push('existing_promotion_requires_review');
 if(end!==null&&Date.parse(end)<=now)blockers.push('target_expired');
 if(recurring&&subscriptionReview?.decision!=='eligible_for_review')blockers.push('subscription_review_required');
 // No financial evidence or entitlement activation policy is certified yet.
 // A valid quotation and review decision alone never authorize a paid promotion.
 return Object.freeze({companyId:company.id,requestId:quote.requestId,planId:quote.planId,targetId:target.id,targetKind:kind,priceRevision:quote.priceRevision,publicationEventId:publication?.eventId??null,subscriptionReviewEventId:subscriptionReview?.eventId??null,
  reviewStatus:blockers.length?'blocked':'financial_and_policy_review_required',blockers:Object.freeze(blockers),eligibleForFurtherReview:blockers.length===0,financialAcceptanceVerified:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,startsAt:null,expiresAt:null});
}
