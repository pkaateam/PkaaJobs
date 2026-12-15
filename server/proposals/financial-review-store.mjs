// Review-only persistence adapter. No deployed database connection.
// The trusted evidence loader must bind complete authoritative evidence to the
// current transaction and lock all relevant records against concurrent changes.
import {prepareFinancialReviewEvent} from './financial-review-audit.mjs';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createFinancialReviewStore({enabled=false,connect,verifyCredential,loadEvidence,now=Date.now}={}){
 if([connect,verifyCredential,loadEvidence,now].some(fn=>typeof fn!=='function'))throw Error('Trusted financial review dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function recordReview(credential,actorId,request){
  if(enabled!==true)throw Error('Financial review persistence unavailable');
  if(!id(actorId)||!id(request?.requestId)||!id(request?.recordId))throw Error('Invalid review identity');
  const client=await connect();
  let successful=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    // Serialize review events within this adapter; uniqueness constraints
    // also guard duplicate writes across concurrent transactions.
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['pkaajobs:financial-review:'+request.recordId]);
    const evidence=await loadEvidence(db,request.recordId);
    if(evidence?.complete!==true)throw Error('Evidence scope unconfirmed');
    const prior=await db.query('select request_id as "requestId",payment_id as "recordId",decision,snapshot_fingerprint as "snapshotFingerprint",evidence_digest as "evidenceDigest" from private.business_financial_review_events where payment_id=$1::uuid or request_id=$2::uuid limit 10001',[request.recordId,request.requestId]);
    const event=prepareFinancialReviewEvent({actor:{id:actorId,verified:true,active:true,role:'admin'},request,snapshot:evidence.snapshot,evidenceDigest:evidence.evidenceDigest,priorEvents:prior.rows,now:new Date(now()).toISOString()});
    const inserted=await db.query('insert into private.business_financial_review_events(request_id,payment_id,actor_id,decision,reason,disposition,snapshot_fingerprint,evidence_digest,created_at) values($1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7,$8,$9::timestamptz) returning request_id,payment_id,actor_id',[event.requestId,event.recordId,event.actorId,event.decision,event.reason,event.disposition,event.snapshotFingerprint,event.evidenceDigest,event.createdAt]);
    const row=inserted?.rows?.[0];
    if(inserted?.rows?.length!==1||row.request_id!==event.requestId||row.payment_id!==event.recordId||row.actor_id!==event.actorId)throw Error('Review persistence unconfirmed');
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    return event;
   });
   successful=true;return result;
  }finally{
   // Conservatively discard every failed or poisoned connection.
   await client.release(!successful||isTransactionConnectionPoisoned(client));
  }
 };
}
