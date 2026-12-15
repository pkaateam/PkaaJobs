// Own historical schedule changes. No execution or retry authorization.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {validateScheduleReceipt} from './vacancy-schedule-receipt.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const minute=v=>Number.isInteger(v)&&v>=0&&v<1440;
export function validateScheduleHistoryFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['sourceId','cursor','limit'].includes(k)))throw Error('Invalid history');
 const {sourceId=null,cursor=null,limit=25}=v;
 if(sourceId!==null&&!source(sourceId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).sort().join(',')!=='createdAt,eventId'||!instant(cursor.createdAt)||!id(cursor.eventId)))throw Error('Invalid history');
 return {sourceId,cursor,limit};
}
export function projectScheduleHistory(rows,input){
 const f=validateScheduleHistoryFilter(input);
 if(!Array.isArray(rows)||rows.length>f.limit+1)throw Error('Invalid history results');
 let prev=f.cursor;
 const events=rows.map(r=>{
  const ref=validateScheduleReceipt({sourceId:r?.sourceId,eventId:r?.eventId,expectedRevision:r?.expectedRevision,enabled:r?.enabled,utcMinute:r?.utcMinute});
  if(!instant(r.createdAt)||f.sourceId!==null&&ref.sourceId!==f.sourceId||prev&&(r.createdAt>prev.createdAt||r.createdAt===prev.createdAt&&ref.eventId>=prev.eventId))throw Error('Invalid ordering');
  if(ref.expectedRevision===null?(r.priorEnabled!==null||r.priorUtcMinute!==null):(typeof r.priorEnabled!=='boolean'||!minute(r.priorUtcMinute)||r.priorEnabled===ref.enabled&&r.priorUtcMinute===ref.utcMinute))throw Error('Invalid prior configuration');
  prev={createdAt:r.createdAt,eventId:ref.eventId};
  return {...ref,priorEnabled:r.priorEnabled,priorUtcMinute:r.priorUtcMinute,createdAt:r.createdAt};
 });
 const records=events.slice(0,f.limit),last=records.at(-1);
 return {scope:'own-schedule-configuration-history',historicalOnly:true,sourceId:f.sourceId,records,nextCursor:events.length>f.limit?{createdAt:last.createdAt,eventId:last.eventId}:null,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
}
export function createVacancyScheduleHistory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 const columns="source_id as \"sourceId\",event_id as \"eventId\",prior_revision as \"expectedRevision\",prior_enabled as \"priorEnabled\",prior_utc_minute as \"priorUtcMinute\",next_enabled as enabled,next_utc_minute as \"utcMinute\",to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"createdAt\"";
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('History unavailable');
  const f=validateScheduleHistoryFilter(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   const q=await db.query('select '+columns+' from private.vacancy_sync_schedule_events where actor_id=$1::uuid and ($2::text is null or source_id=$2) and ($3::timestamptz is null or (created_at,event_id)<($3::timestamptz,$4::uuid)) order by created_at desc,event_id desc limit $5',[actorId,f.sourceId,f.cursor?.createdAt??null,f.cursor?.eventId??null,f.limit+1]);
   return projectScheduleHistory(q?.rows,f);
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
