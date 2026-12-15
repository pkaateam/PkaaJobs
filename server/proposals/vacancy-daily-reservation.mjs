// Internal inactive reservation adapter. No worker or execution authority.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {evaluateDailySchedule} from './vacancy-daily-schedule-policy.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function validateDailyReservation(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='batchId,confirmation,scheduleRevision,sourceId'||!id(v.batchId)||!id(v.scheduleRevision)||typeof v.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(v.sourceId)||v.confirmation!==true)throw Error('Invalid reservation');
 return {...v};
}
export function createVacancyDailyReservation({enabled=false,schedulerActorId=null,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 if([connect,verifyCredential,verifyPermission,now].some(f=>typeof f!=='function')||enabled===true&&!id(schedulerActorId))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId)||actorId!==schedulerActorId)throw Error('Reservation unavailable');
  const v=validateDailyReservation(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   // Shared lock order with manual journal and configuration writers.
   for(const q of ['lock table private.vacancy_import_batches in share mode','lock table private.vacancy_import_sources in share mode','lock table private.vacancy_import_feed_configs in share mode','lock table private.vacancy_sync_schedules in share mode','lock table private.vacancy_sync_attempts in share row exclusive mode','lock table private.vacancy_sync_daily_slots in share row exclusive mode'])await db.query(q);
   const q=await db.query('select s.source_id,s.origin,s.permission_reference,s.permission_through::text,s.import_allowed,f.feed_url,f.retrieval_allowed,c.revision,c.enabled,c.utc_minute from private.vacancy_import_sources s join private.vacancy_import_feed_configs f using(source_id) join private.vacancy_sync_schedules c using(source_id) where s.source_id=$1',[v.sourceId]),r=q?.rows?.[0];
   if(q?.rows?.length!==1||r.source_id!==v.sourceId||r.revision!==v.scheduleRevision||r.enabled!==true||r.import_allowed!==true||r.retrieval_allowed!==true)throw Error('Schedule unavailable');
   const before=new Date(now()).toISOString().slice(0,10);
   if(typeof r.permission_through!=='string'||r.permission_through<before||await verifyPermission({sourceId:v.sourceId,origin:r.origin,feedUrl:r.feed_url,permissionReference:r.permission_reference,permissionThrough:r.permission_through,asOf:before})!==true)throw Error('Permission unconfirmed');
   const o=await db.query("select exists(select 1 from private.vacancy_sync_attempts where source_id=$1 and state in ('reserved','uncertain')) as unresolved,(select to_char(max(started_at) at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') from private.vacancy_sync_attempts where source_id=$1) as last_started_at",[v.sourceId]);
   if(o?.rows?.length!==1)throw Error('Observation unavailable');
   const asOf=new Date(now()).toISOString();if(asOf.slice(0,10)!==before)throw Error('Permission date changed');
   const p=evaluateDailySchedule({schedule:{sourceId:v.sourceId,enabled:r.enabled,utcMinute:r.utc_minute},source:{sourceId:v.sourceId,importAllowed:r.import_allowed,retrievalAllowed:r.retrieval_allowed,permissionThrough:r.permission_through,permissionVerified:true},observation:{sourceId:v.sourceId,observedAt:asOf,unresolved:o.rows[0].unresolved,lastStartedAt:o.rows[0].last_started_at},asOf});
   if(!p.eligibleForReservationReview)throw Error('Reservation ineligible');
   const saved=await db.query("insert into private.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) select $1::uuid,$2,$3::uuid,$4::timestamptz where not exists(select 1 from private.vacancy_import_batches where batch_id=$1::uuid) returning batch_id,source_id,state",[v.batchId,v.sourceId,actorId,asOf]),a=saved?.rows?.[0];
   if(saved?.rows?.length!==1||a.batch_id!==v.batchId||a.source_id!==v.sourceId||a.state!=='reserved')throw Error('Unconfirmed attempt');
   const slot=await db.query('insert into private.vacancy_sync_daily_slots(source_id,slot_date,batch_id,schedule_revision,attempt_started_at) values($1,$2::date,$3::uuid,$4::uuid,$5::timestamptz) returning source_id,slot_date::text,batch_id,schedule_revision',[v.sourceId,p.slotDate,v.batchId,v.scheduleRevision,asOf]),s=slot?.rows?.[0];
   if(slot?.rows?.length!==1||s.source_id!==v.sourceId||s.slot_date!==p.slotDate||s.batch_id!==v.batchId||s.schedule_revision!==v.scheduleRevision)throw Error('Unconfirmed slot');
   return {batchId:v.batchId,sourceId:v.sourceId,scheduleRevision:v.scheduleRevision,slotDate:p.slotDate,state:'reserved',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
