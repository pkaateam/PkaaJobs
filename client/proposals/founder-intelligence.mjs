// Deterministic decision support using verified aggregate data only.
// No AI provider, personal data, automated business action or revenue prediction.
import {projectBusinessPerformance} from './business-performance-client.mjs';
export function deriveFounderInsights(input){
 const r=projectBusinessPerformance(input),insights=[];
 const add=(code,count,denominator=null,planIds=[])=>insights.push(Object.freeze({code,count,denominator,planIds:Object.freeze(planIds)}));
 if(!r.requestCount)add('no_records',0);
 else{
  const open=r.recurring.requests-r.recurring.cancelled,review=r.recurring.currentReview;
  if(review.unreviewed)add('review_backlog',review.unreviewed,open);
  if(review.defer)add('deferred_review',review.defer,open);
  if(review.eligible_for_review)add('further_review',review.eligible_for_review,open);
  if(r.cancelled)add('cancellation_review',r.cancelled,r.requestCount);
  // Compare only noncancelled recorded quotations, not market demand or sales.
  const paid=r.plans.filter(p=>p.planId!=='free-employer'),maximum=Math.max(...paid.map(p=>p.awaitingReview));
  if(maximum>0)add('service_interest',maximum,null,paid.filter(p=>p.awaitingReview===maximum).map(p=>p.planId));
  if(open>0&&!review.unreviewed&&!review.defer)add('review_queue_clear',0,open);
 }
 return Object.freeze({method:'deterministic_rules',scope:'Current recorded quotation snapshot only',insights:Object.freeze(insights),automatedActionsEnabled:false,externalAIEnabled:false});
}
