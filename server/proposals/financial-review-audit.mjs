// Review-only financial audit decision contract. No database or payment mutation.
// The caller must load verified administrator identity and the authoritative
// reconciliation snapshot in one transaction; persistence is not implemented.
import {createHash} from 'node:crypto';
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH=/^[a-f0-9]{64}$/;
const dispositions=new Set(['duplicate_reference','missing_statement','amount_or_currency_mismatch','refund_review','failure_review','settlement_pending','recorded_paid_match','settled_pending_review']);
const decisions=new Set(['acknowledged','investigate','request_evidence']);
const isId=v=>typeof v==='string'&&ID.test(v);
export function fingerprintReconciliationSnapshot(snapshot){
 if(!snapshot||snapshot.manualReviewRequired!==true||!Array.isArray(snapshot.records)||snapshot.records.length>10000||!Number.isSafeInteger(snapshot.unmatchedStatementRows)||snapshot.unmatchedStatementRows<0||snapshot.unmatchedStatementRows>10000)throw Error('Invalid reconciliation snapshot');
 const seen=new Set();
 const rows=snapshot.records.map(row=>{
  if(!isId(row?.recordId)||seen.has(row.recordId)||!dispositions.has(row.disposition))throw Error('Invalid reconciliation record');
  seen.add(row.recordId);return [row.recordId,row.disposition];
 }).sort((a,b)=>a[0].localeCompare(b[0]));
 return createHash('sha256').update(JSON.stringify([rows,snapshot.unmatchedStatementRows])).digest('hex');
}
export function prepareFinancialReviewEvent({actor,request,snapshot,evidenceDigest,priorEvents=[],now}={}){
 if(!isId(actor?.id)||actor.verified!==true||actor.active!==true||actor.role!=='admin')throw Error('Verified active administrator required');
 if(!request||!isId(request.recordId)||!isId(request.requestId)||!decisions.has(request.decision)||typeof request.expectedSnapshot!=='string'||!HASH.test(request.expectedSnapshot)||typeof evidenceDigest!=='string'||!HASH.test(evidenceDigest)||request.expectedEvidence!==evidenceDigest)throw Error('Invalid financial review request');
 if(typeof request.reason!=='string'||request.reason.trim().length<10||request.reason.length>1000||/[\u0000-\u001f\u007f-\u009f]/u.test(request.reason))throw Error('A clear review reason is required');
 const fingerprint=fingerprintReconciliationSnapshot(snapshot);
 if(fingerprint!==request.expectedSnapshot)throw Error('Reconciliation snapshot changed');
 const record=snapshot.records.find(row=>row.recordId===request.recordId);
 if(!record)throw Error('Record unavailable');
 if(request.decision==='acknowledged'&&record.disposition!=='recorded_paid_match')throw Error('Unresolved discrepancy requires investigation or evidence');
 if(!Array.isArray(priorEvents)||priorEvents.length>10000||priorEvents.some(event=>!isId(event?.requestId)||!isId(event?.recordId)))throw Error('Invalid audit history');
 if(priorEvents.some(event=>event.requestId===request.requestId))throw Error('Duplicate review request');
 if(priorEvents.some(event=>event.recordId===record.recordId&&event.snapshotFingerprint===fingerprint&&event.evidenceDigest===evidenceDigest&&event.decision==='acknowledged'))throw Error('Snapshot already acknowledged');
 if(typeof now!=='string'||!Number.isFinite(Date.parse(now))||new Date(now).toISOString()!==now)throw Error('Trusted UTC event time required');
 return Object.freeze({requestId:request.requestId,recordId:record.recordId,actorId:actor.id,decision:request.decision,reason:request.reason.trim(),disposition:record.disposition,snapshotFingerprint:fingerprint,evidenceDigest,createdAt:now,paymentStatusChanged:false,entitlementGranted:false});
}
