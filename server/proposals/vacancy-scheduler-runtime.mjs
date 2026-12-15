// Inactive internal scheduler invocation contract. No timer, public route,
// environment-secret reader, provider provisioning, or automatic retry.
import {createIntegratedScheduledDispatcher} from './vacancy-scheduler-dispatch.mjs';
import {createSchedulerCoordination} from './vacancy-scheduler-coordination.mjs';
import {createWorkerBindingStore} from './vacancy-scheduler-worker-binding.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const validClock=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
export function createSchedulerRuntime({enabled=false,schedulerActorId=null,maxPerTick=1,minimumIntervalMs=60000,acquireCredential,verifyCredential,dispatch,coordination=null,bindWorker=null,now=Date.now}={}){
 if(typeof enabled!=='boolean'||!Number.isInteger(maxPerTick)||maxPerTick<1||maxPerTick>5||!Number.isInteger(minimumIntervalMs)||minimumIntervalMs<60000||minimumIntervalMs>900000||[acquireCredential,verifyCredential,dispatch,now].some(f=>typeof f!=='function')||enabled&&!id(schedulerActorId))throw Error('Trusted runtime configuration required');
 if(coordination!==null&&[coordination.admit,coordination.finish].some(f=>typeof f!=='function'))throw Error('Trusted coordination required');
 if(bindWorker!==null&&(typeof bindWorker!=='function'||!coordination))throw Error('Trusted worker binding required');
 let running=false,lastStarted=null,lastFinished=null,lastStatus='never-invoked',lastCounts=null;
 // In-memory operational telemetry, not a durable execution receipt.
 const health=()=>({configured:enabled&&id(schedulerActorId),running,lastStarted,lastFinished,lastStatus,lastCounts:lastCounts===null?null:{...lastCounts},scope:'process-local-scheduler-health',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false});
 async function tick(){
  if(!enabled||running)throw Error('Scheduler unavailable');
  const start=now();if(!validClock(start)||lastStarted!==null&&start-Date.parse(lastStarted)<minimumIntervalMs)throw Error('Invocation interval unavailable');
  running=true;lastStarted=new Date(start).toISOString();lastFinished=null;lastStatus='running';lastCounts=null;
  let credential,admission=null,finishing=false;
  try{
   // Credential acquisition is server-owned; callers supply no identity,
   // credentials, source IDs, batch IDs or scheduling parameters.
   credential=await acquireCredential();
   if(typeof credential!=='string'||credential.length<1||credential.length>16384)throw Error('Scheduler credential unavailable');
   const claims=await verifyCredential(credential);
   const current=now();
   if(!validClock(current)||claims?.sub!==schedulerActorId||!id(claims.session_id)||claims.role!=='authenticated'||claims.is_anonymous!==false||!Number.isSafeInteger(claims.exp)||claims.exp<=current/1000||current<start||current-start>60000)throw Error('Scheduler identity unconfirmed');
   if(coordination){
    const a=await coordination.admit(credential,schedulerActorId);
    if(!id(a?.invocationId)||!stamp(a.startedAt)||a.state!=='running'||a.maxSources!==maxPerTick||Date.parse(a.startedAt)<start||Date.parse(a.startedAt)>now())throw Error('Unconfirmed global admission');
    admission=a;
   }
   if(bindWorker){
    const binding=await bindWorker(credential,schedulerActorId,{invocationId:admission.invocationId,startedAt:admission.startedAt});
    if(binding?.invocationId!==admission.invocationId||binding.startedAt!==admission.startedAt||!id(binding.workerRunId)||!id(binding.supervisorId))throw Error('Unconfirmed worker binding');
   }
   // Dispatch independently revalidates the live session and database role.
   const beforeExecute=admission&&typeof coordination.recordIntent==='function'?async item=>{
    const receipt=await coordination.recordIntent(credential,schedulerActorId,admission,item);
    if(receipt?.invocationId!==admission.invocationId||Object.keys(item).some(k=>receipt[k]!==item[k]))throw Error('Unconfirmed intent receipt');
    return true;
   }:null;
   const r=await dispatch(credential,beforeExecute);
   if(!stamp(r?.asOf)||Date.parse(r.asOf)<start||Date.parse(r.asOf)>now()||typeof r.stopped!=='boolean'||!Array.isArray(r.records)||r.records.length>maxPerTick||['executionAuthorized','retryAuthorized','publicationEnabled'].some(k=>r[k]!==false))throw Error('Unconfirmed dispatch');
   const seenSources=new Set(),seenBatches=new Set(),counts={recorded:0,empty:0,unconfirmed:0};
   for(const [i,row] of r.records.entries()){
    if(!source(row?.sourceId)||!id(row.batchId)||seenSources.has(row.sourceId)||seenBatches.has(row.batchId)||!Object.hasOwn(counts,row.status)||row.status==='unconfirmed'&&(!r.stopped||i!==r.records.length-1))throw Error('Invalid dispatch evidence');
    seenSources.add(row.sourceId);seenBatches.add(row.batchId);counts[row.status]++;
   }
   lastStatus=counts.unconfirmed?'unconfirmed':r.stopped?'stopped':'completed';
   if(admission){finishing=true;const receipt=await coordination.finish(credential,schedulerActorId,admission,lastStatus,counts);if(receipt?.invocationId!==admission.invocationId||receipt.state!==lastStatus)throw Error('Unconfirmed global outcome');}
   lastCounts=counts;
   return healthResult();
  }catch{
   lastStatus='unconfirmed';lastCounts=null;
   if(admission&&!finishing){try{await coordination.finish(credential,schedulerActorId,admission,'unconfirmed',null);}catch{}}
   throw Error('Scheduler invocation unconfirmed; inspect durable execution history');
  }
  finally{
   // Telemetry must not strand the process-local overlap guard if its clock fails.
   running=false;
   try{const ended=now();lastFinished=validClock(ended)&&ended>=start?new Date(ended).toISOString():null;}catch{lastFinished=null;}
  }
 }
 function healthResult(){return {status:lastStatus,counts:{...lastCounts},executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};}
 return Object.freeze({tick,health});
}
export function createIntegratedSchedulerRuntime({enabled=false,schedulerActorId=null,maxPerTick=1,minimumIntervalMs=60000,acquireCredential,verifyCredential,connect,verifyPermission,supervisorId=null,identifyWorker=null,now=Date.now,resolveHost,transport}={}){
 if(enabled===true&&(!id(supervisorId)||typeof identifyWorker!=='function'))throw Error('Independent supervisor identity required');
 const dispatch=createIntegratedScheduledDispatcher({enabled,schedulerActorId,maxPerTick,connect,verifyCredential,verifyPermission,now,resolveHost,transport});
 const coordination=createSchedulerCoordination({enabled,schedulerActorId,maxPerTick,minimumIntervalMs,connect,verifyCredential,now});
 const bindings=createWorkerBindingStore({enabled,schedulerActorId,supervisorId,connect,verifyCredential,now});
 const bindWorker=async(credential,actorId,ref)=>{
  const identity=await identifyWorker(ref);
  if(!identity||Object.keys(identity).sort().join(',')!=='invocationId,startedAt,supervisorId,workerRunId'||identity.invocationId!==ref.invocationId||identity.startedAt!==ref.startedAt||identity.supervisorId!==supervisorId||!id(identity.workerRunId))throw Error('Independent worker identity unavailable');
  return bindings.bind(credential,actorId,identity);
 };
 return createSchedulerRuntime({enabled,schedulerActorId,maxPerTick,minimumIntervalMs,acquireCredential,verifyCredential,dispatch,coordination,bindWorker,now});
}
