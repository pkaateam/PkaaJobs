// Internal, disabled-by-default scheduler tick. No timer, route, or credentials.
import {randomUUID} from 'node:crypto';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {createIntegratedScheduledVacancySync} from './vacancy-sync.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const capacity=v=>Number.isInteger(v)&&v>=1&&v<=5;
function windowAt(asOf,minute){const midnight=Date.parse(asOf.slice(0,10)+'T00:00:00.000Z'),start=midnight+minute*60000;return {start,end:Math.min(midnight+86400000,start+900000)};}
export function projectDispatchCandidates(rows,asOf,limit){
 if(!stamp(asOf)||!capacity(limit)||!Array.isArray(rows)||rows.length>limit)throw Error('Invalid candidate snapshot');
 let previous=null;
 return rows.map(r=>{
  if(!source(r?.source_id)||!id(r.revision)||!Number.isInteger(r.utc_minute)||r.utc_minute<0||r.utc_minute>1439||previous&&(r.utc_minute<previous.utc_minute||r.utc_minute===previous.utc_minute&&r.source_id<=previous.source_id))throw Error('Invalid candidate order');
  const {start,end}=windowAt(asOf,r.utc_minute);
  if(Date.parse(asOf)<start||Date.parse(asOf)>=end)throw Error('Candidate outside window');
  previous=r;return {sourceId:r.source_id,scheduleRevision:r.revision,windowEnd:new Date(end).toISOString()};
 });
}
export function createScheduledCandidateSelector({enabled=false,schedulerActorId=null,connect,verifyCredential,now=Date.now,maxPerTick=1}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function')||!capacity(maxPerTick)||enabled===true&&!id(schedulerActorId))throw Error('Trusted selector dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId)=>{
  if(enabled!==true||!id(actorId)||actorId!==schedulerActorId)throw Error('Candidate selection unavailable');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    const asOf=new Date(now()).toISOString(),today=asOf.slice(0,10),minute=Math.floor((Date.parse(asOf)-Date.parse(today+'T00:00:00.000Z'))/60000);
    // Advisory only: reservation independently verifies all permissions,
    // eligibility and exact current revision under locks.
    const q=await db.query("select c.source_id,c.revision,c.utc_minute from private.vacancy_sync_schedules c join private.vacancy_import_sources s using(source_id) join private.vacancy_import_feed_configs f using(source_id) where c.enabled and s.import_allowed and f.retrieval_allowed and s.permission_through >= $1::date and c.utc_minute <= $2 and c.utc_minute > $2-15 and not exists(select 1 from private.vacancy_sync_attempts a where a.source_id=c.source_id and (a.state in ('reserved','uncertain') or a.started_at >= ($1::date::timestamp at time zone 'UTC'))) and not exists(select 1 from private.vacancy_sync_daily_slots d where d.source_id=c.source_id and d.slot_date=$1::date) order by c.utc_minute,c.source_id collate \"C\" limit $3",[today,minute,maxPerTick]);
    return {asOf,candidates:projectDispatchCandidates(q?.rows,asOf,maxPerTick),executionAuthorized:false};
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
export function createScheduledDispatcher({enabled=false,schedulerActorId=null,maxPerTick=1,selectCandidates,execute,now=Date.now,newBatchId=randomUUID}={}){
 if([selectCandidates,execute,now,newBatchId].some(f=>typeof f!=='function')||!capacity(maxPerTick)||enabled===true&&!id(schedulerActorId))throw Error('Trusted dispatch dependencies required');
 let running=false;
 return async (credential,beforeExecute=null)=>{
  if(beforeExecute!==null&&typeof beforeExecute!=='function')throw Error('Invalid dispatch evidence writer');
  if(enabled!==true||running||typeof credential!=='string'||!credential||credential.length>16384)throw Error('Dispatch unavailable');
  running=true;
  try{
   const snapshot=await selectCandidates(credential,schedulerActorId);
   if(snapshot?.executionAuthorized!==false||!stamp(snapshot.asOf)||!Array.isArray(snapshot.candidates)||snapshot.candidates.length>maxPerTick||now()<Date.parse(snapshot.asOf)||now()-Date.parse(snapshot.asOf)>60000)throw Error('Invalid candidate snapshot');
   const seen=new Set(),batches=new Set();
   for(const c of snapshot.candidates){
    if(!source(c?.sourceId)||!id(c.scheduleRevision)||!stamp(c.windowEnd)||c.windowEnd.slice(0,10)!==snapshot.asOf.slice(0,10)&&Date.parse(c.windowEnd)!==Date.parse(snapshot.asOf.slice(0,10)+'T00:00:00.000Z')+86400000||Date.parse(c.windowEnd)<=Date.parse(snapshot.asOf)||Date.parse(c.windowEnd)-Date.parse(snapshot.asOf)>900000||seen.has(c.sourceId))throw Error('Invalid dispatch candidate');
    seen.add(c.sourceId);
   }
   // Validate all batch identities before any execution can commit. A faulty
   // identity generator must not discard evidence of an earlier successful job.
   const planned=snapshot.candidates.map(c=>{
    const batchId=newBatchId();if(!id(batchId)||batches.has(batchId))throw Error('Invalid batch identity');batches.add(batchId);
    return {c,batchId};
   });
   const records=[];let stopped=false;
   for(const [ordinal,{c,batchId}] of planned.entries()){
    if(now()>=Date.parse(c.windowEnd)||now()-Date.parse(snapshot.asOf)>60000||now()<Date.parse(snapshot.asOf)){stopped=true;break;}
    try{
     if(beforeExecute){
      const item={ordinal,batchId,sourceId:c.sourceId,scheduleRevision:c.scheduleRevision,slotDate:snapshot.asOf.slice(0,10)};
      if(await beforeExecute(item)!==true)throw Error('Dispatch intent unconfirmed');
      if(now()>=Date.parse(c.windowEnd)||now()-Date.parse(snapshot.asOf)>60000||now()<Date.parse(snapshot.asOf))throw Error('Dispatch window closed after intent');
     }
     const r=await execute(credential,schedulerActorId,{sourceId:c.sourceId,scheduleRevision:c.scheduleRevision,batchId,confirmation:true});
     if(r?.sourceId!==c.sourceId||r.scheduleRevision!==c.scheduleRevision||r.batchId!==batchId||r.slotDate!==snapshot.asOf.slice(0,10)||!['recorded','empty'].includes(r.status)||r.persisted!==(r.status==='recorded')||r.retryAuthorized!==false||r.publicationEnabled!==false)throw Error('Unconfirmed execution');
     records.push({sourceId:c.sourceId,batchId,status:r.status});
    }catch{records.push({sourceId:c.sourceId,batchId,status:'unconfirmed'});stopped=true;break;}
   }
   return {asOf:snapshot.asOf,records,stopped,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  }finally{running=false;}
 };
}
export function createIntegratedScheduledDispatcher({enabled=false,schedulerActorId=null,maxPerTick=1,connect,verifyCredential,verifyPermission,now=Date.now,resolveHost,transport}={}){
 const deps={enabled,schedulerActorId,connect,verifyCredential,verifyPermission,now};
 return createScheduledDispatcher({enabled,schedulerActorId,maxPerTick,now,selectCandidates:createScheduledCandidateSelector({...deps,maxPerTick}),execute:createIntegratedScheduledVacancySync({...deps,resolveHost,transport})});
}
