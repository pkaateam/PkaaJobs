// Read-only desired schedule directory. No execution eligibility or permission proof.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function validateScheduleFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['cursor','limit'].includes(k)))throw Error('Invalid filter');
 const {cursor=null,limit=25}=v;if(cursor!==null&&!source(cursor)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filter');
 return {cursor,limit};
}
export function projectSchedulePage(rows,input,asOf){
 const {cursor,limit}=validateScheduleFilter(input);
 if(!day(asOf)||!Array.isArray(rows)||rows.length>limit+1)throw Error('Invalid directory');
 let prev=cursor;
 const records=rows.map(r=>{
  if(!source(r?.source_id)||prev!==null&&r.source_id<=prev||!day(r.permission_through)||['import_allowed','retrieval_allowed','reservation_held'].some(k=>typeof r[k]!=='boolean'))throw Error('Invalid feed source');
  const configured=r.revision!==null;
  if(configured?(!id(r.revision)||typeof r.enabled!=='boolean'||!Number.isInteger(r.utc_minute)||r.utc_minute<0||r.utc_minute>1439):(r.enabled!==null||r.utc_minute!==null))throw Error('Invalid schedule');
  prev=r.source_id;
  const status=!configured?'not-configured':!r.enabled?'schedule-disabled':r.permission_through<asOf?'permission-expired':!r.import_allowed||!r.retrieval_allowed?'source-disabled':r.reservation_held?'unresolved-attempt':'verification-required';
  return {sourceId:r.source_id,revision:r.revision,enabled:r.enabled,utcMinute:r.utc_minute,permissionThrough:r.permission_through,importAllowed:r.import_allowed,retrievalConfigured:r.retrieval_allowed,reservationHeld:r.reservation_held,status,executionAuthorized:false,permissionIndependentlyVerified:false};
 });
 const page=records.slice(0,limit);
 return {asOf,scope:'private-schedule-configuration',records:page,nextCursor:records.length>limit?page.at(-1).sourceId:null,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
}
export function createVacancyScheduleDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input={})=>{
  if(enabled!==true||!id(actorId))throw Error('Schedule directory unavailable');
  const f=validateScheduleFilter(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   const asOf=new Date(now()).toISOString().slice(0,10);
   // All actors' unresolved reservations count, without exposing actor identities.
   const q=await db.query("select s.source_id,s.permission_through::text,s.import_allowed,f.retrieval_allowed,c.revision,c.enabled,c.utc_minute,exists(select 1 from private.vacancy_sync_attempts a where a.source_id=s.source_id and a.state in ('reserved','uncertain')) as reservation_held from private.vacancy_import_sources s join private.vacancy_import_feed_configs f using(source_id) left join private.vacancy_sync_schedules c using(source_id) where ($1::text is null or s.source_id collate \"C\">$1::text collate \"C\") order by s.source_id collate \"C\" limit $2",[f.cursor,f.limit+1]);
   return projectSchedulePage(q?.rows,f,asOf);
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
