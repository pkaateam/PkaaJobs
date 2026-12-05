// Offline executive decision support. No network, provider, personal data or automated action.
// Callers must establish source authenticity and access scope independently.
import {projectExecutiveFinancialSummary} from '../../client/proposals/executive-financial-projection.mjs';
import {deriveFounderKpis} from '../../client/proposals/founder-intelligence.mjs';
import {validateMarketReport} from '../../client/proposals/vacancy-market-view.mjs';
import {deriveFounderSecurityIncidentInsights} from './founder-security-incident-intelligence.mjs';
const day=t=>new Date(t).toISOString().slice(0,10);
const ratio=(code,numerator,denominator)=>({code,numerator,denominator,basisPoints:denominator===0?null:Math.round(numerator*10000/denominator)});
export function buildExecutiveIntelligence({financial=null,market=null,security=null,now=Date.now}={}){
 if(typeof now!=='function')throw Error('Trusted clock required');
 const t=now();if(!Number.isSafeInteger(t)||t<0||!Number.isFinite(new Date(t).getTime()))throw Error('Trusted clock required');
 const sources={financial:{status:'unavailable'},market:{status:'unavailable'},security:{status:'unavailable'}},recommendations=[];
 const add=(source,code,priority,count=null)=>recommendations.push({source,code,priority,count});
 // Provisional freshness bounds; not service-level promises.
 if(financial!==null){
  const r=projectExecutiveFinancialSummary(financial),time=Date.parse(r.capturedAt);
  if(time>t)throw Error('Future financial evidence');
  if(t-time>300000)sources.financial={status:'stale',asOf:r.capturedAt};
  else{
   const open=r.pipeline.recurring.requests-r.pipeline.recurring.cancelled,review=r.pipeline.recurring.currentReview;
   sources.financial={status:'available',asOf:r.capturedAt,scope:'recorded-quotation-payment-and-audit-populations',metrics:[...deriveFounderKpis(r.pipeline).metrics,ratio('historical_audit_coverage',r.audit.distinctPaymentsWithReviewEvents,r.recordedPayments.recordCount)],recordedPaymentCount:r.recordedPayments.recordCount,reconciliationStatus:r.reconciliation.status};
   if(r.reconciliation.status==='evidence-unavailable')add('financial','obtain_independent_statement_evidence','P1');
   else if(r.reconciliation.recordsRequiringReview||r.reconciliation.unmatchedStatementRows)add('financial','review_reconciliation_exceptions','P1',r.reconciliation.recordsRequiringReview);
   if(open&&review.unreviewed+review.defer)add('financial','review_recurring_quotation_backlog','P2',review.unreviewed+review.defer);
  }
 }
 if(market!==null){
  const r=validateMarketReport(market.report,market.filter);
  if(r.asOf>day(t)||r.through>day(t))throw Error('Future market evidence');
  if(r.asOf!==day(t))sources.market={status:'stale',asOfDate:r.asOf};
  else{
   sources.market={status:'available',from:r.from,through:r.through,asOfDate:r.asOf,scope:'private-import-candidates-and-separate-nonrejected-import-freshness',importCount:r.total,nonrejectedFreshnessCount:r.freshTotal,metrics:[
    ratio('unclassified_occupation_share',r.unknownOccupation,r.total),ratio('unclassified_location_share',r.unknownLocation,r.total),
    ratio('expired_import_share',r.freshness.expired,r.freshTotal),ratio('permission_blocked_share',r.freshness['permission-blocked'],r.freshTotal)]};
   if(r.freshness['permission-blocked'])add('market','review_source_permissions','P1',r.freshness['permission-blocked']);
   if(r.freshness.expired)add('market','review_expired_import_rows','P2',r.freshness.expired);
   if(r.unknownOccupation||r.unknownLocation)add('market','review_import_classification','P2');
  }
 }
 if(security!==null){
  // Existing incident projection rejects stale or malformed evidence.
  const r=deriveFounderSecurityIncidentInsights(security,{now:()=>t});
  sources.security={status:'available',asOf:r.summary.asOf,scope:'recorded-security-incident-register',active:r.summary.active,total:r.summary.total,metrics:[ratio('resolved_incident_share',r.summary.resolved,r.summary.total)]};
  for(const alert of r.alerts)add('security',alert.code,alert.priority,alert.count);
 }
 for(const [source,r] of Object.entries(sources))if(r.status!=='available')add(source,r.status==='stale'?'refresh_stale_evidence':'obtain_missing_evidence',source==='security'?'P1':'P2');
 recommendations.sort((a,b)=>a.priority.localeCompare(b.priority)||a.source.localeCompare(b.source)||a.code.localeCompare(b.code));
 return {schema:'pkaajobs-executive-intelligence-v1',evaluatedAt:new Date(t).toISOString(),method:'deterministic_rules',snapshot:'separate-source-time-bases',sources,recommendations,marketDemandVerified:false,recognizedRevenueVerified:false,securityClearanceVerified:false,productionApproved:false,externalAIEnabled:false,automatedActionsEnabled:false};
}
