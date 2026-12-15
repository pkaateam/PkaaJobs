// Read-only executive report projection. No inferred sales, settlement or revenue.
import {projectBusinessPerformance} from './business-performance-client.mjs';
const statuses=['pending','paid','failed','refunded'],decisions=['acknowledged','investigate','request_evidence'];
const dispositions=['duplicate_reference','missing_statement','amount_or_currency_mismatch','refund_review','failure_review','settlement_pending','recorded_paid_match','settled_pending_review'];
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
const money=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,15})\.[0-9]{2}$/.test(v);
const validTime=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const counters=(v,keys)=>{if(!v||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)&&count(v[k])))throw Error('Invalid counters');return Object.fromEntries(keys.map(k=>[k,v[k]]));};
const sum=v=>Object.values(v).reduce((n,x)=>n+x,0);
export function projectExecutiveFinancialSummary(r){
 if(r?.schema!=='pkaajobs-executive-financial-review-v1'||!validTime(r.capturedAt)||r.recognizedRevenue!==null||r.recognizedRevenueStatus!=='not-established'||!['paymentActionsEnabled','subscriptionActivationEnabled','entitlementActivationEnabled','productionApproved'].every(k=>r[k]===false))throw Error('Financial review unconfirmed');
 const pipeline=projectBusinessPerformance(r.pipeline),p=r.recordedPayments;
 if(!count(p?.recordCount)||!Array.isArray(p.currencies)||p.currencies.length>2)throw Error('Payment summary unconfirmed');
 const seen=new Set();
 // Materialize every array slot so sparse evidence cannot bypass validation.
 const currencies=Array.from(p.currencies,c=>{
  if(!['USD','KHR'].includes(c?.currency)||seen.has(c.currency)||!c.statuses||Object.keys(c.statuses).length!==4)throw Error('Currency summary unconfirmed');
  seen.add(c.currency);
  const entries=Object.fromEntries(statuses.map(k=>{const s=c.statuses[k];if(!count(s?.count)||!money(s.recordedAmount)||s.count===0&&s.recordedAmount!=='0.00')throw Error('Payment status unconfirmed');return [k,{count:s.count,recordedAmount:s.recordedAmount}];}));
  if(!sum(Object.fromEntries(statuses.map(k=>[k,entries[k].count]))))throw Error('Empty currency group');
  return {currency:c.currency,statuses:entries};
 });
 if(currencies.reduce((n,c)=>n+statuses.reduce((m,k)=>m+c.statuses[k].count,0),0)!==p.recordCount)throw Error('Payment totals inconsistent');
 const a=r.audit,byDecision=counters(a?.byDecision,decisions);
 if(!count(a?.eventCount)||sum(byDecision)!==a.eventCount||!count(a.distinctPaymentsWithReviewEvents)||a.distinctPaymentsWithReviewEvents>Math.min(a.eventCount,p.recordCount)||Boolean(a.eventCount)!==Boolean(a.distinctPaymentsWithReviewEvents))throw Error('Audit totals inconsistent');
 const q=r.reconciliation;let reconciliation;
 if(q?.status==='evidence-unavailable'){
  if(!['matchedRecords','recordsRequiringReview','unmatchedStatementRows'].every(k=>q[k]===null))throw Error('Unknown evidence cannot be numeric');
  reconciliation={status:q.status,matchedRecords:null,recordsRequiringReview:null,unmatchedStatementRows:null};
 }else if(q?.status==='manual-review-required'){
  const d=counters(q.dispositions,dispositions);
  if(!['matchedRecords','recordsRequiringReview','unmatchedStatementRows'].every(k=>count(q[k]))||sum(d)!==p.recordCount||q.matchedRecords!==d.recorded_paid_match||q.matchedRecords+q.recordsRequiringReview!==p.recordCount)throw Error('Reconciliation totals inconsistent');
  reconciliation={status:q.status,matchedRecords:q.matchedRecords,recordsRequiringReview:q.recordsRequiringReview,unmatchedStatementRows:q.unmatchedStatementRows,dispositions:d};
 }else throw Error('Reconciliation unavailable');
 return {capturedAt:r.capturedAt,pipeline,recordedPayments:{recordCount:p.recordCount,currencies},audit:{eventCount:a.eventCount,distinctPaymentsWithReviewEvents:a.distinctPaymentsWithReviewEvents,byDecision},reconciliation,recognizedRevenue:null,paymentActionsEnabled:false};
}
// Fixed ASCII labels and validated decimal strings only; no untrusted CSV cells.
export function exportExecutiveFinancialReview(raw){
 const r=projectExecutiveFinancialSummary(raw),rows=[['section','currency','metric','count','recorded_amount'],['capture','','captured_at',r.capturedAt,''],['scope','','review_only_not_recognized_revenue_or_settlement','','']];
 for(const k of ['requestCount','distinctRequestingCompanies','awaitingReview','cancelled'])rows.push(['quotation','',k,String(r.pipeline[k]),'']);
 for(const k of ['unreviewed','eligible_for_review','defer','reject'])rows.push(['recurring_quotation_review','',k,String(r.pipeline.recurring.currentReview[k]),'']);
 for(const c of r.recordedPayments.currencies)for(const k of statuses)rows.push(['recorded_payment',c.currency,k,String(c.statuses[k].count),c.statuses[k].recordedAmount]);
 for(const k of decisions)rows.push(['historical_audit','',k,String(r.audit.byDecision[k]),'']);
 rows.push(['reconciliation','',r.reconciliation.status,'','']);
 if(r.reconciliation.status==='manual-review-required')for(const k of ['matchedRecords','recordsRequiringReview','unmatchedStatementRows'])rows.push(['reconciliation','',k,String(r.reconciliation[k]),'']);
 rows.push(['recognized_revenue','','not-established','','']);
 return {filename:'pkaajobs-executive-financial-review.csv',content:rows.map(r=>r.join(',')).join('\r\n')+'\r\n'};
}
