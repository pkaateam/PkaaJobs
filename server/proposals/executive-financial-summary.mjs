// Executive review-only consolidation. No payment, subscription, or revenue mutation.
// Each source must be complete within a trusted, common capture scope. This
// pure function cannot independently establish source authenticity or completeness.
import {summarizeBusinessPerformance} from './business-performance-report.mjs';
import {summarizeSponsorshipRecords} from './sponsorship-reporting.mjs';
import {reviewPaymentReconciliation} from './payment-reconciliation.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const decisions=['acknowledged','investigate','request_evidence'];
const dispositions=['duplicate_reference','missing_statement','amount_or_currency_mismatch','refund_review','failure_review','settlement_pending','recorded_paid_match','settled_pending_review'];
const exactTime=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function buildExecutiveFinancialSummary({complete=false,capturedAt,quotes,reviewHeads,payments,statements=null,auditEvents}={}){
 if(complete!==true||!exactTime(capturedAt)||!Array.isArray(auditEvents)||auditEvents.length>10000)throw Error('Complete bounded executive review scope required');
 const pipeline=summarizeBusinessPerformance({quotes,reviewHeads,complete:true});
 const recorded=summarizeSponsorshipRecords(payments,{complete:true});
 const byDecision=Object.fromEntries(decisions.map(d=>[d,0]));
 const paymentIds=new Set(payments.map(p=>p.id)),events=new Set(),reviewed=new Set();
 for(const event of auditEvents){
  if(!id(event?.requestId)||events.has(event.requestId)||!paymentIds.has(event.paymentId)||!decisions.includes(event.decision)||!dispositions.includes(event.disposition)||event.decision==='acknowledged'&&event.disposition!=='recorded_paid_match')throw Error('Unconfirmed financial audit event');
  events.add(event.requestId);reviewed.add(event.paymentId);byDecision[event.decision]++;
 }
 // Absence of independently supplied statement evidence is unknown, never zero exceptions.
 let reconciliation={status:'evidence-unavailable',matchedRecords:null,recordsRequiringReview:null,unmatchedStatementRows:null};
 if(statements!==null){
  const result=reviewPaymentReconciliation(payments,statements,{complete:true});
  const matched=result.summary.dispositionCounts.recorded_paid_match;
  reconciliation={status:'manual-review-required',matchedRecords:matched,recordsRequiringReview:result.records.length-matched,unmatchedStatementRows:result.unmatchedStatementRows,dispositions:result.summary.dispositionCounts};
 }
 return {schema:'pkaajobs-executive-financial-review-v1',capturedAt,scope:'Separate quotation, recorded payment and historical audit populations. Not recognized revenue, live subscriptions, cash flow or settlement certification.',
  pipeline,recordedPayments:recorded,reconciliation,
  audit:{eventCount:events.size,distinctPaymentsWithReviewEvents:reviewed.size,byDecision,scope:'Historical review events only; not current resolution or clearance.'},
  recognizedRevenue:null,recognizedRevenueStatus:'not-established',paymentActionsEnabled:false,subscriptionActivationEnabled:false,entitlementActivationEnabled:false,productionApproved:false};
}
