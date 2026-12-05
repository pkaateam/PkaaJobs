// Aggregate-only quotation pipeline analytics. No payment or entitlement inference.
const plans=['free-employer','featured-single','featured-weekly','sponsorship-monthly'];
const decisions=['eligible_for_review','defer','reject'];
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function summarizeBusinessPerformance({quotes,reviewHeads,complete=false}={}){
 if(complete!==true||!Array.isArray(quotes)||!Array.isArray(reviewHeads)||quotes.length>10000||reviewHeads.length>quotes.length)throw Error('Complete bounded pipeline required');
 const byId=new Map(),companies=new Set(),recurringCompanies=new Set();
 const byPlan=Object.fromEntries(plans.map(plan=>[plan,{requests:0,awaitingReview:0,cancelled:0}]));
 const review={unreviewed:0,eligible_for_review:0,defer:0,reject:0};
 const current=new Map();
 for(const q of quotes){
  if(!uuid(q?.requestId)||byId.has(q.requestId)||!uuid(q.companyId)||!plans.includes(q.planId)||!['quote_review','cancelled'].includes(q.status))throw Error('Invalid quotation record');
  byId.set(q.requestId,q);companies.add(q.companyId);
  const metric=byPlan[q.planId];metric.requests++;metric[q.status==='cancelled'?'cancelled':'awaitingReview']++;
  if(['featured-weekly','sponsorship-monthly'].includes(q.planId))recurringCompanies.add(q.companyId);
 }
 for(const r of reviewHeads){
  const q=byId.get(r?.requestId);
  if(!q||current.has(r.requestId)||q.companyId!==r.companyId||q.planId!==r.planId||!['featured-weekly','sponsorship-monthly'].includes(q.planId)||!decisions.includes(r.decision))throw Error('Invalid subscription review head');
  current.set(r.requestId,r.decision);
 }
 let recurringRequests=0,recurringCancelled=0;
 for(const q of byId.values())if(['featured-weekly','sponsorship-monthly'].includes(q.planId)){
  recurringRequests++;
  if(q.status==='cancelled'){recurringCancelled++;continue;}
  review[current.get(q.requestId)??'unreviewed']++;
 }
 const awaitingReview=Object.values(byPlan).reduce((n,p)=>n+p.awaitingReview,0);
 return {scope:'Recorded quotation pipeline and current recurring review decisions only; not sales, subscriptions or recognized revenue.',requestCount:quotes.length,distinctRequestingCompanies:companies.size,awaitingReview,cancelled:quotes.length-awaitingReview,plans:plans.map(planId=>({planId,...byPlan[planId]})),recurring:{requests:recurringRequests,cancelled:recurringCancelled,distinctRequestingCompanies:recurringCompanies.size,currentReview:review},paymentActionsEnabled:false,subscriptionActivationEnabled:false,entitlementActivationEnabled:false};
}
