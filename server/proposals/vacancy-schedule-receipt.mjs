// Historical schedule change receipts, never current configuration or execution authority.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {validateScheduleChange} from './vacancy-schedule-store.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
export function validateScheduleReceipt(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='enabled,eventId,expectedRevision,sourceId,utcMinute')throw Error('Invalid receipt reference');
 const {confirmation,...ref}=validateScheduleChange({...v,confirmation:true});return ref;
}
export function projectScheduleReceipt(rows,input){
 const f=validateScheduleReceipt(input),base={...f,scope:'own-schedule-change-receipt',historicalOnly:true,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
 if(!Array.isArray(rows)||rows.length>1)throw Error('Invalid receipt result');
 if(!rows.length)return {...base,status:'not-observed'};
 const r=rows[0];
 if(!r||!Object.keys(f).every(k=>Object.hasOwn(r,k)&&r[k]===f[k])||!instant(r.createdAt))throw Error('Receipt mismatch');
 return {...base,status:'recorded',createdAt:r.createdAt};
}
export function createVacancyScheduleReceipt({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted receipt dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Schedule receipt unavailable');
  const f=validateScheduleReceipt(input),client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Wait for a concurrent schedule writer. Absence is never proof of nonexecution.
    await db.query('lock table private.vacancy_sync_schedules in share mode');
    const q=await db.query("select source_id as \"sourceId\",event_id as \"eventId\",prior_revision as \"expectedRevision\",next_enabled as enabled,next_utc_minute as \"utcMinute\",to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"createdAt\" from private.vacancy_sync_schedule_events where actor_id=$1::uuid and source_id=$2 and event_id=$3::uuid",[actorId,f.sourceId,f.eventId]);
    return projectScheduleReceipt(q?.rows,f);
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
