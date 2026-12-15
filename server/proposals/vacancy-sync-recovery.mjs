// Disabled explicit reconciliation of a committed feed batch. No retry, fetch or override.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
export function validateSyncRecovery(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='batchId,confirmation,sourceId'||!id(input.batchId)||typeof input.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(input.sourceId)||input.confirmation!==true)throw Error('Invalid recovery');
 return input;
}
export function createVacancySyncRecovery({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Recovery unavailable');validateSyncRecovery(input);
  const {batchId,sourceId}=input,client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   // Consistent order with batch writers and journal transitions. No outbound work.
   await db.query('lock table private.vacancy_import_batches in share mode');
   const a=await db.query('select batch_id,source_id,actor_id,state from private.vacancy_sync_attempts where batch_id=$1::uuid and source_id=$2 and actor_id=$3::uuid for update',[batchId,sourceId,actorId]);
   if(!Array.isArray(a?.rows)||a.rows.length>1)throw Error('Invalid attempt');
   const base={batchId,sourceId,retryAuthorized:false,publicationEnabled:false};
   if(!a.rows.length)return {...base,status:'not-observed',reservationResolved:false};
   const attempt=a.rows[0];
   if(attempt.batch_id!==batchId||attempt.source_id!==sourceId||attempt.actor_id!==actorId||!['reserved','uncertain','recorded','empty'].includes(attempt.state))throw Error('Invalid attempt');
   const b=await db.query('select batch_id,actor_id,feed_source_id,expected_rows from private.vacancy_import_batches where batch_id=$1::uuid',[batchId]);
   if(!Array.isArray(b?.rows)||b.rows.length>1)throw Error('Invalid batch');
   if(!b.rows.length){
    // Only a durable terminal empty state proves the earlier operation completed empty.
    if(attempt.state==='empty')return {...base,status:'empty',reservationResolved:true};
    if(attempt.state==='recorded')throw Error('Missing committed batch');
    return {...base,status:'unresolved',reservationResolved:false};
   }
   const batch=b.rows[0];
   if(attempt.state==='empty'||batch.batch_id!==batchId||batch.actor_id!==actorId||batch.feed_source_id!==sourceId||!Number.isInteger(batch.expected_rows)||batch.expected_rows<1||batch.expected_rows>200)throw Error('Invalid batch');
   const r=await db.query('select row_index,outcome,source_id from private.vacancy_import_review_rows where batch_id=$1::uuid order by row_index',[batchId]);
   if(!Array.isArray(r?.rows)||r.rows.length!==batch.expected_rows)throw Error('Incomplete batch');
   const counts=Object.fromEntries(outcomes.map(k=>[k,0]));
   for(const [i,row] of r.rows.entries()){
    if(row.row_index!==i||!outcomes.includes(row.outcome)||(row.outcome==='rejected'?row.source_id!==null:row.source_id!==sourceId))throw Error('Invalid row');
    counts[row.outcome]++;
   }
   if(attempt.state!=='recorded'){
    const q=await db.query("update private.vacancy_sync_attempts set state='recorded',finished_at=now() where batch_id=$1::uuid and source_id=$2 and actor_id=$3::uuid and state in ('reserved','uncertain') returning batch_id,source_id,state",[batchId,sourceId,actorId]);
    if(q?.rows?.length!==1||q.rows[0].batch_id!==batchId||q.rows[0].source_id!==sourceId||q.rows[0].state!=='recorded')throw Error('Unconfirmed recovery');
   }
   return {...base,status:'recorded',reservationResolved:true,counts};
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
