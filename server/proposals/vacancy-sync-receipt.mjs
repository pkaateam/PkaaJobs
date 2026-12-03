// Review-only reconciliation. No automatic retries, feed fetch or public writes.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
export function createVacancySyncReceipt({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,input)=>{
  if(enabled!==true)throw Error('Reconciliation unavailable');
  if(!id(actorId)||!id(input?.batchId)||!source(input?.sourceId)||Object.keys(input).sort().join(',')!=='batchId,sourceId')throw Error('Invalid receipt request');
  const {batchId,sourceId}=input;
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // This conflicts with the batch writer's share row exclusive lock.
    // Absence means no committed matching batch at this observation only,
    // not authorization to retry or proof a remote fetch never happened.
    await db.query('lock table private.vacancy_import_batches in share mode');
    const b=await db.query('select batch_id,actor_id,feed_source_id,expected_rows,review_date::text from private.vacancy_import_batches where batch_id=$1::uuid',[batchId]);
    if(!Array.isArray(b?.rows)||b.rows.length>1)throw Error('Receipt unavailable');
    const base={batchId,sourceId,publicationEnabled:false,retryAuthorized:false};
    if(!b.rows.length)return {...base,status:'not-observed',persisted:false};
    const row=b.rows[0];
    if(row.batch_id!==batchId||row.actor_id!==actorId||row.feed_source_id!==sourceId||!Number.isInteger(row.expected_rows)||row.expected_rows<1||row.expected_rows>200)throw Error('Receipt unavailable');
    const r=await db.query('select row_index,outcome,source_id from private.vacancy_import_review_rows where batch_id=$1::uuid order by row_index',[batchId]);
    if(!Array.isArray(r?.rows)||r.rows.length!==row.expected_rows)throw Error('Incomplete receipt');
    const counts=Object.fromEntries(outcomes.map(k=>[k,0]));
    for(const [i,x] of r.rows.entries()){
     if(x.row_index!==i||!outcomes.includes(x.outcome)||(x.outcome==='rejected'?x.source_id!==null:x.source_id!==sourceId))throw Error('Invalid receipt rows');
     counts[x.outcome]++;
    }
    return {...base,status:'recorded',persisted:true,counts};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
