// Disabled owner-scoped durable attempt directory. No unlock or retry.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const states=['reserved','uncertain','recorded','empty'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
export function validateAttemptFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['sourceId','state','cursor','limit'].includes(k)))throw Error('Invalid filter');
 const {sourceId=null,state='unresolved',cursor=null,limit=25}=v;
 if(sourceId!==null&&!source(sourceId)||!['all','unresolved',...states].includes(state)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filter');
 if(cursor!==null&&(!exact(cursor,['startedAt','batchId'])||!instant(cursor.startedAt)||!id(cursor.batchId)))throw Error('Invalid cursor');
 return {sourceId,state,cursor,limit};
}
export function projectAttemptPage(rows,input){
 const f=validateAttemptFilter(input);
 if(!Array.isArray(rows)||rows.length>f.limit+1)throw Error('Invalid page');
 let prev=f.cursor;
 const records=rows.map(r=>{
  if(!id(r.batchId)||!source(r.sourceId)||f.sourceId!==null&&r.sourceId!==f.sourceId||!states.includes(r.state)||!instant(r.startedAt)||prev&&(r.startedAt>prev.startedAt||r.startedAt===prev.startedAt&&r.batchId>=prev.batchId))throw Error('Invalid attempt');
  const unresolved=['reserved','uncertain'].includes(r.state);
  if(f.state==='unresolved'&&!unresolved||!['all','unresolved'].includes(f.state)&&r.state!==f.state)throw Error('Invalid state');
  if(unresolved?r.finishedAt!==null:!instant(r.finishedAt)||r.finishedAt<r.startedAt)throw Error('Invalid completion');
  prev={startedAt:r.startedAt,batchId:r.batchId};
  return {batchId:r.batchId,sourceId:r.sourceId,state:r.state,startedAt:r.startedAt,finishedAt:r.finishedAt,reservationHeld:unresolved,retryAuthorized:false};
 });
 const page=records.slice(0,f.limit),last=page.at(-1);
 const pageCounts=Object.fromEntries(states.map(k=>[k,page.filter(r=>r.state===k).length]));
 return {sourceId:f.sourceId,state:f.state,records:page,pageCounts,nextCursor:records.length>f.limit?{startedAt:last.startedAt,batchId:last.batchId}:null,scope:'own-durable-sync-attempts',publicationEnabled:false,retryAuthorized:false};
}
export function createVacancySyncAttemptDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Attempt directory unavailable');
  const f=validateAttemptFilter(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   // Preserve microseconds for stable cursor ordering, without exposing actor IDs.
   const q=await db.query("select batch_id as \"batchId\",source_id as \"sourceId\",state,to_char(started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"startedAt\",to_char(finished_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"finishedAt\" from private.vacancy_sync_attempts where actor_id=$1::uuid and ($2::text is null or source_id=$2) and ($3='all' or ($3='unresolved' and state in ('reserved','uncertain')) or state=$3) and ($4::timestamptz is null or (started_at,batch_id)<($4::timestamptz,$5::uuid)) order by started_at desc,batch_id desc limit $6",[actorId,f.sourceId,f.state,f.cursor?.startedAt??null,f.cursor?.batchId??null,f.limit+1]);
   return projectAttemptPage(q?.rows,f);
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
