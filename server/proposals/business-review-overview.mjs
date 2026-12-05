// Review-only business overview and aggregate CSV export.
// Trusted caller must load a complete, authorized snapshot; this is not a deployed route.
import {summarizeSponsorshipRecords} from './sponsorship-reporting.mjs';
import {reviewPaymentReconciliation} from './payment-reconciliation.mjs';
import {fingerprintReconciliationSnapshot} from './financial-review-audit.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const allowedActor=actor=>typeof actor?.id==='string'&&ID.test(actor.id)&&actor.verified===true&&actor.active===true&&actor.role==='admin';
export function buildBusinessReview({actor,records,statements,complete=false,configuration}={}){
 if(!allowedActor(actor))throw Error('Verified active administrator required');
 if(complete!==true)throw Error('Complete authorized snapshot required');
 const financial=summarizeSponsorshipRecords(records,{complete});
 const reconciliation=reviewPaymentReconciliation(records,statements,{complete});
 const counts=Object.create(null);
 for(const row of reconciliation.records)counts[row.disposition]=(counts[row.disposition]||0)+1;
 const matchedRecords=counts.recorded_paid_match||0;
 const recordsWithDiscrepancies=reconciliation.records.length-matchedRecords;
 const reviewWorkload={matchedRecords,recordsWithDiscrepancies,unmatchedStatementRows:reconciliation.unmatchedStatementRows,hasDiscrepancies:recordsWithDiscrepancies>0||reconciliation.unmatchedStatementRows>0};
 return {
  scope:'Review only; recorded status is not recognized revenue or settlement certification.',
  financial,
  reconciliation:{recordCount:reconciliation.records.length,dispositions:{...counts},unmatchedStatementRows:reconciliation.unmatchedStatementRows,snapshotFingerprint:fingerprintReconciliationSnapshot(reconciliation),manualReviewRequired:true},
  reviewWorkload,
  services:buildEmployerServiceCatalog(configuration),
  paymentActionsEnabled:false
 };
}
export function exportBusinessReviewCsv(input){
 const overview=buildBusinessReview(input);
 // Only fixed labels and validated numbers/currencies are exported, never
 // customer IDs, transaction references, free-text reasons or untrusted cells.
 const lines=[['section','currency','metric','count','recorded_amount']];
 for(const {currency,statuses} of overview.financial.currencies)
  for(const [status,entry] of Object.entries(statuses))lines.push(['recorded_payment_status',currency,status,String(entry.count),entry.recordedAmount]);
 for(const [metric,count] of Object.entries(overview.reconciliation.dispositions).sort(([a],[b])=>a.localeCompare(b)))lines.push(['reconciliation_review','',metric,String(count),'']);
 lines.push(['reconciliation_review','','unmatched_statement_rows',String(overview.reconciliation.unmatchedStatementRows),'']);
 for(const metric of ['matchedRecords','recordsWithDiscrepancies'])lines.push(['review_workload','',metric,String(overview.reviewWorkload[metric]),'']);
 lines.push(['scope','','review_only_not_settlement_or_recognized_revenue','','']);
 return {filename:'pkaajobs-business-review.csv',contentType:'text/csv; charset=utf-8',content:lines.map(row=>row.join(',')).join('\r\n')+'\r\n',recordCount:overview.financial.recordCount};
}
