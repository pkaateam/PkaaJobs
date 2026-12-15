// Deterministic founder decision support from validated quotation cohorts only.
// No external model, predictions, revenue inference, personal data or automatic action.
import {projectQuotationTrends} from './business-quotation-trends-client.mjs';
import {compareQuotationTrends,previousQuotationFilter} from './business-quotation-trends-comparison.mjs';
const sum=(r,key)=>r.buckets.reduce((n,b)=>n+b[key],0);
const ratio=(numerator,denominator)=>Object.freeze({numerator,denominator,basisPoints:denominator===0?null:Math.round(numerator*10000/denominator)});
const shares=r=>Object.freeze({paid:ratio(sum(r,'paidRequests'),r.requestCount),cancelled:ratio(sum(r,'currentlyCancelled'),r.requestCount)});
export function deriveQuotationStrategicInsights(currentReport,requestedFilter,previousReport=null){
 const current=projectQuotationTrends(currentReport,requestedFilter),currentShares=shares(current),insights=[];
 const add=(code,evidence)=>insights.push(Object.freeze({code,evidence:Object.freeze(evidence)}));
 if(current.requestCount===0)add('collect_quotation_evidence',{requests:0});
 else{
  if(currentShares.paid.numerator>0)add('review_paid_service_interest',currentShares.paid);
  if(currentShares.cancelled.numerator>0)add('investigate_current_cancellation_status',currentShares.cancelled);
  add('review_requesting_company_coverage',{companies:current.distinctRequestingCompanies,requests:current.requestCount});
 }
 let comparison=null,previousShares=null;
 if(previousReport!==null){
  const previous=projectQuotationTrends(previousReport,previousQuotationFilter(requestedFilter));
  comparison=compareQuotationTrends(current,previous);previousShares=shares(previous);
  const codes={requests:'quotation_activity',paidRequests:'paid_service_interest',distinctRequestingCompanies:'requesting_company_count'};
  for(const m of comparison.metrics){
   if(!Object.hasOwn(codes,m.code))continue;
   if(m.previous===0&&m.current===0)continue;
   const suffix=m.previous===0?'new_activity':m.change>0?'increase':m.change<0?'decrease':'unchanged';
   add(codes[m.code]+'_'+suffix,{current:m.current,previous:m.previous,change:m.change,changeBasisPoints:m.changeBasisPoints});
  }
  // Compare cohort shares only when both populations exist. Never interpret current
  // cancellation status as the time of cancellation, or paid quotations as payments.
  for(const key of ['paid','cancelled']){
   const a=currentShares[key],b=previousShares[key];
   if(a.basisPoints===null||b.basisPoints===null)continue;
   const deltaBasisPoints=a.basisPoints-b.basisPoints;
   if(deltaBasisPoints!==0)add(key==='paid'?'paid_quotation_share_changed':'current_cancellation_share_changed',{current:a,previous:b,deltaBasisPoints});
  }
 }else if(current.requestCount>0)add('load_equal_duration_comparison',{requests:current.requestCount});
 return Object.freeze({method:'deterministic_rules',scope:'Validated quotation creation cohorts, current cancellation status, separate snapshots; not market demand, sales or revenue.',currentShares,previousShares,comparisonAvailable:comparison!==null,insights:Object.freeze(insights),externalAIEnabled:false,automatedActionsEnabled:false,salesVerified:false,revenueVerified:false});
}
