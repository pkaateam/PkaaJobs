// Offline executive alert preparation. No scheduler, delivery, mutation or AI provider.
// Each source is evaluated independently. Missing evidence never means zero incidents.
import {formatFounderFinancialSummary} from './telegram-founder-financial-summary.mjs';
import {projectBusinessPerformance} from '../../client/proposals/business-performance-client.mjs';
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString()===v+'T00:00:00.000Z';
const validCI=s=>s&&['verified','pending'].includes(s.status)&&typeof s.revision==='string'&&/^[0-9a-f]{40}$/.test(s.revision)&&['passed','failed','pending'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0&&s[k]<=3)&&s.passed+s.failed+s.pending===3&&(s.status==='verified')===(s.passed===3);
export function prepareFounderExecutiveAlerts({enabled=false,reportDate,business,financial,development}={}){
 if(enabled!==true)return Object.freeze({status:'unavailable',deliveryEnabled:false});
 if(!validDate(reportDate))throw Error('Explicit UTC report date required');
 const alerts=[],sources={business:'unavailable',financial:'unavailable',development:'unavailable'};
 const add=(code,priority,count)=>alerts.push(Object.freeze({code,priority,count}));
 let b=null,f=null,ci=null;
 try{if(business?.complete!==true)throw Error();b=projectBusinessPerformance(business.report);sources.business='available';}catch{}
 try{formatFounderFinancialSummary(financial);const w=financial.report.reviewWorkload;f=Object.freeze({recordsWithDiscrepancies:w.recordsWithDiscrepancies,unmatchedStatementRows:w.unmatchedStatementRows});sources.financial='available';}catch{}
 if(validCI(development)){ci=Object.freeze({revision:development.revision,passed:development.passed,failed:development.failed,pending:development.pending});sources.development='available';}
 if(!ci)add('development_evidence_unavailable','P0',null);
 else if(ci.failed)add('development_failure','P0',ci.failed);
 if(ci?.pending)add('development_pending','P1',ci.pending);
 if(!f)add('financial_evidence_unavailable','P1',null);
 else{
  if(f.recordsWithDiscrepancies)add('financial_records_review','P1',f.recordsWithDiscrepancies);
  if(f.unmatchedStatementRows)add('financial_statements_review','P1',f.unmatchedStatementRows);
 }
 if(!b)add('business_evidence_unavailable','P1',null);
 else{
  const review=b.recurring.currentReview;
  if(review.unreviewed)add('recurring_review_backlog','P2',review.unreviewed);
  if(review.defer)add('recurring_deferred_review','P2',review.defer);
  if(b.cancelled)add('quotation_cancellations','P2',b.cancelled);
 }
 const complete=Object.values(sources).every(s=>s==='available');
 return Object.freeze({status:complete?'prepared':'partial',reportDate,timeZone:'UTC',scope:'Current recorded snapshots, not daily activity or security clearance.',sources:Object.freeze(sources),alerts:Object.freeze(alerts),development:ci,business:b?Object.freeze({requestCount:b.requestCount,distinctRequestingCompanies:b.distinctRequestingCompanies,openQuotations:b.awaitingReview,cancelled:b.cancelled}):null,financial:f,securityIncidentEvidence:'not_evaluated',deliveryEnabled:false,automatedActionsEnabled:false,productionReleaseAuthorized:false});
}
