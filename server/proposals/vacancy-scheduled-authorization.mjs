// Internal review-only pre-retrieval check. Not a reusable execution token.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {validateDailyReservation} from './vacancy-daily-reservation.mjs';
import {feedURL} from './vacancy-feed-reader.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function validateScheduledReference(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='batchId,scheduleRevision,slotDate,sourceId'||!day(v.slotDate))throw Error('Invalid scheduled reference');
 const {slotDate,...rest}=v;validateDailyReservation({...rest,confirmation:true});return {...rest,slotDate};
}
// Internal helper: caller owns a live verified transaction. Existing locks may be stronger.
export async function verifyScheduledReservationInTransaction(db,actorId,input,{expectedSource=null,verifyPermission,now=Date.now,writeAttempt=false}={}){
 const v=validateScheduledReference(input);
 if(!id(actorId)||typeof verifyPermission!=='function'||v.slotDate!==new Date(now()).toISOString().slice(0,10))throw Error('Scheduled authorization unavailable');
 // Match reservation and journal lock order. No feed fetch under locks.
 for(const q of ['lock table private.vacancy_import_batches in share mode','lock table private.vacancy_import_sources in share mode','lock table private.vacancy_import_feed_configs in share mode','lock table private.vacancy_sync_schedules in share mode','lock table private.vacancy_sync_attempts in '+(writeAttempt===true?'share row exclusive':'share')+' mode','lock table private.vacancy_sync_daily_slots in share mode'])await db.query(q);
 const q=await db.query("select d.source_id,d.batch_id,d.schedule_revision,d.slot_date::text,a.actor_id,a.state,to_char(a.started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as started_at,c.revision,c.enabled,c.utc_minute,s.origin,s.permission_reference,s.permission_through::text,s.import_allowed,f.feed_url,f.retrieval_allowed,exists(select 1 from private.vacancy_import_batches b where b.batch_id=d.batch_id) as batch_exists from private.vacancy_sync_daily_slots d join private.vacancy_sync_attempts a on (a.batch_id,a.source_id,a.started_at)=(d.batch_id,d.source_id,d.attempt_started_at) join private.vacancy_sync_schedules c on c.source_id=d.source_id join private.vacancy_import_sources s on s.source_id=d.source_id join private.vacancy_import_feed_configs f on f.source_id=d.source_id where d.source_id=$1 and d.batch_id=$2::uuid and d.schedule_revision=$3::uuid and d.slot_date=$4::date and a.actor_id=$5::uuid",[v.sourceId,v.batchId,v.scheduleRevision,v.slotDate,actorId]);
 const r=q?.rows?.[0];
 if(q?.rows?.length!==1||r.source_id!==v.sourceId||r.batch_id!==v.batchId||r.schedule_revision!==v.scheduleRevision||r.slot_date!==v.slotDate||r.actor_id!==actorId||r.state!=='reserved'||r.revision!==v.scheduleRevision||r.enabled!==true||r.import_allowed!==true||r.retrieval_allowed!==true||r.batch_exists!==false||!Number.isInteger(r.utc_minute)||r.utc_minute<0||r.utc_minute>=1440||!day(r.permission_through)||r.permission_through<v.slotDate||!instant(r.started_at))throw Error('Reservation no longer eligible');
 // When bound to a resolved feed, compare the exact source snapshot again.
 if(expectedSource!==null&&(!expectedSource||expectedSource.sourceId!==v.sourceId||expectedSource.origin!==r.origin||expectedSource.feedUrl!==r.feed_url||expectedSource.permissionReference!==r.permission_reference||expectedSource.permissionThrough!==r.permission_through))throw Error('Feed evidence changed');
 const midnight=Date.parse(v.slotDate+'T00:00:00.000Z'),start=midnight+r.utc_minute*60000,end=Math.min(midnight+86400000,start+900000),started=Date.parse(r.started_at);
 const within=()=>started>=start&&started<end&&now()>=started&&now()<end;
 if(!within())throw Error('Reservation outside window');
 feedURL({origin:r.origin,feedUrl:r.feed_url});
 if(typeof r.permission_reference!=='string'||!r.permission_reference||await verifyPermission({sourceId:v.sourceId,origin:r.origin,feedUrl:r.feed_url,permissionReference:r.permission_reference,permissionThrough:r.permission_through,asOf:v.slotDate})!==true||!within())throw Error('Permission unconfirmed');
 return {start:started,end};
}
export function createScheduledRetrievalVerifier({enabled=false,schedulerActorId=null,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 if([connect,verifyCredential,verifyPermission,now].some(f=>typeof f!=='function')||enabled===true&&!id(schedulerActorId))throw Error('Trusted scheduler dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input,expectedSource=null)=>{
  if(enabled!==true||!id(actorId)||actorId!==schedulerActorId)throw Error('Scheduled retrieval unavailable');
  const v=validateScheduledReference(input);
  if(v.slotDate!==new Date(now()).toISOString().slice(0,10))throw Error('Stale slot');
  const client=await connect();let committed=false;
  try{
   const boundary=await run(client,credential,actorId,async db=>{
    return verifyScheduledReservationInTransaction(db,actorId,v,{expectedSource,verifyPermission,now});
   });committed=true;
   // No success if final live-session revalidation/commit consumed the window.
   if(now()<boundary.start||now()>=boundary.end)throw Error('Reservation window closed');
   return true;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
