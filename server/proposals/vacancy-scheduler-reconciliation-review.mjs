// Review-only audit; does not release admission or mutate execution records.
import {createHash} from 'node:crypto';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {inspectInvocationInTransaction,validateInvocationEvidenceRequest} from './vacancy-scheduler-reconciliation.mjs';
import {createWorkerBindingStore} from './vacancy-scheduler-worker-binding.mjs';
import {createWorkerTerminationVerifier} from './vacancy-scheduler-termination.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const flags=['reconciliationAuthorized','admissionReleaseAuthorized','executionAuthorized','retryAuthorized','publicationEnabled'];
export function validateReconciliationReview(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='confirmation,invocationId,reviewId,startedAt'||v.confirmation!==true||!id(v.reviewId))throw Error('Invalid reconciliation review');
 return {...validateInvocationEvidenceRequest({invocationId:v.invocationId,startedAt:v.startedAt}),reviewId:v.reviewId};
}
export function prepareReconciliationAudit(evidence,termination,input,reviewedAt){
 const ref=validateReconciliationReview(input);
 if(!stamp(reviewedAt)||evidence?.invocationId!==ref.invocationId||evidence.startedAt!==ref.startedAt||evidence.scope!=='private-scheduler-reconciliation-evidence'||evidence.admissionHeld!==true||!['running','unconfirmed'].includes(evidence.state)||evidence.everyObservedIntentTerminal!==true||flags.some(k=>evidence[k]!==false)||!Array.isArray(evidence.records)||!Number.isInteger(evidence.maxSources)||evidence.maxSources<1||evidence.maxSources>5||evidence.records.length<1||evidence.records.length>evidence.maxSources)throw Error('Unconfirmed execution evidence');
 if(termination?.invocationId!==ref.invocationId||termination.startedAt!==ref.startedAt||!id(termination.evidenceId)||termination.workerTerminationVerified!==true||flags.some(k=>termination[k]!==false)||!stamp(termination.terminatedAt)||!stamp(termination.observedAt)||termination.terminatedAt<ref.startedAt||termination.observedAt<termination.terminatedAt||reviewedAt<termination.observedAt||Date.parse(reviewedAt)-Date.parse(termination.observedAt)>60000)throw Error('Unconfirmed termination evidence');
 const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
 const sources=new Set(),batches=new Set();
 const records=evidence.records.map((r,i)=>{
  if(r?.ordinal!==i||!id(r.batchId)||!id(r.scheduleRevision)||typeof r.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(r.sourceId)||!stamp(r.plannedAt)||r.plannedAt<ref.startedAt||r.plannedAt>termination.terminatedAt||r.slotDate!==r.plannedAt.slice(0,10)||r.dailySlotConsumed!==true||!['recorded','empty'].includes(r.status))throw Error('Unresolved dispatch evidence');
  if(sources.has(r.sourceId)||batches.has(r.batchId)||r.slotDate!==ref.startedAt.slice(0,10)||i>0&&r.plannedAt<evidence.records[i-1].plannedAt)throw Error('Conflicting dispatch evidence');
  sources.add(r.sourceId);batches.add(r.batchId);
  let counts=null;
  if(r.status==='empty'){if(r.counts!==null)throw Error('Unexpected empty outcome counts');}
  else{
   if(!r.counts||typeof r.counts!=='object'||Array.isArray(r.counts)||Object.keys(r.counts).length!==outcomes.length||outcomes.some(k=>!Object.hasOwn(r.counts,k)||!Number.isInteger(r.counts[k])||r.counts[k]<0||r.counts[k]>200))throw Error('Invalid recorded outcome counts');
   const total=outcomes.reduce((n,k)=>n+r.counts[k],0);if(total<1||total>200)throw Error('Invalid recorded outcome total');
   // Hash a fixed order, independent of object key insertion order.
   counts=outcomes.map(k=>r.counts[k]);
  }
  return [r.ordinal,r.batchId,r.sourceId,r.scheduleRevision,r.slotDate,r.plannedAt,r.status,counts];
 });
 const recordedCount=records.filter(r=>r[6]==='recorded').length,emptyCount=records.length-recordedCount;
 const evidenceDigest=createHash('sha256').update(JSON.stringify(['PkaaJobs:reconciliation-review:v1',ref.invocationId,ref.startedAt,termination.evidenceId,termination.terminatedAt,termination.observedAt,evidence.state,evidence.maxSources,records])).digest('hex');
 return {...ref,evidenceId:termination.evidenceId,terminatedAt:termination.terminatedAt,observedAt:termination.observedAt,reviewedAt,evidenceDigest,recordedCount,emptyCount};
}
export function createReconciliationReview({enabled=false,reviewerId=null,schedulerActorId=null,supervisorId=null,publicKey=null,loadAttestation,connect,verifyCredential,now=Date.now}={}){
 if(typeof enabled!=='boolean'||[loadAttestation,connect,verifyCredential,now].some(f=>typeof f!=='function')||enabled&&(!id(reviewerId)||!id(schedulerActorId)||reviewerId===schedulerActorId))throw Error('Independent review configuration required');
 const bindings=createWorkerBindingStore({enabled,schedulerActorId,supervisorId,connect,verifyCredential,now});
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(!enabled||actorId!==reviewerId||!id(actorId))throw Error('Reconciliation review unavailable');
  const v=validateReconciliationReview(input),ref={invocationId:v.invocationId,startedAt:v.startedAt};
  let bound=null;
  const verifyTermination=createWorkerTerminationVerifier({enabled,supervisorId,publicKey,now,loadAttestation,loadWorkerBinding:async r=>{bound=await bindings.load(credential,actorId,r);return bound;}});
  const termination=await verifyTermination(ref);
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    await db.query('lock table private.vacancy_scheduler_invocations in share mode');
    await db.query('lock table private.vacancy_scheduler_worker_bindings in share mode');
    const b=await db.query('select worker_run_id,supervisor_id from private.vacancy_scheduler_worker_bindings where invocation_id=$1::uuid and started_at=$2::timestamptz',[ref.invocationId,ref.startedAt]);
    if(b?.rows?.length!==1||!bound||b.rows[0].worker_run_id!==bound.workerRunId||b.rows[0].supervisor_id!==bound.supervisorId)throw Error('Worker binding changed');
    const evidence=await inspectInvocationInTransaction(db,ref);
    const a=prepareReconciliationAudit(evidence,termination,input,new Date(now()).toISOString());
    const q=await db.query('insert into private.vacancy_scheduler_reconciliation_reviews(review_id,invocation_id,started_at,reviewer_id,evidence_id,terminated_at,observed_at,reviewed_at,evidence_digest,recorded_count,empty_count) values($1::uuid,$2::uuid,$3::timestamptz,$4::uuid,$5::uuid,$6::timestamptz,$7::timestamptz,$8::timestamptz,$9,$10,$11) returning review_id,invocation_id,evidence_id,evidence_digest',[a.reviewId,a.invocationId,a.startedAt,actorId,a.evidenceId,a.terminatedAt,a.observedAt,a.reviewedAt,a.evidenceDigest,a.recordedCount,a.emptyCount]);
    const r=q?.rows?.[0];
    if(q?.rows?.length!==1||r.review_id!==a.reviewId||r.invocation_id!==a.invocationId||r.evidence_id!==a.evidenceId||r.evidence_digest!==a.evidenceDigest)throw Error('Review commit unconfirmed');
    return {reviewId:a.reviewId,invocationId:a.invocationId,startedAt:a.startedAt,status:'review-recorded',admissionHeld:true,workerTerminationVerified:true,...Object.fromEntries(flags.map(k=>[k,false]))};
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
