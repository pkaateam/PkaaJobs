// Read-only private daily execution history. A slot is not execution authority.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const states=['reserved','uncertain','recorded','empty'];
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
export function validateScheduledHistoryFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['sourceId','from','through','state','cursor','limit'].includes(k)))throw Error('Invalid filter');
 const {sourceId=null,from,through,state='all',cursor=null,limit=25}=v;
 if(sourceId!==null&&!source(sourceId)||!day(from)||!day(through)||from>through||(Date.parse(through)-Date.parse(from))/86400000>365||!['all','unresolved',...states].includes(state)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filter');
 if(cursor!==null&&(!exact(cursor,['slotDate','sourceId'])||!day(cursor.slotDate)||cursor.slotDate<from||cursor.slotDate>through||!source(cursor.sourceId)||sourceId!==null&&cursor.sourceId!==sourceId))throw Error('Invalid cursor');
 return {sourceId,from,through,state,cursor,limit};
}
export function projectScheduledHistory(rows,input){
 const f=validateScheduledHistoryFilter(input);
 if(!Array.isArray(rows)||rows.length>f.limit+1)throw Error('Invalid execution page');
 let prev=f.cursor;
 const records=rows.map(r=>{
  if(!r||!source(r.sourceId)||f.sourceId!==null&&r.sourceId!==f.sourceId||!day(r.slotDate)||r.slotDate<f.from||r.slotDate>f.through||!id(r.batchId)||!id(r.scheduleRevision)||!states.includes(r.state)||!instant(r.startedAt)||r.startedAt.slice(0,10)!==r.slotDate||prev&&(r.slotDate>prev.slotDate||r.slotDate===prev.slotDate&&r.sourceId<=prev.sourceId))throw Error('Invalid scheduled execution');
  const unresolved=['reserved','uncertain'].includes(r.state);
  if(f.state==='unresolved'&&!unresolved||!['all','unresolved'].includes(f.state)&&r.state!==f.state|| (unresolved?r.finishedAt!==null:!instant(r.finishedAt)||r.finishedAt<r.startedAt))throw Error('Invalid execution outcome');
  prev={slotDate:r.slotDate,sourceId:r.sourceId};
  return {sourceId:r.sourceId,slotDate:r.slotDate,batchId:r.batchId,scheduleRevision:r.scheduleRevision,state:r.state,startedAt:r.startedAt,finishedAt:r.finishedAt,reservationHeld:unresolved,dailySlotConsumed:true,retryAuthorized:false};
 });
 const page=records.slice(0,f.limit),last=page.at(-1);
 return {sourceId:f.sourceId,from:f.from,through:f.through,state:f.state,records:page,pageCounts:Object.fromEntries(states.map(k=>[k,page.filter(r=>r.state===k).length])),nextCursor:records.length>f.limit?{slotDate:last.slotDate,sourceId:last.sourceId}:null,scope:'private-scheduled-execution-history',executionAuthorized:false,recoveryAuthorized:false,retryAuthorized:false,publicationEnabled:false};
}
export function createScheduledExecutionHistory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Scheduled history unavailable');
  const f=validateScheduledHistoryFilter(input),client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Administrators can monitor all scheduled slots, including dedicated worker attempts.
    // No worker identity, credential, feed evidence, or raw failure details are projected.
    const q=await db.query("select d.source_id as \"sourceId\",d.slot_date::text as \"slotDate\",d.batch_id as \"batchId\",d.schedule_revision as \"scheduleRevision\",a.state,to_char(a.started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"startedAt\",to_char(a.finished_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as \"finishedAt\" from private.vacancy_sync_daily_slots d join private.vacancy_sync_attempts a on (a.batch_id,a.source_id,a.started_at)=(d.batch_id,d.source_id,d.attempt_started_at) where ($1::text is null or d.source_id=$1) and d.slot_date between $2::date and $3::date and ($4='all' or ($4='unresolved' and a.state in ('reserved','uncertain')) or a.state=$4) and ($5::date is null or d.slot_date<$5::date or (d.slot_date=$5::date and d.source_id collate \"C\">$6::text collate \"C\")) order by d.slot_date desc,d.source_id collate \"C\" asc limit $7",[f.sourceId,f.from,f.through,f.state,f.cursor?.slotDate??null,f.cursor?.sourceId??null,f.limit+1]);
    return projectScheduledHistory(q?.rows,f);
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
