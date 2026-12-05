// Read-only durable scheduler invocation history; no unlock, retry or dispatch.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const states=['running','unconfirmed','completed','stopped'];
const held=s=>['running','unconfirmed'].includes(s);
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
export function validateSchedulerHistoryFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['from','through','state','cursor','limit'].includes(k)))throw Error('Invalid invocation filter');
 const {from,through,state='all',cursor=null,limit=25}=v;
 if(!day(from)||!day(through)||from>through||(Date.parse(through)-Date.parse(from))/86400000>365||!['all','unresolved',...states].includes(state)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid invocation filter');
 if(cursor!==null&&(!exact(cursor,['startedAt','invocationId'])||!stamp(cursor.startedAt)||cursor.startedAt.slice(0,10)<from||cursor.startedAt.slice(0,10)>through||!id(cursor.invocationId)))throw Error('Invalid invocation cursor');
 return {from,through,state,cursor,limit};
}
export function projectInvocation(r){
 if(!r||!id(r.invocationId)||!states.includes(r.state)||!stamp(r.startedAt)||!Number.isInteger(r.maxSources)||r.maxSources<1||r.maxSources>5||(r.state==='running'?r.finishedAt!==null:!stamp(r.finishedAt)||r.finishedAt<r.startedAt))throw Error('Invalid invocation');
 let counts=null;
 if(r.counts===null){if(!held(r.state))throw Error('Missing outcome counts');}
 else{
  if(r.state==='running'||!exact(r.counts,['recorded','empty','unconfirmed'])||Object.values(r.counts).some(n=>!Number.isInteger(n)||n<0)||Object.values(r.counts).reduce((a,b)=>a+b,0)>r.maxSources||r.counts.unconfirmed!==(r.state==='unconfirmed'?1:0))throw Error('Invalid invocation counts');
  counts={recorded:r.counts.recorded,empty:r.counts.empty,unconfirmed:r.counts.unconfirmed};
 }
 return {invocationId:r.invocationId,state:r.state,startedAt:r.startedAt,finishedAt:r.finishedAt,maxSources:r.maxSources,counts,admissionHeld:held(r.state)};
}
export function projectSchedulerHistory(rows,blockers,input){
 const f=validateSchedulerHistoryFilter(input);
 if(!Array.isArray(rows)||rows.length>f.limit+1||!Array.isArray(blockers)||blockers.length>1)throw Error('Invalid invocation snapshot');
 const blocker=blockers.length?projectInvocation(blockers[0]):null;
 if(blocker&&!blocker.admissionHeld)throw Error('Invalid admission blocker');
 let prev=f.cursor;const seen=new Set();
 const records=rows.map(raw=>{
  const r=projectInvocation(raw),d=r.startedAt.slice(0,10);
  if(d<f.from||d>f.through||f.state==='unresolved'&&!r.admissionHeld||!['all','unresolved'].includes(f.state)&&r.state!==f.state||prev&&(r.startedAt>prev.startedAt||r.startedAt===prev.startedAt&&r.invocationId>=prev.invocationId))throw Error('Invalid invocation history');
  // Invocation identities are unique regardless of timestamps or state.
  if(seen.has(r.invocationId)||r.invocationId===f.cursor?.invocationId)throw Error('Duplicate invocation identity');
  seen.add(r.invocationId);
  if((r.admissionHeld||blocker?.invocationId===r.invocationId)&&(!blocker||JSON.stringify(r)!==JSON.stringify(blocker)))throw Error('Inconsistent admission blocker');
  prev={startedAt:r.startedAt,invocationId:r.invocationId};return r;
 });
 const page=records.slice(0,f.limit),last=page.at(-1);
 return {from:f.from,through:f.through,state:f.state,records:page,pageCounts:Object.fromEntries(states.map(k=>[k,page.filter(r=>r.state===k).length])),globalAdmissionHeld:blocker!==null,blocker,nextCursor:records.length>f.limit?{startedAt:last.startedAt,invocationId:last.invocationId}:null,scope:'private-durable-scheduler-invocations',executionAuthorized:false,recoveryAuthorized:false,retryAuthorized:false,publicationEnabled:false};
}
const columns="invocation_id as \"invocationId\",state,to_char(started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\",to_char(finished_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"finishedAt\",max_sources as \"maxSources\",case when recorded_count is null and empty_count is null and unconfirmed_count is null then null else json_build_object('recorded',recorded_count,'empty',empty_count,'unconfirmed',unconfirmed_count) end as counts";
export function createSchedulerHistory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted history dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Scheduler history unavailable');
  const f=validateSchedulerHistoryFilter(input),client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Global admission state is independent of date/page filters. Share lock
    // keeps both projections consistent with concurrent admission/finalization.
    await db.query('lock table private.vacancy_scheduler_invocations in share mode');
    const b=await db.query("select "+columns+" from private.vacancy_scheduler_invocations where state in ('running','unconfirmed') limit 2");
    const q=await db.query("select "+columns+" from private.vacancy_scheduler_invocations where started_at>=($1::date::timestamp at time zone 'UTC') and started_at<(($2::date+1)::timestamp at time zone 'UTC') and ($3='all' or ($3='unresolved' and state in ('running','unconfirmed')) or state=$3) and ($4::timestamptz is null or (started_at,invocation_id)<($4::timestamptz,$5::uuid)) order by started_at desc,invocation_id desc limit $6",[f.from,f.through,f.state,f.cursor?.startedAt??null,f.cursor?.invocationId??null,f.limit+1]);
    return projectSchedulerHistory(q?.rows,b?.rows,f);
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
