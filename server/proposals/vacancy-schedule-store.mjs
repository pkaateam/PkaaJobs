// Inactive schedule configuration. Configuration never grants execution authority.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {validateDailySchedule} from './vacancy-daily-schedule-policy.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function validateScheduleChange(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='confirmation,enabled,eventId,expectedRevision,sourceId,utcMinute'||v.confirmation!==true||!id(v.eventId)||!(v.expectedRevision===null||id(v.expectedRevision)))throw Error('Invalid schedule change');
 validateDailySchedule({sourceId:v.sourceId,enabled:v.enabled,utcMinute:v.utcMinute});
 if(v.eventId===v.expectedRevision||v.expectedRevision===null&&v.enabled)throw Error('Initial schedule must be disabled');
 return {...v};
}
export function createVacancyScheduleStore({enabled=false,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 if([connect,verifyCredential,verifyPermission,now].some(f=>typeof f!=='function'))throw Error('Trusted schedule dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Schedule configuration unavailable');
  const v=validateScheduleChange(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   await db.query('lock table private.vacancy_import_sources in share mode');
   await db.query('lock table private.vacancy_import_feed_configs in share mode');
   await db.query('lock table private.vacancy_sync_schedules in share row exclusive mode');
   const found=await db.query('select s.source_id,s.origin,s.permission_reference,s.permission_through::text,s.import_allowed,f.feed_url,f.retrieval_allowed from private.vacancy_import_sources s join private.vacancy_import_feed_configs f using(source_id) where s.source_id=$1',[v.sourceId]),s=found?.rows?.[0];
   if(found?.rows?.length!==1||s.source_id!==v.sourceId)throw Error('Unknown feed source');
   const existing=await db.query('select revision,enabled,utc_minute from private.vacancy_sync_schedules where source_id=$1 for update',[v.sourceId]);
   if(!Array.isArray(existing?.rows)||existing.rows.length>1)throw Error('Invalid schedule');
   const old=existing.rows[0]??null;
   if(old===null?v.expectedRevision!==null:!id(old.revision)||old.revision!==v.expectedRevision||typeof old.enabled!=='boolean'||!Number.isInteger(old.utc_minute)||old.utc_minute<0||old.utc_minute>=1440||old.enabled===v.enabled&&old.utc_minute===v.utcMinute)throw Error('Stale or unchanged schedule');
   if(v.enabled){
    const asOf=new Date(now()).toISOString().slice(0,10);
    if(s.import_allowed!==true||s.retrieval_allowed!==true||!day(s.permission_through)||s.permission_through<asOf||await verifyPermission({sourceId:v.sourceId,origin:s.origin,feedUrl:s.feed_url,permissionReference:s.permission_reference,permissionThrough:s.permission_through,asOf})!==true||s.permission_through<new Date(now()).toISOString().slice(0,10))throw Error('Permission unconfirmed');
   }
   const q=old===null?
    await db.query('insert into private.vacancy_sync_schedules(source_id,revision,enabled,utc_minute) values($1,$2::uuid,$3,$4) returning source_id,revision,enabled,utc_minute',[v.sourceId,v.eventId,v.enabled,v.utcMinute]):
    await db.query('update private.vacancy_sync_schedules set revision=$2::uuid,enabled=$3,utc_minute=$4,updated_at=now() where source_id=$1 and revision=$5::uuid returning source_id,revision,enabled,utc_minute',[v.sourceId,v.eventId,v.enabled,v.utcMinute,v.expectedRevision]);
   const saved=q?.rows?.[0];
   if(q?.rows?.length!==1||saved.source_id!==v.sourceId||saved.revision!==v.eventId||saved.enabled!==v.enabled||saved.utc_minute!==v.utcMinute)throw Error('Unconfirmed schedule');
   const audit=await db.query('insert into private.vacancy_sync_schedule_events(event_id,source_id,actor_id,prior_revision,prior_enabled,prior_utc_minute,next_enabled,next_utc_minute) values($1::uuid,$2,$3::uuid,$4::uuid,$5,$6,$7,$8) returning event_id',[v.eventId,v.sourceId,actorId,old?.revision??null,old?.enabled??null,old?.utc_minute??null,v.enabled,v.utcMinute]);
   if(audit?.rows?.length!==1||audit.rows[0].event_id!==v.eventId)throw Error('Unconfirmed schedule audit');
   return {sourceId:v.sourceId,revision:v.eventId,enabled:v.enabled,utcMinute:v.utcMinute,status:'recorded',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
