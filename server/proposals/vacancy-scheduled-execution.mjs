// Internal scheduled orchestration proposal. No timer, HTTP route or live worker.
// Only a fresh successful reservation in this invocation can reach synchronization.
// Never accept an old receipt from a caller or resume a reserved/uncertain attempt.
import {validateDailyReservation} from './vacancy-daily-reservation.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function createScheduledVacancyExecution({enabled=false,schedulerActorId=null,reserve,verifyBeforeRetrieval,synchronize,finalize,now=Date.now}={}){
 if([reserve,verifyBeforeRetrieval,synchronize,finalize,now].some(f=>typeof f!=='function')||enabled===true&&!id(schedulerActorId))throw Error('Trusted scheduled dependencies required');
 return async(credential,actorId,input)=>{
  if(enabled!==true||actorId!==schedulerActorId||!id(actorId)||typeof credential!=='string'||!credential||credential.length>16384)throw Error('Scheduled execution unavailable');
  const v=validateDailyReservation(input),today=new Date(now()).toISOString().slice(0,10);
  // The reservation is a durable record, not a reusable execution token.
  const r=await reserve(credential,actorId,v);
  if(r?.batchId!==v.batchId||r.sourceId!==v.sourceId||r.scheduleRevision!==v.scheduleRevision||r.state!=='reserved'||!day(r.slotDate)||r.slotDate!==today||r.executionAuthorized!==false||r.retryAuthorized!==false||r.publicationEnabled!==false)throw Error('Unconfirmed daily reservation');
  const manual={batchId:v.batchId,sourceId:v.sourceId,confirmation:true};
  const check=(result,state)=>{if(result?.batchId!==v.batchId||result.sourceId!==v.sourceId||result.state!==state)throw Error('Unconfirmed journal outcome');};
  try{
   // A separate trusted server adapter must revalidate the exact persisted
   // slot, live session, current schedule revision/window and permission.
   const ref={batchId:v.batchId,sourceId:v.sourceId,scheduleRevision:v.scheduleRevision,slotDate:r.slotDate};
   if(await verifyBeforeRetrieval(credential,actorId,ref)!==true||new Date(now()).toISOString().slice(0,10)!==r.slotDate)throw Error('Scheduled retrieval unconfirmed');
   const result=await synchronize(credential,actorId,manual,ref);
   if(result?.batchId!==v.batchId||result.sourceId!==v.sourceId||result.publicationEnabled!==false||!['recorded','empty'].includes(result.status)||result.persisted!==(result.status==='recorded'))throw Error('Unconfirmed synchronization');
   check(await finalize(credential,actorId,manual,result.status),result.status);
   return {...ref,status:result.status,persisted:result.persisted,retryAuthorized:false,publicationEnabled:false};
  }catch(error){
   // Preserve uncertainty even if the marker itself cannot be committed.
   // Never invoke retrieval a second time or clear the daily slot.
   try{await finalize(credential,actorId,manual,'uncertain');}catch{}
   throw error;
  }
 };
}
