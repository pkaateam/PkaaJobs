// Private insert-only worker binding. Trusted worker identity must originate
// from an independent supervisor; no browser input or generated local PID.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {validateInvocationEvidenceRequest} from './vacancy-scheduler-reconciliation.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function createWorkerBindingStore({enabled=false,schedulerActorId=null,supervisorId=null,connect,verifyCredential,now=Date.now}={}){
 if(typeof enabled!=='boolean'||enabled&&(!id(schedulerActorId)||!id(supervisorId))||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted worker binding configuration required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 async function transaction(credential,actorId,mode,work){
  if(!enabled||!id(actorId))throw Error('Worker binding unavailable');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    await db.query('lock table private.vacancy_scheduler_invocations in '+mode+' mode');
    await db.query('lock table private.vacancy_scheduler_worker_bindings in '+mode+' mode');
    return work(db);
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 }
 const project=(r,ref)=>{
  if(!r||r.invocationId!==ref.invocationId||r.startedAt!==ref.startedAt||!id(r.workerRunId)||r.supervisorId!==supervisorId)throw Error('Worker binding unconfirmed');
  return {...ref,workerRunId:r.workerRunId,supervisorId:r.supervisorId};
 };
 async function bind(credential,actorId,input){
  if(!enabled||actorId!==schedulerActorId||!input||Object.keys(input).sort().join(',')!=='invocationId,startedAt,supervisorId,workerRunId'||!id(input.workerRunId)||input.supervisorId!==supervisorId)throw Error('Invalid worker binding');
  const ref=validateInvocationEvidenceRequest({invocationId:input.invocationId,startedAt:input.startedAt});
  return transaction(credential,actorId,'share row exclusive',async db=>{
   const boundAt=new Date(now()).toISOString();if(!stamp(boundAt)||boundAt<ref.startedAt)throw Error('Invalid binding clock');
   const q=await db.query("insert into private.vacancy_scheduler_worker_bindings(invocation_id,started_at,worker_run_id,supervisor_id,bound_at) select i.invocation_id,i.started_at,$4::uuid,$5::uuid,$6::timestamptz from private.vacancy_scheduler_invocations i where i.invocation_id=$1::uuid and i.started_at=$2::timestamptz and i.actor_id=$3::uuid and i.state='running' and not exists(select 1 from private.vacancy_scheduler_dispatch_items d where d.invocation_id=i.invocation_id) returning invocation_id as \"invocationId\",to_char(started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\",worker_run_id as \"workerRunId\",supervisor_id as \"supervisorId\"",[ref.invocationId,ref.startedAt,actorId,input.workerRunId,supervisorId,boundAt]);
   if(q?.rows?.length!==1)throw Error('Binding unavailable');
   const r=project(q.rows[0],ref);if(r.workerRunId!==input.workerRunId)throw Error('Worker binding mismatch');return r;
  });
 }
 async function load(credential,actorId,input){
  if(!enabled)throw Error('Worker binding unavailable');
  const ref=validateInvocationEvidenceRequest(input);
  return transaction(credential,actorId,'share',async db=>{
   const q=await db.query("select invocation_id as \"invocationId\",to_char(started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\",worker_run_id as \"workerRunId\",supervisor_id as \"supervisorId\" from private.vacancy_scheduler_worker_bindings where invocation_id=$1::uuid and started_at=$2::timestamptz",[ref.invocationId,ref.startedAt]);
   if(q?.rows?.length!==1)throw Error('Worker binding unavailable');return project(q.rows[0],ref);
  });
 }
 return Object.freeze({bind,load});
}
