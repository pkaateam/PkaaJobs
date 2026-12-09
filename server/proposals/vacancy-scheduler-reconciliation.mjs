// Read-only reconciliation evidence. No worker termination proof, unlock,
// retry, publication, reservation mutation or external retrieval.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const flags={workerTerminationVerified:false,reconciliationAuthorized:false,admissionReleaseAuthorized:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
export function validateInvocationEvidenceRequest(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='invocationId,startedAt'||!id(v.invocationId)||!stamp(v.startedAt))throw Error('Invalid invocation reference');
 return {invocationId:v.invocationId,startedAt:v.startedAt};
}
export function projectInvocationEvidence(invocation,items,input){
 const ref=validateInvocationEvidenceRequest(input);
 if(!invocation||invocation.invocationId!==ref.invocationId||invocation.startedAt!==ref.startedAt||!id(invocation.actorId)||!['running','unconfirmed','completed','stopped'].includes(invocation.state)||!Number.isInteger(invocation.maxSources)||invocation.maxSources<1||invocation.maxSources>5||!Array.isArray(items)||items.length>invocation.maxSources)throw Error('Invalid invocation evidence');
 const sources=new Set(),batches=new Set();
 const records=items.map((v,i)=>{
  if(!v||v.invocationId!==ref.invocationId||v.ordinal!==i||!id(v.batchId)||!source(v.sourceId)||!id(v.scheduleRevision)||!stamp(v.plannedAt)||v.plannedAt<ref.startedAt||v.slotDate!==v.plannedAt.slice(0,10)||v.slotDate!==ref.startedAt.slice(0,10)||sources.has(v.sourceId)||batches.has(v.batchId)||i>0&&v.plannedAt<items[i-1].plannedAt)throw Error('Invalid dispatch evidence');
  sources.add(v.sourceId);batches.add(v.batchId);
  const a=v.attempt,d=v.slot,b=v.batch,rows=v.rows;
  if(!Array.isArray(rows)||rows.length>200)throw Error('Invalid review evidence');
  let status='not-observed',counts=null;
  if(a===null){
   if(d!==null||b!==null||rows.length)throw Error('Orphan execution evidence');
  }else{
   if(!a||a.batchId!==v.batchId||a.sourceId!==v.sourceId||a.actorId!==invocation.actorId||!stamp(a.startedAt)||a.startedAt<v.plannedAt||!['reserved','uncertain','recorded','empty'].includes(a.state)||!d||d.batchId!==v.batchId||d.sourceId!==v.sourceId||d.scheduleRevision!==v.scheduleRevision||d.slotDate!==v.slotDate||d.exactAttempt!==true)throw Error('Mismatched execution evidence');
   if(b===null){
    if(rows.length||a.state==='recorded')throw Error('Missing committed batch');
    status=a.state==='empty'?'empty':'unresolved';
   }else{
    if(!b||a.state==='empty'||b.batchId!==v.batchId||b.actorId!==invocation.actorId||b.sourceId!==v.sourceId||!Number.isInteger(b.expectedRows)||b.expectedRows<1||b.expectedRows>200||rows.length!==b.expectedRows)throw Error('Invalid committed batch');
    counts=Object.fromEntries(outcomes.map(k=>[k,0]));
    for(const [index,row] of rows.entries()){
     if(row.row_index!==index||!outcomes.includes(row.outcome)||(row.outcome==='rejected'?row.source_id!==null:row.source_id!==v.sourceId))throw Error('Invalid committed review row');
     counts[row.outcome]++;
    }
    status=a.state==='recorded'?'recorded':'committed-pending-reconciliation';
   }
  }
  return {ordinal:i,batchId:v.batchId,sourceId:v.sourceId,scheduleRevision:v.scheduleRevision,slotDate:v.slotDate,plannedAt:v.plannedAt,status,counts,dailySlotConsumed:d!==null};
 });
 return {...ref,state:invocation.state,admissionHeld:['running','unconfirmed'].includes(invocation.state),maxSources:invocation.maxSources,records,everyObservedIntentTerminal:records.length>0&&records.every(r=>['recorded','empty'].includes(r.status)),scope:'private-scheduler-reconciliation-evidence',...flags};
}
export function createInvocationEvidenceInspector({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted evidence dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Invocation evidence unavailable');
  const ref=validateInvocationEvidenceRequest(input),client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    return inspectInvocationInTransaction(db,ref);
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}

// Internal shared inspection; callers must use a verified administrator transaction.
export async function inspectInvocationInTransaction(db,input){
 const ref=validateInvocationEvidenceRequest(input);
 // Lock order follows invocation admission, then batch writers and reservations.
 for(const table of ['vacancy_scheduler_invocations','vacancy_scheduler_dispatch_items','vacancy_import_batches','vacancy_sync_attempts','vacancy_sync_daily_slots','vacancy_import_review_rows'])await db.query('lock table private.'+table+' in share mode');
 const q=await db.query("select invocation_id as \"invocationId\",actor_id as \"actorId\",to_char(started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\",state,max_sources as \"maxSources\" from private.vacancy_scheduler_invocations where invocation_id=$1::uuid and started_at=$2::timestamptz",[ref.invocationId,ref.startedAt]);
 if(q?.rows?.length!==1)throw Error('Invocation unavailable');
 const inv=q.rows[0];
 const d=await db.query("select invocation_id as \"invocationId\",ordinal,batch_id as \"batchId\",source_id as \"sourceId\",schedule_revision as \"scheduleRevision\",slot_date::text as \"slotDate\",to_char(planned_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"plannedAt\" from private.vacancy_scheduler_dispatch_items where invocation_id=$1::uuid order by ordinal limit 6",[ref.invocationId]);
 if(!Array.isArray(d?.rows)||d.rows.length>5)throw Error('Invalid dispatch evidence');
 const items=[];
 const one=r=>{if(!Array.isArray(r?.rows)||r.rows.length>1)throw Error('Ambiguous evidence');return r.rows[0]??null;};
 for(const item of d.rows){
  if(!id(item.batchId))throw Error('Invalid batch identity');
  // Read by batch identity alone so mismatched ownership or source cannot
  // masquerade as an absent execution.
  const a=one(await db.query("select batch_id as \"batchId\",source_id as \"sourceId\",actor_id as \"actorId\",state,to_char(started_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\" from private.vacancy_sync_attempts where batch_id=$1::uuid",[item.batchId]));
  const slot=one(await db.query("select d.batch_id as \"batchId\",d.source_id as \"sourceId\",d.schedule_revision as \"scheduleRevision\",d.slot_date::text as \"slotDate\",exists(select 1 from private.vacancy_sync_attempts a where (a.batch_id,a.source_id,a.started_at)=(d.batch_id,d.source_id,d.attempt_started_at)) as \"exactAttempt\" from private.vacancy_sync_daily_slots d where d.batch_id=$1::uuid",[item.batchId]));
  const b=one(await db.query('select batch_id as "batchId",actor_id as "actorId",feed_source_id as "sourceId",expected_rows as "expectedRows" from private.vacancy_import_batches where batch_id=$1::uuid',[item.batchId]));
  const rows=await db.query('select row_index,outcome,source_id from private.vacancy_import_review_rows where batch_id=$1::uuid order by row_index limit 201',[item.batchId]);
  items.push({...item,attempt:a,slot,batch:b,rows:rows?.rows});
 }
 return projectInvocationEvidence(inv,items,ref);
}
