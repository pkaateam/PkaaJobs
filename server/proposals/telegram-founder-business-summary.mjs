// Founder-only aggregate presentation. No outbound requests or provider calls.
import {projectBusinessPerformance} from '../../client/proposals/business-performance-client.mjs';
import {deriveFounderInsights} from '../../client/proposals/founder-intelligence.mjs';
export function formatFounderBusinessSummary(snapshot){
 if(snapshot?.complete!==true)throw Error('Business evidence unavailable');
 const r=projectBusinessPerformance(snapshot.report),insights=deriveFounderInsights(r).insights;
 const names={'free-employer':'Free employer','featured-single':'Single placement','featured-weekly':'Weekly featured','sponsorship-monthly':'Monthly sponsorship'};
 const labels={review_backlog:'Unreviewed recurring',deferred_review:'Deferred reviews',further_review:'Eligible for further review',cancellation_review:'Cancelled quotations',service_interest:'Most open paid-service quotes',review_queue_clear:'No unreviewed or deferred open recurring quotes'};
 const lines=['PkaaJobs | Business review','Quotation requests: '+r.requestCount,'Requesting companies: '+r.distinctRequestingCompanies,'Open: '+r.awaitingReview+' | Cancelled: '+r.cancelled];
 for(const i of insights){
  if(i.code==='no_records'){lines.push('No quotation records.');continue;}
  lines.push(labels[i.code]+': '+i.count+(i.denominator===null?'':' / '+i.denominator)+(i.planIds.length?' ('+i.planIds.map(p=>names[p]).join(', ')+')':''));
 }
 lines.push('Rule-based review only. Not sales, active subscriptions or recognized revenue.');
 return lines.join('\n');
}
