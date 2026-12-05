// Internal durable admission; no automatic expiry, unlock, retry or public route.
import {randomUUID} from 'node:crypto';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function createSchedulerCoordination({enabled=false,schedulerActorId=null,maxPerTick=1,minimumIntervalMs=60000,connect,verifyCredential,now=Date.now,newInvocationId=randomUUID}={}){
 if(typeof enabled!=='boolean'||enabled&&!id(schedulerActorId)||!Number.isInteger(maxPerTick)||maxPerTick<1||maxPerTick>5||!Number.isInteger(minimumIntervalMs)||minimumIntervalMs<60000||minimumIntervalMs>900000||[connect,verifyCredential,now,newInvocationId].some(f=>typeof f!=='function'))throw Error('Trusted coordination configuration required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 async function transaction(credential,actorId,work){
  if(!enabled||actorId!==schedulerActorId||!id(actorId))throw Error('Coordination unavailable');
  const client=await connect();let committed=false;
  try{const r=await run(client,credential,actorId,async db=>{await db.query('lock table private.vacancy_scheduler_invocations in share row exclusive mode');return work(db);});committed=true;return r;}
  finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 }
 async function admit(credential,actorId){
  if(!enabled||actorId!==schedulerActorId||!id(actorId))throw Error('Admission unavailable');
  const invocationId=newInvocationId();if(!id(invocationId))throw Error('Invalid invocation identity');
  return transaction(credential,actorId,async db=>{
   const startedAt=new Date(now()).toISOString();
   const q=await db.query("select exists(select 1 from private.vacancy_scheduler_invocations where state in ('running','unconfirmed')) as held, to_char(max(started_at) at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as last_started_at from private.vacancy_scheduler_invocations");
   const r=q?.rows?.[0];
   if(q?.rows?.length!==1||r.held!==false||r.last_started_at!==null&&(!stamp(r.last_started_at)||Date.parse(startedAt)-Date.parse(r.last_started_at)<minimumIntervalMs))throw Error('Global admission unavailable');
   const saved=await db.query("insert into private.vacancy_scheduler_invocations(invocation_id,actor_id,started_at,max_sources) values($1::uuid,$2::uuid,$3::timestamptz,$4) returning invocation_id,state,max_sources",[invocationId,actorId,startedAt,maxPerTick]);
   const row=saved?.rows?.[0];if(saved?.rows?.length!==1||row.invocation_id!==invocationId||row.state!=='running'||row.max_sources!==maxPerTick)throw Error('Admission unconfirmed');
   return {invocationId,startedAt,maxSources:maxPerTick,state:'running'};
  });
 }
 async function finish(credential,actorId,admission,status,counts=null){
  if(!admission||!id(admission.invocationId)||!stamp(admission.startedAt)||admission.maxSources!==maxPerTick||admission.state!=='running'||!['completed','stopped','unconfirmed'].includes(status))throw Error('Invalid invocation outcome');
  if(counts===null?status!=='unconfirmed':(!counts||Object.keys(counts).sort().join(',')!=='empty,recorded,unconfirmed'||Object.values(counts).some(v=>!Number.isInteger(v)||v<0)||Object.values(counts).reduce((a,b)=>a+b,0)>maxPerTick||counts.unconfirmed!==(status==='unconfirmed'?1:0)))throw Error('Invalid invocation counts');
  return transaction(credential,actorId,async db=>{
   const endedAt=new Date(now()).toISOString();if(endedAt<admission.startedAt)throw Error('Invalid invocation clock');
   const q=await db.query("update private.vacancy_scheduler_invocations set state=$5,finished_at=$6::timestamptz,recorded_count=$7,empty_count=$8,unconfirmed_count=$9 where invocation_id=$1::uuid and actor_id=$2::uuid and started_at=$3::timestamptz and max_sources=$4 and state='running' returning invocation_id,state",[admission.invocationId,actorId,admission.startedAt,maxPerTick,status,endedAt,counts?.recorded??null,counts?.empty??null,counts?.unconfirmed??null]);
   if(q?.rows?.length!==1||q.rows[0].invocation_id!==admission.invocationId||q.rows[0].state!==status)throw Error('Invocation completion unconfirmed');
   return {invocationId:admission.invocationId,state:status};
  });
 }
 async function recordIntent(credential,actorId,admission,item){
  if(!admission||!id(admission.invocationId)||!stamp(admission.startedAt)||admission.maxSources!==maxPerTick||admission.state!=='running'||!item||Object.keys(item).sort().join(',')!=='batchId,ordinal,scheduleRevision,slotDate,sourceId'||!id(item.batchId)||!id(item.scheduleRevision)||typeof item.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(item.sourceId)||!Number.isInteger(item.ordinal)||item.ordinal<0||item.ordinal>=maxPerTick||item.slotDate!==admission.startedAt.slice(0,10))throw Error('Invalid dispatch intent');
  return transaction(credential,actorId,async db=>{
   const plannedAt=new Date(now()).toISOString();
   if(plannedAt<admission.startedAt||plannedAt.slice(0,10)!==item.slotDate)throw Error('Invalid intent clock');
   const q=await db.query("insert into private.vacancy_scheduler_dispatch_items(invocation_id,ordinal,batch_id,source_id,schedule_revision,slot_date,planned_at) select i.invocation_id,$5,$6::uuid,$7,$8::uuid,$9::date,$10::timestamptz from private.vacancy_scheduler_invocations i where i.invocation_id=$1::uuid and i.actor_id=$2::uuid and i.started_at=$3::timestamptz and i.max_sources=$4 and i.state='running' and exists(select 1 from private.vacancy_scheduler_worker_bindings w where w.invocation_id=i.invocation_id and w.started_at=i.started_at and w.bound_at<=$10::timestamptz) and (select count(*) from private.vacancy_scheduler_dispatch_items d where d.invocation_id=i.invocation_id)=$5 returning invocation_id,ordinal,batch_id,source_id,schedule_revision,slot_date::text",[admission.invocationId,actorId,admission.startedAt,maxPerTick,item.ordinal,item.batchId,item.sourceId,item.scheduleRevision,item.slotDate,plannedAt]);
   const r=q?.rows?.[0];
   if(q?.rows?.length!==1||r.invocation_id!==admission.invocationId||r.ordinal!==item.ordinal||r.batch_id!==item.batchId||r.source_id!==item.sourceId||r.schedule_revision!==item.scheduleRevision||r.slot_date!==item.slotDate)throw Error('Unconfirmed dispatch intent');
   return {invocationId:admission.invocationId,...item};
  });
 }
 return Object.freeze({admit,finish,recordIntent});
}
