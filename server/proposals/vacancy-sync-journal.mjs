// Durable, fail-closed source reservations. No scheduler or retry authorization.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const valid=v=>v&&id(v.batchId)&&typeof v.sourceId==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v.sourceId)&&v.confirmation===true&&Object.keys(v).sort().join(',')==='batchId,confirmation,sourceId';
export function createVacancySyncJournal({enabled=false,connect,verifyCredential,now=Date.now,authorizeEmpty=null}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function')||authorizeEmpty!==null&&typeof authorizeEmpty!=='function')throw Error('Trusted journal dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input,state)=>{
  if(enabled!==true||!id(actorId)||!valid(input)||!['reserved','uncertain','recorded','empty'].includes(state))throw Error('Journal unavailable');
  const {batchId,sourceId}=input,client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   // Match writer lock order. No network operation under these locks.
   await db.query('lock table private.vacancy_import_batches in share mode');
   let q;
   if(state==='reserved'){
    await db.query('lock table private.vacancy_import_sources in share mode');
    await db.query('lock table private.vacancy_import_feed_configs in share mode');
    const allowed=await db.query('select s.source_id from private.vacancy_import_sources s join private.vacancy_import_feed_configs f using(source_id) where s.source_id=$1 and s.import_allowed and f.retrieval_allowed and s.permission_through >= $2::date',[sourceId,new Date(now()).toISOString().slice(0,10)]);
    if(allowed?.rows?.length!==1||allowed.rows[0].source_id!==sourceId)throw Error('Source unavailable');
    q=await db.query("insert into private.vacancy_sync_attempts(batch_id,source_id,actor_id) select $1::uuid,$2,$3::uuid where not exists(select 1 from private.vacancy_import_batches where batch_id=$1::uuid) returning batch_id,source_id,state",[batchId,sourceId,actorId]);
   }else{
    if(state==='recorded'||state==='empty'){
     const b=await db.query('select batch_id,actor_id,feed_source_id from private.vacancy_import_batches where batch_id=$1::uuid',[batchId]);
     if(!Array.isArray(b?.rows)||state==='empty'&&b.rows.length!==0||state==='recorded'&&(b.rows.length!==1||b.rows[0].batch_id!==batchId||b.rows[0].actor_id!==actorId||b.rows[0].feed_source_id!==sourceId))throw Error('Unconfirmed batch state');
    }
    if(state==='empty'&&authorizeEmpty!==null&&await authorizeEmpty(db,actorId,input)!==true)throw Error('Empty journal authorization unconfirmed');
    q=await db.query("update private.vacancy_sync_attempts set state=$4,finished_at=case when $4 in ('recorded','empty') then now() else null end where batch_id=$1::uuid and source_id=$2 and actor_id=$3::uuid and state='reserved' returning batch_id,source_id,state",[batchId,sourceId,actorId,state]);
   }
   if(state==='recorded'&&q?.rows?.length===0)q=await db.query("select batch_id,source_id,state from private.vacancy_sync_attempts where batch_id=$1::uuid and source_id=$2 and actor_id=$3::uuid and state='recorded'",[batchId,sourceId,actorId]);
   if(q?.rows?.length!==1||q.rows[0].batch_id!==batchId||q.rows[0].source_id!==sourceId||q.rows[0].state!==state)throw Error('Journal state unconfirmed');
   return {batchId,sourceId,state};
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
export function withVacancySyncJournal({enabled=false,journal,synchronize}={}){
 if([journal,synchronize].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId)||!valid(input))throw Error('Synchronization unavailable');
  const check=(r,state)=>{if(r?.batchId!==input.batchId||r.sourceId!==input.sourceId||r.state!==state)throw Error('Unconfirmed journal');};
  // A failed or ambiguous reservation must never result in a fetch.
  check(await journal(credential,actorId,input,'reserved'),'reserved');
  try{
   const r=await synchronize(credential,actorId,input);
   if(r?.batchId!==input.batchId||r.sourceId!==input.sourceId||r.publicationEnabled!==false||!['recorded','empty'].includes(r.status)||r.persisted!==(r.status==='recorded'))throw Error('Unconfirmed synchronization');
   check(await journal(credential,actorId,input,r.status),r.status);
   return r;
  }catch(e){
   // If this fails, the existing reservation still blocks another execution.
   // No claim that the batch failed or that no remote request occurred.
   try{await journal(credential,actorId,input,'uncertain');}catch{}
   throw e;
  }
 };
}
