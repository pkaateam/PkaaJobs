// Read-only exact historical audit receipt. Absence is not retry permission.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {validateInvocationEvidenceRequest} from './vacancy-scheduler-reconciliation.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const reviewFlags=Object.freeze({reconciliationAuthorized:false,admissionReleaseAuthorized:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false});
export function validateReconciliationReceipt(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='invocationId,reviewId,startedAt'||!id(v.reviewId))throw Error('Invalid review receipt reference');
 return {...validateInvocationEvidenceRequest({invocationId:v.invocationId,startedAt:v.startedAt}),reviewId:v.reviewId};
}
export function projectReconciliationReceipt(row,input){
 const ref=validateReconciliationReceipt(input);
 if(row===null)return {...ref,status:'not-observed',historicalOnly:true,workerTerminationVerified:false,...reviewFlags};
 if(!row||row.invocationId!==ref.invocationId||row.startedAt!==ref.startedAt||row.reviewId!==ref.reviewId||!stamp(row.reviewedAt)||!stamp(row.terminatedAt)||!stamp(row.observedAt)||row.terminatedAt<ref.startedAt||row.observedAt<row.terminatedAt||row.reviewedAt<row.observedAt||Date.parse(row.reviewedAt)-Date.parse(row.observedAt)>60000||typeof row.evidenceDigest!=='string'||!/^[0-9a-f]{64}$/.test(row.evidenceDigest)||![row.recordedCount,row.emptyCount].every(n=>Number.isInteger(n)&&n>=0&&n<=5)||row.recordedCount+row.emptyCount<1||row.recordedCount+row.emptyCount>5)throw Error('Invalid historical audit');
 return {...ref,status:'review-recorded',reviewedAt:row.reviewedAt,terminatedAt:row.terminatedAt,observedAt:row.observedAt,evidenceDigest:row.evidenceDigest,recordedCount:row.recordedCount,emptyCount:row.emptyCount,historicalOnly:true,workerTerminationVerified:true,...reviewFlags};
}
export function createReconciliationReceipt({enabled=false,reviewerId=null,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function')||enabled===true&&!id(reviewerId))throw Error('Trusted receipt configuration required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||actorId!==reviewerId||!id(actorId))throw Error('Reconciliation receipt unavailable');
  const ref=validateReconciliationReceipt(input),client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    const q=await db.query("select invocation_id as \"invocationId\",review_id as \"reviewId\",to_char(started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\",to_char(terminated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"terminatedAt\",to_char(observed_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"observedAt\",to_char(reviewed_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"reviewedAt\",evidence_digest as \"evidenceDigest\",recorded_count as \"recordedCount\",empty_count as \"emptyCount\" from private.vacancy_scheduler_reconciliation_reviews where invocation_id=$1::uuid and started_at=$2::timestamptz and review_id=$3::uuid and reviewer_id=$4::uuid",[ref.invocationId,ref.startedAt,ref.reviewId,actorId]);
    if(!Array.isArray(q?.rows)||q.rows.length>1)throw Error('Audit receipt unavailable');
    return projectReconciliationReceipt(q.rows[0]??null,ref);
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
