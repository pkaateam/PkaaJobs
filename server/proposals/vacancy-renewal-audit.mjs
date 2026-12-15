// Read-only own renewal audit and receipt. Historical records never authorize activation.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function validateRenewalAuditFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid audit filter');
 if(v.mode==='receipt'){
  if(!exact(v,['mode','sourceId','eventId','expectedThrough','permissionThrough'])||!source(v.sourceId)||!id(v.eventId)||!day(v.expectedThrough)||!day(v.permissionThrough)||v.permissionThrough<=v.expectedThrough)throw Error('Invalid receipt');
  return {...v};
 }
 if(v.mode!=='history'||Object.keys(v).some(k=>!['mode','sourceId','cursor','limit','from','through'].includes(k)))throw Error('Invalid history');
 const {sourceId=null,cursor=null,limit=25}=v;
 if(sourceId!==null&&!source(sourceId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!exact(cursor,['createdAt','eventId'])||!instant(cursor.createdAt)||!id(cursor.eventId)))throw Error('Invalid history');
 const bounded=Object.hasOwn(v,'from')||Object.hasOwn(v,'through');
 if(bounded&&(!day(v.from)||!day(v.through)||v.from>v.through||(Date.parse(v.through)-Date.parse(v.from))/86400000>365))throw Error('Invalid history date range');
 return {mode:'history',sourceId,cursor,limit,...(bounded?{from:v.from,through:v.through}:{})};
}
const flags={scope:'own-source-renewal-audit',historicalOnly:true,publicationEnabled:false,retryAuthorized:false,activationAuthorized:false};
function record(r){
 if(!id(r?.eventId)||!source(r.sourceId)||!day(r.expectedThrough)||!day(r.permissionThrough)||r.permissionThrough<=r.expectedThrough||!instant(r.createdAt))throw Error('Invalid audit event');
 return {eventId:r.eventId,sourceId:r.sourceId,expectedThrough:r.expectedThrough,permissionThrough:r.permissionThrough,createdAt:r.createdAt};
}
export function projectRenewalAudit(rows,input){
 const f=validateRenewalAuditFilter(input);
 if(!Array.isArray(rows)||rows.length>(f.mode==='receipt'?1:f.limit+1))throw Error('Invalid audit results');
 if(f.mode==='receipt'){
  const base={...flags,mode:f.mode,sourceId:f.sourceId,eventId:f.eventId,expectedThrough:f.expectedThrough,permissionThrough:f.permissionThrough};
  if(!rows.length)return {...base,status:'not-observed'};
  const r=record(rows[0]);
  if(['sourceId','eventId','expectedThrough','permissionThrough'].some(k=>r[k]!==f[k]))throw Error('Receipt mismatch');
  return {...base,status:'recorded',createdAt:r.createdAt};
 }
 let prev=f.cursor;
 const events=rows.map(value=>{
  const r=record(value);
  if(f.sourceId!==null&&r.sourceId!==f.sourceId||f.from&&(r.createdAt.slice(0,10)<f.from||r.createdAt.slice(0,10)>f.through)||prev&&(r.createdAt>prev.createdAt||r.createdAt===prev.createdAt&&r.eventId>=prev.eventId))throw Error('Invalid ordering');
  prev=r;return r;
 });
 const records=events.slice(0,f.limit),last=records.at(-1);
 return {...flags,mode:f.mode,sourceId:f.sourceId,...(f.from?{from:f.from,through:f.through}:{}),records,nextCursor:events.length>f.limit?{createdAt:last.createdAt,eventId:last.eventId}:null};
}
export function createVacancyRenewalAudit({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 const columns="event_id as \"eventId\",source_id as \"sourceId\",prior_through::text as \"expectedThrough\",next_through::text as \"permissionThrough\",to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"createdAt\"";
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Audit unavailable');
  const f=validateRenewalAuditFilter(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   // Wait for any in-flight renewal writer. Absence is still not permission to retry.
   if(f.mode==='receipt')await db.query('lock table private.vacancy_import_sources in share mode');
   const q=f.mode==='receipt'?
    await db.query('select '+columns+' from private.vacancy_source_renewal_events where actor_id=$1::uuid and source_id=$2 and event_id=$3::uuid',[actorId,f.sourceId,f.eventId]):
    await db.query('select '+columns+' from private.vacancy_source_renewal_events where actor_id=$1::uuid and ($2::text is null or source_id=$2) and ($3::timestamptz is null or (created_at,event_id)<($3::timestamptz,$4::uuid))'+(f.from?" and created_at>=($6::date::timestamp at time zone 'UTC') and created_at<(($7::date+1)::timestamp at time zone 'UTC')":'')+' order by created_at desc,event_id desc limit $5',[actorId,f.sourceId,f.cursor?.createdAt??null,f.cursor?.eventId??null,f.limit+1,...(f.from?[f.from,f.through]:[])]);
   return projectRenewalAudit(q?.rows,f);
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
