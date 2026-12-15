// Explicit review-only reconciliation of exact scheduled slots. Never fetch or retry.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {validateScheduledReference} from './vacancy-scheduled-authorization.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
export function validateScheduledRecovery(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||input.confirmation!==true)throw Error('Invalid recovery');
 const {confirmation,...ref}=input;return {...validateScheduledReference(ref),confirmation:true};
}
export function createScheduledRecovery({enabled=false,schedulerActorId=null,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function')||enabled===true&&!id(schedulerActorId))throw Error('Trusted recovery dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  // Until a separately audited cross-actor capability exists, only the
  // configured scheduler's live administrator identity can reconcile its work.
  if(enabled!==true||!id(actorId)||actorId!==schedulerActorId)throw Error('Scheduled recovery unavailable');
  const {confirmation,...v}=validateScheduledRecovery(input),client=await connect();let committed=false;
  const base={...v,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Serialize with batch writers before locking the exact attempt row.
    await db.query('lock table private.vacancy_import_batches in share mode');
    const a=await db.query('select d.source_id,d.batch_id,d.schedule_revision,d.slot_date::text,a.actor_id,a.state from private.vacancy_sync_daily_slots d join private.vacancy_sync_attempts a on (a.batch_id,a.source_id,a.started_at)=(d.batch_id,d.source_id,d.attempt_started_at) where d.source_id=$1 and d.batch_id=$2::uuid and d.schedule_revision=$3::uuid and d.slot_date=$4::date and a.actor_id=$5::uuid for update of a',[v.sourceId,v.batchId,v.scheduleRevision,v.slotDate,actorId]);
    if(!Array.isArray(a?.rows)||a.rows.length>1)throw Error('Invalid slot');
    if(!a.rows.length)return {...base,status:'not-observed',reservationResolved:false,dailySlotConsumed:null};
    const attempt=a.rows[0];
    if(attempt.source_id!==v.sourceId||attempt.batch_id!==v.batchId||attempt.schedule_revision!==v.scheduleRevision||attempt.slot_date!==v.slotDate||attempt.actor_id!==actorId||!['reserved','uncertain','recorded','empty'].includes(attempt.state))throw Error('Invalid slot evidence');
    const observed={...base,dailySlotConsumed:true};
    const b=await db.query('select batch_id,actor_id,feed_source_id,expected_rows from private.vacancy_import_batches where batch_id=$1::uuid',[v.batchId]);
    if(!Array.isArray(b?.rows)||b.rows.length>1)throw Error('Invalid batch');
    if(!b.rows.length){
     if(attempt.state==='recorded')throw Error('Missing committed batch');
     return {...observed,status:attempt.state==='empty'?'empty':'unresolved',reservationResolved:attempt.state==='empty'};
    }
    const batch=b.rows[0];
    if(attempt.state==='empty'||batch.batch_id!==v.batchId||batch.actor_id!==actorId||batch.feed_source_id!==v.sourceId||!Number.isInteger(batch.expected_rows)||batch.expected_rows<1||batch.expected_rows>200)throw Error('Invalid committed batch');
    const r=await db.query('select row_index,outcome,source_id from private.vacancy_import_review_rows where batch_id=$1::uuid order by row_index',[v.batchId]);
    if(!Array.isArray(r?.rows)||r.rows.length!==batch.expected_rows)throw Error('Incomplete batch');
    const counts=Object.fromEntries(outcomes.map(k=>[k,0]));
    for(const [i,row] of r.rows.entries()){
     if(row.row_index!==i||!outcomes.includes(row.outcome)||(row.outcome==='rejected'?row.source_id!==null:row.source_id!==v.sourceId))throw Error('Invalid committed row');
     counts[row.outcome]++;
    }
    if(attempt.state!=='recorded'){
     const q=await db.query("update private.vacancy_sync_attempts set state='recorded',finished_at=greatest(now(),started_at) where batch_id=$1::uuid and source_id=$2 and actor_id=$3::uuid and state in ('reserved','uncertain') returning batch_id,source_id,state",[v.batchId,v.sourceId,actorId]);
     if(q?.rows?.length!==1||q.rows[0].batch_id!==v.batchId||q.rows[0].source_id!==v.sourceId||q.rows[0].state!=='recorded')throw Error('Unconfirmed reconciliation');
    }
    return {...observed,status:'recorded',reservationResolved:true,counts};
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
