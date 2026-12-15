// Read-only manual import recovery; no retry authorization or public writes.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
export function createVacancyBatchReceipt({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true)throw Error('Recovery unavailable');
  if(!id(actorId)||!id(input?.batchId)||Object.keys(input).join(',')!=='batchId')throw Error('Invalid receipt request');
  const {batchId}=input,client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    await db.query('lock table private.vacancy_import_batches in share mode');
    const b=await db.query('select batch_id,expected_rows from private.vacancy_import_batches where batch_id=$1::uuid and actor_id=$2::uuid and feed_source_id is null',[batchId,actorId]);
    if(!Array.isArray(b?.rows)||b.rows.length>1)throw Error('Receipt unavailable');
    const base={batchId,retryAuthorized:false,publicationEnabled:false};
    if(!b.rows.length)return {...base,status:'not-observed',persisted:false};
    const row=b.rows[0];if(row.batch_id!==batchId||!Number.isInteger(row.expected_rows)||row.expected_rows<1||row.expected_rows>200)throw Error('Invalid receipt');
    const r=await db.query('select row_index,outcome from private.vacancy_import_review_rows where batch_id=$1::uuid order by row_index',[batchId]);
    if(!Array.isArray(r?.rows)||r.rows.length!==row.expected_rows)throw Error('Incomplete receipt');
    const counts=Object.fromEntries(outcomes.map(k=>[k,0]));
    for(const [i,x] of r.rows.entries()){if(x.row_index!==i||!outcomes.includes(x.outcome))throw Error('Invalid receipt row');counts[x.outcome]++;}
    return {...base,status:'recorded',persisted:true,counts};
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
