import assert from 'node:assert/strict';
import {createVacancyDailyReservation,validateDailyReservation} from '../server/proposals/vacancy-daily-reservation.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',batchId='94000000-0000-4000-8000-000000000003',scheduleRevision='94000000-0000-4000-8000-000000000004';
const v={batchId,sourceId:'fixture',scheduleRevision,confirmation:true};
let stamp='2026-12-04T10:05:00.000Z',verified=false,unresolved=false,last=null,revision=scheduleRevision,writes=0,slots=0,expires='2026-12-04',calls=[],failSlot=false;
const now=()=>Date.parse(stamp);
const client={release:async()=>{},query:async(q,p)=>{
 calls.push(q);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.startsWith('select s.source_id'))return {rows:[{source_id:'fixture',origin:'https://jobs.example',feed_url:'https://jobs.example/feed.json',permission_reference:'fixture',permission_through:expires,import_allowed:true,retrieval_allowed:true,revision,enabled:true,utc_minute:600}]};
 if(q.startsWith('select exists')){assert.deepEqual(p,['fixture']);return {rows:[{unresolved,last_started_at:last}]};}
 if(q.startsWith('insert into private.vacancy_sync_attempts')){writes++;assert.deepEqual(p,[batchId,'fixture',actor,stamp]);return {rows:[{batch_id:batchId,source_id:'fixture',state:'reserved'}]};}
 if(q.startsWith('insert into private.vacancy_sync_daily_slots')){assert.deepEqual(p,['fixture','2026-12-04',batchId,scheduleRevision,stamp]);if(failSlot)throw Error('slot conflict');slots++;last=stamp;unresolved=true;return {rows:[{batch_id:batchId,source_id:'fixture',slot_date:'2026-12-04',schedule_revision:scheduleRevision}]};}throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600}),verifyPermission:async p=>{assert.equal(p.feedUrl,'https://jobs.example/feed.json');return verified;}};
assert.throws(()=>validateDailyReservation({...v,confirmation:false}));await assert.rejects(createVacancyDailyReservation(deps)('token',actor,v));
assert.throws(()=>createVacancyDailyReservation({...deps,enabled:true}));
assert.throws(()=>createVacancyDailyReservation({...deps,enabled:true,schedulerActorId:'invalid'}));
let wrongActorConnections=0;
const dedicated=createVacancyDailyReservation({...deps,enabled:true,schedulerActorId:actor,connect:async()=>{wrongActorConnections++;return client;}});
await assert.rejects(dedicated('token',session,v));assert.equal(wrongActorConnections,0);
const run=createVacancyDailyReservation({...deps,enabled:true,schedulerActorId:actor});
await assert.rejects(run('token',actor,v));verified=true;revision=session;await assert.rejects(run('token',actor,v));revision=scheduleRevision;
expires='2026-12-03';await assert.rejects(run('token',actor,v));expires='2026-12-04';
stamp='2026-12-04T10:15:00.000Z';await assert.rejects(run('token',actor,v));stamp='2026-12-04T10:05:00.000Z';
unresolved=true;await assert.rejects(run('token',actor,v));unresolved=false;last='2026-12-04T09:00:00.000Z';await assert.rejects(run('token',actor,v));last=null;assert.equal(writes,0);
failSlot=true;calls=[];await assert.rejects(run('token',actor,v));assert.ok(calls.includes('rollback'));assert.equal(slots,0);failSlot=false;
calls=[];const receipt=await run('token',actor,v);assert.equal(receipt.executionAuthorized,false);assert.equal(receipt.state,'reserved');assert.equal(slots,1);assert.ok(calls.indexOf('lock table private.vacancy_sync_attempts in share row exclusive mode')<calls.findIndex(q=>q.startsWith('select exists')));
await assert.rejects(run('token',actor,v));assert.equal(writes,2);
console.log('PASS atomic daily reservation: live admin, exact revision, permission, UTC window, shared journal and slot transaction');

// Simulate a transactional store, distinguishing attempted writes from durable commits.
for(const scenario of ['success','slot-conflict','final-role-loss','final-session-loss','changed-credential','ambiguous-commit']){
 let draft=[],durable=[],tx=[],released=[],roles=0,sessions=0,checks=0;
 const db={release:async discard=>released.push(discard),query:async(q,p)=>{
  if(q==='begin'){tx.push(q);return {command:'BEGIN'};}
  if(q==='rollback'){tx.push(q);draft=[];return {command:'ROLLBACK'};}
  if(q==='commit'){tx.push(q);durable.push(...draft);draft=[];if(scenario==='ambiguous-commit')throw Error('Transport interrupted');return {command:'COMMIT'};}
  if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
  if(q.includes('from auth.users'))return {rows:[{id:actor}]};
  if(q.includes('from auth.sessions')){sessions++;return {rows:scenario==='final-session-loss'&&sessions===2?[]:[{id:session}]};}
  if(q.includes('private.is_admin()')){roles++;return {rows:[{actor,active:true,administrator:!(scenario==='final-role-loss'&&roles===2)}]};}
  if(q.startsWith('select s.source_id'))return {rows:[{source_id:'fixture',origin:'https://jobs.example',feed_url:'https://jobs.example/feed.json',permission_reference:'fixture',permission_through:'2026-12-04',import_allowed:true,retrieval_allowed:true,revision:scheduleRevision,enabled:true,utc_minute:600}]};
  if(q.startsWith('select exists'))return {rows:[{unresolved:false,last_started_at:null}]};
  if(q.startsWith('insert into private.vacancy_sync_attempts')){draft.push('attempt');return {rows:[{batch_id:batchId,source_id:'fixture',state:'reserved'}]};}
  if(q.startsWith('insert into private.vacancy_sync_daily_slots')){if(scenario==='slot-conflict')throw Error('Unique constraint');draft.push('slot');return {rows:[{batch_id:batchId,source_id:'fixture',slot_date:'2026-12-04',schedule_revision:scheduleRevision}]};}
  throw Error('Unexpected statement');
 }};
 const attempt=createVacancyDailyReservation({enabled:true,schedulerActorId:actor,connect:async()=>db,now:()=>Date.parse('2026-12-04T10:05:00Z'),verifyPermission:async()=>true,verifyCredential:async()=>({sub:actor,session_id:scenario==='changed-credential'&&++checks===2?batchId:session,role:'authenticated',is_anonymous:false,exp:Date.parse('2026-12-04T11:00:00Z')/1000})});
 if(scenario==='success'){
  assert.deepEqual(await attempt('token',actor,v),{batchId,sourceId:'fixture',scheduleRevision,slotDate:'2026-12-04',state:'reserved',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false});
  assert.deepEqual(tx,['begin','commit']);assert.deepEqual(durable,['attempt','slot']);assert.deepEqual(released,[false]);
 }else{
  await assert.rejects(attempt('token',actor,v));assert.deepEqual(released,[true]);assert.deepEqual(draft,[]);
  if(scenario==='ambiguous-commit'){assert.deepEqual(tx,['begin','commit','rollback']);assert.deepEqual(durable,['attempt','slot']);}
  else{assert.deepEqual(tx,['begin','rollback']);assert.deepEqual(durable,[]);}
 }
}
console.log('PASS daily reservation transaction outcomes: atomic pair, final authorization checks and ambiguous commit denial');

import {createScheduledVacancyExecution} from '../server/proposals/vacancy-scheduled-execution.mjs';
for(const scenario of ['closed','wrong-actor','reserve-failure','wrong-receipt','verification-denied','verification-failure','day-changed','retrieval-failure','wrong-result','finalization-failure','uncertain-marker-failure','empty','recorded']){
 const sequence=[],utc='2026-12-04T10:05:00.000Z';let clock=utc;
 const receipt={batchId,sourceId:v.sourceId,scheduleRevision,slotDate:'2026-12-04',state:'reserved',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
 const ref={batchId,sourceId:v.sourceId,scheduleRevision,slotDate:receipt.slotDate};
 const manual={batchId,sourceId:v.sourceId,confirmation:true};
 const run=createScheduledVacancyExecution({enabled:scenario!=='closed',schedulerActorId:actor,now:()=>Date.parse(clock),
  reserve:async(t,a,input)=>{sequence.push('reserve');assert.equal(a,actor);assert.deepEqual(input,v);if(scenario==='reserve-failure')throw Error('Ambiguous commit');return scenario==='wrong-receipt'?{...receipt,scheduleRevision:session}:receipt;},
  verifyBeforeRetrieval:async(t,a,input)=>{sequence.push('verify');assert.deepEqual(input,ref);if(scenario==='verification-failure')throw Error('Verification failed');if(scenario==='day-changed')clock='2026-12-05T00:00:00.000Z';return scenario!=='verification-denied';},
  synchronize:async(t,a,input,reservationRef)=>{sequence.push('retrieve');assert.equal(t,'token');assert.equal(a,actor);assert.deepEqual(input,manual);assert.deepEqual(reservationRef,ref);assert.notEqual(input,reservationRef);if(['retrieval-failure','uncertain-marker-failure'].includes(scenario))throw Error('Transport unconfirmed');return {batchId,sourceId:v.sourceId,status:scenario==='empty'?'empty':'recorded',persisted:scenario!=='empty',publicationEnabled:scenario==='wrong-result'};},
  finalize:async(t,a,input,state)=>{sequence.push(state);assert.deepEqual(input,manual);if(scenario==='finalization-failure'&&state==='recorded'||scenario==='uncertain-marker-failure'&&state==='uncertain')throw Error('Unconfirmed journal');return {batchId,sourceId:v.sourceId,state};}
 });
 if(['empty','recorded'].includes(scenario)){
  assert.deepEqual(await run('token',actor,v),{...ref,status:scenario,persisted:scenario==='recorded',retryAuthorized:false,publicationEnabled:false});
  assert.deepEqual(sequence,['reserve','verify','retrieve',scenario]);
 }else{
  await assert.rejects(run('token',scenario==='wrong-actor'?session:actor,v));
  const expected=['closed','wrong-actor'].includes(scenario)?[]:['reserve-failure','wrong-receipt'].includes(scenario)?['reserve']:['verification-denied','verification-failure','day-changed'].includes(scenario)?['reserve','verify','uncertain']:scenario==='finalization-failure'?['reserve','verify','retrieve','recorded','uncertain']:['reserve','verify','retrieve','uncertain'];
  assert.deepEqual(sequence,expected);
 }
}
console.log('PASS scheduled orchestration: fresh reservation only, explicit revalidation, exact outcomes and no automatic retries');

 // Invalid receipts must never reach the source, even with otherwise valid credentials.
const receiptBaseline={batchId,sourceId:v.sourceId,scheduleRevision,slotDate:'2026-12-04',state:'reserved',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
for(const receiptPatch of [
 {batchId:session},{sourceId:'other'},{scheduleRevision:session},{slotDate:'2026-12-03'},
 {slotDate:'2026-11-31'},{state:'uncertain'},{state:'recorded'},{executionAuthorized:true},
 {retryAuthorized:true},{publicationEnabled:true},{retryAuthorized:undefined}
]){
 const operations=[];
 const guarded=createScheduledVacancyExecution({enabled:true,schedulerActorId:actor,now:()=>Date.parse('2026-12-04T10:05:00Z'),
  reserve:async()=>{operations.push('reserve');return {...receiptBaseline,...receiptPatch};},
  verifyBeforeRetrieval:async()=>{operations.push('verify');return true;},
  synchronize:async()=>{operations.push('retrieve');throw Error('Unexpected retrieval');},
  finalize:async()=>{operations.push('finalize');throw Error('Unexpected finalization');}
 });
 await assert.rejects(guarded('token',actor,v));
 assert.deepEqual(operations,['reserve']);
}
console.log('PASS scheduled execution rejects malformed, stale and unsafe reservation receipts before retrieval');

 // Invalid synchronization outcomes cannot be finalized as successful or retried.
const outcomeBaseline={batchId,sourceId:v.sourceId,status:'recorded',persisted:true,publicationEnabled:false};
for(const outcomePatch of [
 {batchId:session},{sourceId:'other'},{status:'uncertain'},{status:'reserved'},
 {status:'empty',persisted:true},{status:'recorded',persisted:false},
 {persisted:undefined},{publicationEnabled:true},{publicationEnabled:undefined}
]){
 const operations=[];
 const guarded=createScheduledVacancyExecution({enabled:true,schedulerActorId:actor,now:()=>Date.parse('2026-12-04T10:05:00Z'),
  reserve:async()=>{operations.push('reserve');return {...receiptBaseline};},
  verifyBeforeRetrieval:async()=>{operations.push('verify');return true;},
  synchronize:async()=>{operations.push('retrieve');return {...outcomeBaseline,...outcomePatch};},
  finalize:async(t,a,input,state)=>{operations.push(state);assert.equal(state,'uncertain');assert.deepEqual(input,{batchId,sourceId:v.sourceId,confirmation:true});return {batchId,sourceId:v.sourceId,state};}
 });
 await assert.rejects(guarded('token',actor,v));
 assert.deepEqual(operations,['reserve','verify','retrieve','uncertain']);
}
console.log('PASS invalid scheduled outcomes preserve uncertainty without successful finalization or retry');

 // A successful retrieval does not prove journal finalization succeeded.
for(const badJournal of [null,{batchId:session},{sourceId:'other'},{state:'empty'},{state:'uncertain'},{state:undefined}]){
 const operations=[];
 const execute=createScheduledVacancyExecution({enabled:true,schedulerActorId:actor,now:()=>Date.parse('2026-12-04T10:05:00Z'),
  reserve:async()=>{operations.push('reserve');return {...receiptBaseline};},
  verifyBeforeRetrieval:async()=>{operations.push('verify');return true;},
  synchronize:async()=>{operations.push('retrieve');return {...outcomeBaseline};},
  finalize:async(t,a,input,state)=>{
   assert.equal(t,'token');assert.equal(a,actor);
   assert.deepEqual(input,{batchId,sourceId:v.sourceId,confirmation:true});
   operations.push(state);
   const confirmed={batchId,sourceId:v.sourceId,state};
   return state==='recorded'?(badJournal===null?null:{...confirmed,...badJournal}):confirmed;
  }
 });
 await assert.rejects(execute('token',actor,v),/Unconfirmed journal outcome/);
 assert.deepEqual(operations,['reserve','verify','retrieve','recorded','uncertain']);
}
console.log('PASS mismatched journal confirmations deny success and preserve uncertainty without retrieval replay');

 // Distinct workers must respect the shared reservation boundary, including
 // after an unconfirmed retrieval. The synthetic store models an atomic slot.
for(const firstOutcome of ['recorded','uncertain']){
 const slots=new Set(),operations=[];
 let entered,release;
 const retrievalEntered=new Promise(resolve=>{entered=resolve;});
 const retrievalGate=new Promise(resolve=>{release=resolve;});
 const deps={
  enabled:true,schedulerActorId:actor,now:()=>Date.parse('2026-12-04T10:05:00Z'),
  reserve:async(t,a,input)=>{
   operations.push('reserve');
   const key=input.sourceId+':2026-12-04';
   if(slots.has(key))throw Error('Daily slot already consumed');
   slots.add(key);
   return {...receiptBaseline,batchId:input.batchId};
  },
  verifyBeforeRetrieval:async()=>{operations.push('verify');return true;},
  synchronize:async()=>{operations.push('retrieve');entered();await retrievalGate;if(firstOutcome==='uncertain')throw Error('Retrieval unconfirmed');return {...outcomeBaseline};},
  finalize:async(t,a,input,state)=>{operations.push(state);return {batchId:input.batchId,sourceId:input.sourceId,state};}
 };
 const workerA=createScheduledVacancyExecution(deps),workerB=createScheduledVacancyExecution(deps);
 const first=workerA('token',actor,v);
 // Observe both resolution paths immediately, avoiding unhandled rejection.
 const settled=first.then(value=>({value}),error=>({error}));
 await Promise.race([retrievalEntered,settled.then(()=>{throw Error('First retrieval never entered');})]);
 try{
  await assert.rejects(workerB('token',actor,{...v,batchId:session}),/Daily slot already consumed/);
 }finally{release();}
 const result=await settled;
 if(firstOutcome==='recorded')assert.equal(result.value?.status,'recorded');
 else assert.match(result.error?.message??'',/Retrieval unconfirmed/);
 await assert.rejects(workerB('token',actor,v),/Daily slot already consumed/);
 assert.deepEqual(operations,['reserve','verify','retrieve','reserve',firstOutcome,'reserve']);
 assert.equal(slots.size,1);
}
console.log('PASS concurrent scheduled workers honor shared slot and deny replay after recorded or uncertain outcomes');





import {createScheduledRetrievalVerifier,validateScheduledReference} from '../server/proposals/vacancy-scheduled-authorization.mjs';
const scheduledRef={batchId,sourceId:'fixture',scheduleRevision,slotDate:'2026-12-04'};
assert.throws(()=>validateScheduledReference({...scheduledRef,slotDate:'2026-11-31'}));
assert.throws(()=>validateScheduledReference({...scheduledRef,executionAuthorized:true}));
for(const scenario of ['valid','closed','wrong-actor','wrong-day','missing-slot','wrong-batch','wrong-owner','wrong-revision','terminal','disabled','source-disabled','feed-disabled','permission-expired','unverified','already-persisted','outside-window','future-start','window-closed-during-permission','window-closed-during-commit','final-role-loss','final-session-loss','unsafe-url']){
 let clock=Date.parse('2026-12-04T10:05:00Z'),connections=0,permissionChecks=0,roles=0,sessions=0;
 const statements=[],released=[];
 const row={source_id:'fixture',batch_id:batchId,schedule_revision:scheduleRevision,slot_date:scheduledRef.slotDate,actor_id:actor,state:'reserved',started_at:'2026-12-04T10:04:00.000Z',revision:scheduleRevision,enabled:true,utc_minute:600,origin:'https://jobs.example',permission_reference:'fixture',permission_through:'2026-12-04',import_allowed:true,feed_url:'https://jobs.example/feed.json',retrieval_allowed:true,batch_exists:false};
 const patches={'wrong-batch':{batch_id:session},'wrong-owner':{actor_id:session},'wrong-revision':{revision:session},terminal:{state:'empty'},disabled:{enabled:false},'source-disabled':{import_allowed:false},'feed-disabled':{retrieval_allowed:false},'permission-expired':{permission_through:'2026-12-03'},'already-persisted':{batch_exists:true},'future-start':{started_at:'2026-12-04T10:06:00.000Z'},'unsafe-url':{feed_url:'https://other.example/feed.json'}};
 Object.assign(row,patches[scenario]??{});
 if(scenario==='outside-window')clock=Date.parse('2026-12-04T10:15:00Z');
 const db={release:async discard=>released.push(discard),query:async(q,p)=>{
  statements.push(q);
  if(['begin','commit','rollback'].includes(q)){if(q==='commit'&&scenario==='window-closed-during-commit')clock=Date.parse('2026-12-04T10:15:00Z');return {command:q.toUpperCase()};}
  if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
  if(q.includes('from auth.users'))return {rows:[{id:actor}]};
  if(q.includes('from auth.sessions')){sessions++;return {rows:scenario==='final-session-loss'&&sessions===2?[]:[{id:session}]};}
  if(q.includes('private.is_admin()')){roles++;return {rows:[{actor,active:true,administrator:!(scenario==='final-role-loss'&&roles===2)}]};}
  if(q.startsWith('select d.source_id')){assert.deepEqual(p,['fixture',batchId,scheduleRevision,scheduledRef.slotDate,actor]);assert.ok(q.includes('a.started_at)=(d.batch_id,d.source_id,d.attempt_started_at)'));return {rows:scenario==='missing-slot'?[]:[row]};}
  throw Error('Unexpected authorization SQL');
 }};
 const verify=createScheduledRetrievalVerifier({enabled:scenario!=='closed',schedulerActorId:actor,connect:async()=>{connections++;return db;},now:()=>clock,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:Date.parse('2026-12-05T01:00:00Z')/1000}),verifyPermission:async p=>{permissionChecks++;assert.equal(p.sourceId,'fixture');if(scenario==='window-closed-during-permission')clock=Date.parse('2026-12-04T10:15:00Z');return scenario!=='unverified';}});
 if(scenario==='valid'){assert.equal(await verify('token',actor,scheduledRef),true);assert.deepEqual(released,[false]);assert.equal(permissionChecks,1);assert.equal(roles,2);}
 else{await assert.rejects(verify('token',scenario==='wrong-actor'?session:actor,scenario==='wrong-day'?{...scheduledRef,slotDate:'2026-12-03'}:scheduledRef));if(['closed','wrong-actor','wrong-day'].includes(scenario))assert.equal(connections,0);else if(scenario==='window-closed-during-commit')assert.deepEqual(released,[false]);else assert.deepEqual(released,[true]);}
 assert.ok(statements.every(q=>!/^(insert|update|delete)/i.test(q)));
}
console.log('PASS scheduled retrieval authorization: exact durable slot, live role/session, permission, UTC window and read-only checks');

import {projectScheduledHistory,validateScheduledHistoryFilter,createScheduledExecutionHistory} from '../server/proposals/vacancy-scheduled-execution-history.mjs';
import {createScheduledExecutionHistoryHandler} from '../server/proposals/vacancy-scheduled-execution-history-http.mjs';
const historyFilter={from:'2026-12-01',through:'2026-12-04',limit:1};
const historyRow={sourceId:'fixture',slotDate:'2026-12-04',batchId,scheduleRevision,state:'uncertain',startedAt:'2026-12-04T10:05:00.000001Z',finishedAt:null,actorId:actor,permissionReference:'SECRET'};
const secondHistoryRow={...historyRow,sourceId:'other',batchId:session,state:'recorded',finishedAt:'2026-12-04T10:06:00.000001Z'};
const historyPage=projectScheduledHistory([historyRow,secondHistoryRow],historyFilter);
assert.deepEqual(historyPage.nextCursor,{slotDate:'2026-12-04',sourceId:'fixture'});
assert.deepEqual(historyPage.pageCounts,{reserved:0,uncertain:1,recorded:0,empty:0});
assert.equal(historyPage.records[0].reservationHeld,true);
assert.equal(historyPage.records[0].dailySlotConsumed,true);
assert.ok(!JSON.stringify(historyPage).includes('SECRET'));
assert.ok(!Object.hasOwn(historyPage.records[0],'actorId'));
const terminalHistory=projectScheduledHistory([secondHistoryRow],{...historyFilter,cursor:historyPage.nextCursor});
assert.equal(terminalHistory.records[0].reservationHeld,false);assert.equal(terminalHistory.records[0].dailySlotConsumed,true);
for(const invalid of [{...historyRow,finishedAt:historyRow.startedAt},{...historyRow,slotDate:'2026-12-03'},{...historyRow,state:'retrying'},{...historyRow,startedAt:'2026-12-04T10:05:00Z'}])assert.throws(()=>projectScheduledHistory([invalid],historyFilter));
assert.throws(()=>projectScheduledHistory([secondHistoryRow,historyRow],historyFilter));
assert.throws(()=>validateScheduledHistoryFilter({...historyFilter,actorId:actor}));
assert.throws(()=>validateScheduledHistoryFilter({...historyFilter,from:'2025-01-01'}));
assert.throws(()=>projectScheduledHistory([secondHistoryRow],{...historyFilter,state:'unresolved'}));
const historyOrigin='https://fixture.invalid';
const historyReq=(body,origin=historyOrigin)=>new Request(historyOrigin+'/vacancy-import/scheduled-executions',{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(body)});
for(const [result,status] of [[historyPage,200],[{...historyPage,retryAuthorized:true},503],[{...historyPage,recoveryAuthorized:true},503],[{...historyPage,records:[{...historyPage.records[0],dailySlotConsumed:false}]},503]]){
 const handler=createScheduledExecutionHistoryHandler({enabled:true,origin:historyOrigin,authorizeRequest:async()=>({actorId:actor,allowed:true}),history:async()=>result});
 const response=await handler(historyReq(historyFilter));assert.equal(response.status,status);if(status===200)assert.deepEqual((await response.json()).page,historyPage);
 assert.equal((await handler(historyReq(historyFilter,'https://other.invalid'))).status,403);
}
console.log('PASS scheduled execution monitoring: bounded history, slot retention, minimized records, no retry and recovery authorization');

import {startVacancyScheduledExecutions} from '../client/proposals/vacancy-scheduled-execution-history-view.mjs';
import {createVacancyImportAdminClient} from '../client/proposals/vacancy-import-admin-client.mjs';
const monitorFilter={sourceId:null,from:'2026-12-01',through:'2026-12-04',state:'all',cursor:null,limit:25};
const monitorPage=projectScheduledHistory([historyRow,secondHistoryRow],monitorFilter);
class MonitorNode{
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}
 append(...v){this.children.push(...v);}
 replaceChildren(...v){this.children=v;}
 setAttribute(){}
 addEventListener(k,fn){this.events[k]=fn;}
 click(){if(!this.disabled)this.events.click?.();}
}
const monitorRoot=new MonitorNode('main'),monitorDocument={createElement:t=>new MonitorNode(t)},monitorNodes=(n=monitorRoot)=>[n,...n.children.flatMap(monitorNodes)],monitorFind=(tag,value)=>monitorNodes().find(n=>n.tag===tag&&n.textContent===value),monitorTick=()=>new Promise(r=>setImmediate(r));
let monitorSession={owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'},monitorLocale='en',monitorCalls=0,monitorHold=false,monitorRelease;
const monitorDeps={root:monitorRoot,document:monitorDocument,origin:historyOrigin,getSession:()=>monitorSession,ensureSession:async()=>{},getLocale:()=>monitorLocale,fetchImpl:async(url,o)=>{
 assert.equal(url,historyOrigin+'/vacancy-import/scheduled-executions');assert.deepEqual(JSON.parse(o.body),monitorFilter);monitorCalls++;
 const response=new Response(JSON.stringify({status:'ok',page:{...monitorPage,records:monitorPage.records.map(r=>({...r,actorId:actor,private:'SECRET'}))}}),{headers:{'content-type':'application/json'}});
 if(monitorHold)return new Promise(resolve=>monitorRelease=()=>resolve(response));return response;
}};
assert.equal(startVacancyScheduledExecutions(monitorDeps).sync(),false);
const monitor=startVacancyScheduledExecutions({...monitorDeps,enabled:true});
monitorFind('button','Load executions').click();assert.equal(monitorCalls,0);assert.ok(monitorFind('p','Enter a valid UTC date range of at most 366 days.'));
function fillMonitor(){const dates=monitorNodes().filter(n=>n.type==='date');dates[0].value=monitorFilter.from;dates[0].events.input();dates[1].value=monitorFilter.through;dates[1].events.input();}
fillMonitor();monitorFind('button','Load executions').click();await monitorTick();await monitorTick();
assert.equal(monitorCalls,1);assert.ok(monitorFind('p','Reservation still held'));assert.equal(monitorNodes().filter(n=>n.textContent==='Daily slot consumed').length,2);assert.ok(!monitorNodes().some(n=>n.textContent.includes('SECRET')));assert.ok(!monitorNodes().some(n=>n.textContent===actor));
const staleMonitor=monitorFind('button','Load executions');monitorLocale='zh';monitor.sync();staleMonitor.click();await monitorTick();assert.equal(monitorCalls,1);assert.ok(monitorFind('h3','计划同步执行记录'));
monitorLocale='en';monitor.sync();monitorHold=true;monitorFind('button','Load executions').click();await monitorTick();monitorSession={...monitorSession,generation:2,verifiedAdmin:false};monitor.sync();monitorRelease();await monitorTick();await monitorTick();assert.equal(monitorRoot.children.length,0);monitor.destroy();
monitorSession={...monitorSession,generation:3,verifiedAdmin:true};
for(const patch of [{executionAuthorized:true},{recoveryAuthorized:true},{pageCounts:{...monitorPage.pageCounts,recorded:99}},{records:[{...monitorPage.records[0],dailySlotConsumed:false}]}]){
 const client=createVacancyImportAdminClient({...monitorDeps,enabled:true,fetchImpl:async()=>new Response(JSON.stringify({status:'ok',page:{...monitorPage,...patch}}),{headers:{'content-type':'application/json'}})});
 await assert.rejects(client('scheduledExecutions',monitorFilter));
}
console.log('PASS scheduled execution monitor: protected client validation, date filters, minimized history, stale controls and role loss');

import {createScheduledRecovery,validateScheduledRecovery} from '../server/proposals/vacancy-scheduled-recovery.mjs';
import {createScheduledRecoveryHandler} from '../server/proposals/vacancy-scheduled-recovery-http.mjs';
const recoveryInput={...scheduledRef,confirmation:true};
assert.throws(()=>validateScheduledRecovery({...recoveryInput,confirmation:false}));
assert.throws(()=>validateScheduledRecovery({...recoveryInput,actorId:actor}));
for(const scenario of ['closed','wrong-actor','missing','unresolved','empty','recorded','reconcile','wrong-revision','wrong-owner','missing-recorded','foreign-batch','incomplete','foreign-row','empty-with-batch','final-role-loss']){
 let connections=0,updates=0,roles=0;const queries=[];
 const state=scenario==='empty'||scenario==='empty-with-batch'?'empty':scenario==='recorded'||scenario==='missing-recorded'?'recorded':'uncertain';
 const attemptRow={source_id:'fixture',batch_id:batchId,schedule_revision:scenario==='wrong-revision'?session:scheduleRevision,slot_date:'2026-12-04',actor_id:scenario==='wrong-owner'?session:actor,state};
 const db={release:async()=>{},query:async(q,p)=>{
  queries.push(q);
  if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};
  if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
  if(q.includes('from auth.users'))return {rows:[{id:actor}]};
  if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
  if(q.includes('private.is_admin()')){roles++;return {rows:[{actor,active:true,administrator:!(scenario==='final-role-loss'&&roles===2)}]};}
  if(q.startsWith('select d.source_id')){assert.deepEqual(p,['fixture',batchId,scheduleRevision,'2026-12-04',actor]);return {rows:scenario==='missing'?[]:[attemptRow]};}
  if(q.startsWith('select batch_id,actor_id,feed_source_id'))return {rows:['unresolved','empty','missing-recorded'].includes(scenario)?[]:[{batch_id:batchId,actor_id:scenario==='foreign-batch'?session:actor,feed_source_id:'fixture',expected_rows:1}]};
  if(q.startsWith('select row_index'))return {rows:scenario==='incomplete'?[]:[{row_index:0,outcome:'pending-review',source_id:scenario==='foreign-row'?'other':'fixture'}]};
  if(q.startsWith('update private.vacancy_sync_attempts')){updates++;assert.deepEqual(p,[batchId,'fixture',actor]);return {rows:[{batch_id:batchId,source_id:'fixture',state:'recorded'}]};}
  throw Error('Unexpected scheduled recovery SQL');
 }};
 const recover=createScheduledRecovery({enabled:scenario!=='closed',schedulerActorId:actor,connect:async()=>{connections++;return db;},now:()=>Date.parse('2026-12-05T10:00:00Z'),verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:Date.parse('2026-12-05T11:00:00Z')/1000})});
 if(['missing','unresolved','empty','recorded','reconcile'].includes(scenario)){
  const result=await recover('token',actor,recoveryInput);
  assert.equal(result.status,scenario==='missing'?'not-observed':scenario==='reconcile'?'recorded':scenario);
  assert.equal(result.dailySlotConsumed,scenario==='missing'?null:true);
  assert.equal(result.reservationResolved,['empty','recorded','reconcile'].includes(scenario));
  assert.equal(result.executionAuthorized,false);assert.equal(result.retryAuthorized,false);
  assert.equal(updates,scenario==='reconcile'?1:0);
 }else{
  await assert.rejects(recover('token',scenario==='wrong-actor'?session:actor,recoveryInput));
  if(['closed','wrong-actor'].includes(scenario))assert.equal(connections,0);
  else assert.ok(queries.includes('rollback'));
 }
 assert.ok(!queries.some(q=>/^(delete|insert)|^update private.vacancy_sync_daily_slots/i.test(q)));
}
const recoveryOrigin='https://fixture.invalid',recoveryRequest=new Request(recoveryOrigin+'/vacancy-import/scheduled-recovery',{method:'POST',headers:{origin:recoveryOrigin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(recoveryInput)});
const recoveryHandler=createScheduledRecoveryHandler({enabled:true,origin:recoveryOrigin,authorizeRequest:async()=>({actorId:actor,allowed:true}),recover:async()=>({...scheduledRef,status:'unresolved',dailySlotConsumed:true,reservationResolved:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false,actorId:actor})});
const recoveryResponse=await recoveryHandler(recoveryRequest);assert.equal(recoveryResponse.status,200);assert.ok(!Object.hasOwn(await recoveryResponse.json(),'actorId'));
console.log('PASS scheduled recovery: exact slot, dedicated identity, committed evidence, immutable daily slot and no retry');

for(const scenario of ['closed','wrong-identity','cancel','stale-confirm','unresolved','recorded','role-loss']){
 monitorSession={owner:scenario==='wrong-identity'?session:actor,generation:10,verifiedAdmin:true,accessToken:'a.b.c'};monitorLocale='en';
 let calls=0,release;
 const dashboard=startVacancyScheduledExecutions({...monitorDeps,enabled:true,allowRecovery:scenario!=='closed',schedulerActorId:actor,fetchImpl:async(url,o)=>{
  if(url.endsWith('/scheduled-executions'))return new Response(JSON.stringify({status:'ok',page:monitorPage}),{headers:{'content-type':'application/json'}});
  assert.equal(url,historyOrigin+'/vacancy-import/scheduled-recovery');assert.deepEqual(JSON.parse(o.body),recoveryInput);calls++;
  const status=scenario==='recorded'?'recorded':'unresolved';
  const r={...scheduledRef,status,dailySlotConsumed:true,reservationResolved:status==='recorded',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false,...(status==='recorded'?{counts:{'pending-review':1,duplicate:0,'conflict-review':0,'possible-duplicate-review':0,rejected:0}}:{})};
  const response=new Response(JSON.stringify(r),{headers:{'content-type':'application/json'}});
  if(scenario==='role-loss')return new Promise(resolve=>release=()=>resolve(response));
  return response;
 }});
 fillMonitor();monitorFind('button','Load executions').click();await monitorTick();await monitorTick();
 if(['closed','wrong-identity'].includes(scenario)){assert.equal(monitorFind('button','Reconcile execution'),undefined);assert.equal(calls,0);dashboard.destroy();continue;}
 assert.equal(monitorNodes().filter(n=>n.tag==='button'&&n.textContent==='Reconcile execution').length,1);
 monitorFind('button','Reconcile execution').click();
 const submit=monitorFind('button','Confirm reconciliation'),check=monitorNodes().find(n=>n.type==='checkbox');
 assert.equal(submit.disabled,true);submit.click();assert.equal(calls,0);
 check.checked=true;check.events.change();assert.equal(submit.disabled,false);
 if(scenario==='cancel'){monitorFind('button','Cancel').click();submit.click();assert.equal(calls,0);}
 else if(scenario==='stale-confirm'){monitorLocale='zh';dashboard.sync();submit.click();assert.equal(calls,0);}
 else{
  submit.click();await monitorTick();await monitorTick();assert.equal(calls,1);
  if(scenario==='role-loss'){monitorSession={...monitorSession,generation:11,verifiedAdmin:false};dashboard.sync();release();await monitorTick();await monitorTick();assert.equal(monitorRoot.children.length,0);}
  else{assert.ok(monitorFind('p',scenario==='recorded'?'Committed evidence confirmed. Daily slot remains consumed. Reload history.':'Completion not confirmed. Do not retry retrieval. Reload history.'));assert.equal(monitorFind('button','Reconcile execution'),undefined);}
 }
 dashboard.destroy();
}
console.log('PASS scheduled recovery dashboard: independent gate, exact scheduler identity, confirmation, stale controls and historical evidence only');

import {projectDispatchCandidates,createScheduledDispatcher,createScheduledCandidateSelector} from '../server/proposals/vacancy-scheduler-dispatch.mjs';
const dispatchAt='2026-12-04T10:05:00.000Z',dispatchEnd='2026-12-04T10:15:00.000Z',dispatchNow=()=>Date.parse(dispatchAt);
const dispatchRows=[{source_id:'fixture',revision:scheduleRevision,utc_minute:600},{source_id:'other',revision:session,utc_minute:600}];
const dispatchCandidates=projectDispatchCandidates(dispatchRows,dispatchAt,2);
assert.equal(dispatchCandidates[0].windowEnd,dispatchEnd);
assert.throws(()=>projectDispatchCandidates(dispatchRows,dispatchAt,1));
assert.throws(()=>projectDispatchCandidates([...dispatchRows].reverse(),dispatchAt,2));
assert.throws(()=>projectDispatchCandidates([{...dispatchRows[0],utc_minute:585}],dispatchAt,1));
assert.equal(projectDispatchCandidates([{...dispatchRows[0],utc_minute:1439}],'2026-12-04T23:59:30.000Z',1)[0].windowEnd,'2026-12-05T00:00:00.000Z');
for(const scenario of ['closed','valid','stale','duplicate','oversized','failure','wrong-receipt','window-closed','overlap']){
 let calls=0,selections=0,clock=dispatchNow(),release,ids=0;
 const snapshots={asOf:dispatchAt,candidates:dispatchCandidates,executionAuthorized:false};
 const dispatch=createScheduledDispatcher({enabled:scenario!=='closed',schedulerActorId:actor,maxPerTick:2,now:()=>clock,newBatchId:()=>[batchId,session][ids++],selectCandidates:async(t,a)=>{
  selections++;assert.equal(a,actor);
  if(scenario==='overlap')await new Promise(resolve=>release=resolve);
  if(scenario==='stale')clock+=61000;
  return scenario==='duplicate'?{...snapshots,candidates:[dispatchCandidates[0],dispatchCandidates[0]]}:scenario==='oversized'?{...snapshots,candidates:[...dispatchCandidates,dispatchCandidates[0]]}:snapshots;
 },execute:async(t,a,input)=>{
  calls++;assert.equal(a,actor);assert.equal(input.confirmation,true);
  if(scenario==='failure')throw Error('Uncertain');
  if(scenario==='window-closed')clock=Date.parse(dispatchEnd);
  return {...input,slotDate:'2026-12-04',status:'recorded',persisted:true,retryAuthorized:scenario==='wrong-receipt',publicationEnabled:false};
 }});
 if(['closed','stale','duplicate','oversized'].includes(scenario)){await assert.rejects(dispatch('token'));assert.equal(calls,0);if(scenario==='closed')assert.equal(selections,0);}
 else if(scenario==='overlap'){const first=dispatch('token');await assert.rejects(dispatch('token'));release();assert.equal((await first).records.length,2);assert.equal(selections,1);}
 else{const result=await dispatch('token');assert.equal(result.stopped,scenario!=='valid');assert.equal(result.records.length,scenario==='valid'?2:1);assert.equal(calls,scenario==='valid'?2:1);assert.equal(result.records[0].status,['failure','wrong-receipt'].includes(scenario)?'unconfirmed':'recorded');assert.equal(result.retryAuthorized,false);}
}
let selectorConnections=0;
const selector=createScheduledCandidateSelector({enabled:true,schedulerActorId:actor,maxPerTick:2,now:dispatchNow,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),connect:async()=>{selectorConnections++;return {release:async()=>{},query:async(q,p)=>{
 if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};
 if(q.startsWith('select set_config'))return {rows:[]};
 if(q.includes('from auth.users'))return {rows:[{id:actor}]};
 if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
 if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
 assert.ok(q.includes('not exists(select 1 from private.vacancy_sync_daily_slots'));assert.ok(q.includes("a.state in ('reserved','uncertain')"));assert.deepEqual(p,['2026-12-04',605,2]);return {rows:dispatchRows};
 }};}});
await assert.rejects(selector('token',session));assert.equal(selectorConnections,0);
assert.deepEqual(await selector('token',actor),{asOf:dispatchAt,candidates:dispatchCandidates,executionAuthorized:false});
console.log('PASS scheduler dispatch: bounded candidate selection, exact receipts, overlap denial, no retries and stop on uncertainty');

 // Invalid later identities must be detected before the first source executes.
for(const identityFailure of ['duplicate','invalid','throw']){
 let generated=0,executed=0;
 const dispatch=createScheduledDispatcher({enabled:true,schedulerActorId:actor,maxPerTick:2,now:dispatchNow,
  selectCandidates:async()=>({asOf:dispatchAt,candidates:dispatchCandidates,executionAuthorized:false}),
  newBatchId:()=>{if(++generated===1)return batchId;if(identityFailure==='throw')throw Error('Identity unavailable');return identityFailure==='duplicate'?batchId:'invalid';},
  execute:async(t,a,input)=>{executed++;return {...input,slotDate:'2026-12-04',status:'recorded',persisted:true,retryAuthorized:false,publicationEnabled:false};}
 });
 await assert.rejects(dispatch('token'));
 assert.equal(generated,2);assert.equal(executed,0);
}
console.log('PASS dispatch batch identity preflight rejects invalid, duplicate or unavailable identities before execution');

 // If a later source becomes uncertain, retain earlier confirmed outcomes
 // and never advance to another source or replay a request within the tick.
for(const laterFailure of ['throw','bad-receipt','expired-window','stale-snapshot','clock-regression']){
 let clock=dispatchNow(),generated=0;
 const calls=[],thirdBatch='94000000-0000-4000-8000-000000000099';
 const candidates=[...dispatchCandidates,{sourceId:'third',scheduleRevision:thirdBatch,windowEnd:dispatchEnd}];
 const dispatch=createScheduledDispatcher({enabled:true,schedulerActorId:actor,maxPerTick:3,now:()=>clock,
  selectCandidates:async()=>({asOf:dispatchAt,candidates,executionAuthorized:false}),
  newBatchId:()=>[batchId,session,thirdBatch][generated++],
  execute:async(t,a,input)=>{
   calls.push(input.sourceId);
   const receipt={...input,slotDate:'2026-12-04',status:'recorded',persisted:true,retryAuthorized:false,publicationEnabled:false};
   if(calls.length===1){
    if(laterFailure==='expired-window')clock=Date.parse(dispatchEnd);
    if(laterFailure==='stale-snapshot')clock+=60001;
    if(laterFailure==='clock-regression')clock-=1;
    return receipt;
   }
   if(laterFailure==='throw')throw Error('Second retrieval unconfirmed');
   if(laterFailure==='bad-receipt')return {...receipt,batchId:thirdBatch};
   throw Error('Unexpected additional execution');
  }
 });
 const result=await dispatch('token');
 const attemptedSecond=['throw','bad-receipt'].includes(laterFailure);
 assert.deepEqual(calls,attemptedSecond?['fixture','other']:['fixture']);
 assert.deepEqual(result.records,[{sourceId:'fixture',batchId,status:'recorded'},...(attemptedSecond?[{sourceId:'other',batchId:session,status:'unconfirmed'}]:[])]);
 assert.equal(result.stopped,true);assert.equal(result.retryAuthorized,false);assert.equal(result.publicationEnabled,false);assert.equal(result.executionAuthorized,false);
}
console.log('PASS dispatch preserves earlier confirmed results and stops after later uncertainty or freshness loss');



import {createSchedulerRuntime} from '../server/proposals/vacancy-scheduler-runtime.mjs';
for(const scenario of ['closed','wrong-identity','expired','anonymous','credential-failure','dispatch-failure','bad-receipt','completed','uncertain','overlap','interval']){
 let clock=dispatchNow(),acquisitions=0,dispatches=0,unblock;
 const runtime=createSchedulerRuntime({enabled:scenario!=='closed',schedulerActorId:actor,maxPerTick:1,now:()=>clock,
  acquireCredential:async()=>{acquisitions++;if(scenario==='credential-failure')throw Error('Synthetic private provider error');if(scenario==='overlap')await new Promise(resolve=>unblock=resolve);return 'synthetic-secret';},
  verifyCredential:async()=>({sub:scenario==='wrong-identity'?session:actor,session_id:session,role:'authenticated',is_anonymous:scenario==='anonymous',exp:clock/1000+(scenario==='expired'?-1:3600)}),
  dispatch:async t=>{dispatches++;assert.equal(t,'synthetic-secret');if(scenario==='dispatch-failure')throw Error('Synthetic private database error');return {asOf:new Date(clock).toISOString(),records:[{sourceId:'fixture',batchId,status:scenario==='uncertain'?'unconfirmed':'recorded'}],stopped:scenario==='uncertain',executionAuthorized:false,retryAuthorized:scenario==='bad-receipt',publicationEnabled:false};}
 });
 assert.equal(runtime.health().lastStatus,'never-invoked');
 if(['closed','wrong-identity','expired','anonymous','credential-failure','dispatch-failure','bad-receipt'].includes(scenario)){
  await assert.rejects(runtime.tick(),e=>!e.message.includes('private')&&!e.message.includes('synthetic-secret'));
  assert.equal(runtime.health().lastStatus,scenario==='closed'?'never-invoked':'unconfirmed');
  assert.equal(dispatches,['dispatch-failure','bad-receipt'].includes(scenario)?1:0);
  assert.equal(acquisitions,scenario==='closed'?0:1);
 }else if(scenario==='overlap'){
  const first=runtime.tick();assert.equal(runtime.health().running,true);await assert.rejects(runtime.tick());unblock();assert.equal((await first).status,'completed');assert.equal(acquisitions,1);
 }else{
  const result=await runtime.tick();assert.equal(result.status,scenario==='uncertain'?'unconfirmed':'completed');assert.equal(result.retryAuthorized,false);
  if(scenario==='interval'){await assert.rejects(runtime.tick());clock+=60000;assert.equal((await runtime.tick()).status,'completed');assert.equal(dispatches,2);}
 }
 const health=runtime.health();assert.equal(health.running,false);assert.equal(health.publicationEnabled,false);assert.ok(!JSON.stringify(health).includes('synthetic-secret'));assert.ok(!JSON.stringify(health).includes(actor));assert.ok(!JSON.stringify(health).includes(batchId));
}
console.log('PASS scheduler runtime: disabled boundary, credential identity, interval, overlap, minimized health and uncertainty');

import {createSchedulerCoordination} from '../server/proposals/vacancy-scheduler-coordination.mjs';
for(const scenario of ['closed','wrong-owner','held','interval','success','uncertain','bad-finish','ambiguous-admission']){
 let clock=dispatchNow(),checkouts=0,inserts=0,updates=0,commits=0;
 const queries=[],coordinator=createSchedulerCoordination({enabled:scenario!=='closed',schedulerActorId:actor,now:()=>clock,newInvocationId:()=>batchId,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),connect:async()=>{
  checkouts++;return {release:async()=>{},query:async(q,p)=>{
   queries.push(q);
   if(['begin','commit','rollback'].includes(q)){if(q==='commit'&&++commits===1&&scenario==='ambiguous-admission')throw Error('Commit response lost');return {command:q.toUpperCase()};}
   if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
   if(q.includes('from auth.users'))return {rows:[{id:actor}]};
   if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
   if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
   if(q.startsWith('select exists'))return {rows:[{held:scenario==='held',last_started_at:scenario==='interval'?new Date(clock-1000).toISOString():null}]};
   if(q.startsWith('insert into private.vacancy_scheduler_invocations')){inserts++;assert.deepEqual(p,[batchId,actor,dispatchAt,1]);return {rows:[{invocation_id:batchId,state:'running',max_sources:1}]};}
   if(q.startsWith('update private.vacancy_scheduler_invocations')){updates++;assert.deepEqual(p.slice(0,4),[batchId,actor,dispatchAt,1]);return {rows:[{invocation_id:batchId,state:scenario==='bad-finish'?'running':p[4]}]};}
   throw Error('Unexpected coordination query');
  }};
 }});
 if(['closed','wrong-owner','held','interval','ambiguous-admission'].includes(scenario)){
  await assert.rejects(coordinator.admit('token',scenario==='wrong-owner'?session:actor));
  assert.equal(inserts,scenario==='ambiguous-admission'?1:0);assert.equal(updates,0);
  if(['closed','wrong-owner'].includes(scenario))assert.equal(checkouts,0);
 }else{
  const admission=await coordinator.admit('token',actor);clock+=1000;
  const status=scenario==='uncertain'?'unconfirmed':'completed',counts=scenario==='uncertain'?null:{recorded:1,empty:0,unconfirmed:0};
  if(scenario==='bad-finish')await assert.rejects(coordinator.finish('token',actor,admission,status,counts));
  else assert.deepEqual(await coordinator.finish('token',actor,admission,status,counts),{invocationId:batchId,state:status});
  assert.equal(inserts,1);assert.equal(updates,1);
 }
 assert.ok(!queries.some(q=>/^delete /i.test(q)));
}
for(const scenario of ['admission-failure','success','dispatch-failure','finish-failure','uncertain']){
 let calls=0,finishes=0;const admission={invocationId:batchId,startedAt:dispatchAt,maxSources:1,state:'running'};
 const runtime=createSchedulerRuntime({enabled:true,schedulerActorId:actor,now:dispatchNow,acquireCredential:async()=> 'token',verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),coordination:{
  admit:async()=>{if(scenario==='admission-failure')throw Error('Admission unavailable');return admission;},
  finish:async(t,a,v,status,counts)=>{finishes++;assert.equal(v,admission);if(scenario==='dispatch-failure'){assert.equal(status,'unconfirmed');assert.equal(counts,null);}if(scenario==='finish-failure')throw Error('Commit unconfirmed');return {invocationId:batchId,state:status};}
 },dispatch:async()=>{calls++;if(scenario==='dispatch-failure')throw Error('Unavailable');return {asOf:dispatchAt,records:[{sourceId:'fixture',batchId,status:scenario==='uncertain'?'unconfirmed':'recorded'}],stopped:scenario==='uncertain',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};}});
 if(['success','uncertain'].includes(scenario))assert.equal((await runtime.tick()).status,scenario==='success'?'completed':'unconfirmed');
 else await assert.rejects(runtime.tick());
 assert.equal(calls,scenario==='admission-failure'?0:1);assert.equal(finishes,scenario==='admission-failure'?0:1);
}
console.log('PASS durable global scheduler coordination: admission and interval denial, exact completion, no retry after uncertainty');

import {projectSchedulerHistory,createSchedulerHistory,validateSchedulerHistoryFilter} from '../server/proposals/vacancy-scheduler-history.mjs';
import {createSchedulerHistoryHandler} from '../server/proposals/vacancy-scheduler-history-http.mjs';
const invocationFilter={from:'2026-12-01',through:'2026-12-04',limit:1};
const invocationBlocker={invocationId:session,state:'unconfirmed',startedAt:'2026-11-30T10:05:00.000Z',finishedAt:'2026-11-30T10:06:00.000Z',maxSources:1,counts:null,actorId:actor};
const invocationRow={invocationId:batchId,state:'completed',startedAt:'2026-12-04T10:05:00.000Z',finishedAt:'2026-12-04T10:06:00.000Z',maxSources:2,counts:{recorded:1,empty:1,unconfirmed:0},actorId:actor};
const invocationOlder={...invocationRow,invocationId:scheduleRevision,startedAt:'2026-12-03T10:05:00.000Z',finishedAt:'2026-12-03T10:06:00.000Z'};
const invocationPage=projectSchedulerHistory([invocationRow,invocationOlder],[invocationBlocker],invocationFilter);
assert.equal(invocationPage.globalAdmissionHeld,true);assert.equal(invocationPage.blocker.invocationId,session);assert.equal(invocationPage.blocker.counts,null);
assert.equal(invocationPage.pageCounts.completed,1);assert.deepEqual(invocationPage.nextCursor,{startedAt:invocationRow.startedAt,invocationId:batchId});
assert.ok(!JSON.stringify(invocationPage).includes(actor));assert.equal(invocationPage.recoveryAuthorized,false);
assert.equal(projectSchedulerHistory([], [invocationBlocker], {...invocationFilter,state:'running'}).globalAdmissionHeld,true);
assert.throws(()=>projectSchedulerHistory([invocationRow],[invocationBlocker,invocationBlocker],invocationFilter));
assert.throws(()=>projectSchedulerHistory([{...invocationRow,counts:null}],[],invocationFilter));
assert.throws(()=>projectSchedulerHistory([{...invocationRow,counts:{recorded:3,empty:0,unconfirmed:0}}],[],invocationFilter));
assert.throws(()=>projectSchedulerHistory([{...invocationRow,state:'running',finishedAt:null,counts:null}],[],invocationFilter));
assert.throws(()=>projectSchedulerHistory([invocationOlder,invocationRow],[],invocationFilter));
assert.throws(()=>validateSchedulerHistoryFilter({...invocationFilter,actorId:actor}));
let historyCheckouts=0;
const invocationHistory=createSchedulerHistory({enabled:true,now:()=>Date.parse('2026-12-05T10:00:00Z'),verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:Date.parse('2026-12-05T11:00:00Z')/1000}),connect:async()=>{historyCheckouts++;return {release:async()=>{},query:async(q,p)=>{
 if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};
 if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.includes('from auth.users'))return {rows:[{id:actor}]};
 if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
 if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
 if(q.includes("where state in ('running','unconfirmed') limit 2"))return {rows:[invocationBlocker]};
 assert.ok(q.includes('order by started_at desc,invocation_id desc'));assert.deepEqual(p,['2026-12-01','2026-12-04','all',null,null,2]);return {rows:[invocationRow,invocationOlder]};
 }};}});
assert.deepEqual(await invocationHistory('token',actor,invocationFilter),invocationPage);assert.equal(historyCheckouts,1);
for(const patch of [{},{globalAdmissionHeld:false},{recoveryAuthorized:true},{pageCounts:{...invocationPage.pageCounts,completed:2}}]){
 const handler=createSchedulerHistoryHandler({enabled:true,origin:'https://fixture.invalid',authorizeRequest:async()=>({actorId:actor,allowed:true}),history:async()=>({...invocationPage,...patch})});
 const response=await handler(new Request('https://fixture.invalid/vacancy-import/scheduler-history',{method:'POST',headers:{origin:'https://fixture.invalid',authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(invocationFilter)}));
 assert.equal(response.status,Object.keys(patch).length?503:200);
 if(!Object.keys(patch).length)assert.deepEqual((await response.json()).page,invocationPage);
}
console.log('PASS durable scheduler history: bounded pages, globally held admission, private projection and protected read-only API');

 // A single durable invocation cannot occur at two different timestamps,
 // reappear after its cursor, or be both terminal and globally unresolved.
assert.throws(()=>projectSchedulerHistory([invocationRow,{...invocationOlder,invocationId:batchId}],[],{...invocationFilter,limit:2}),/Duplicate invocation identity/);
assert.throws(()=>projectSchedulerHistory([{...invocationOlder,invocationId:batchId}],[],{...invocationFilter,cursor:{startedAt:invocationRow.startedAt,invocationId:batchId}}),/Duplicate invocation identity/);
assert.throws(()=>projectSchedulerHistory([{...invocationRow,invocationId:session}],[invocationBlocker],invocationFilter),/Inconsistent admission blocker/);
const conflictPage={...invocationPage,records:[{...invocationPage.records[0],invocationId:session}],nextCursor:null};
const conflictHandler=createSchedulerHistoryHandler({enabled:true,origin:'https://fixture.invalid',authorizeRequest:async()=>({actorId:actor,allowed:true}),history:async()=>conflictPage});
const conflictResponse=await conflictHandler(new Request('https://fixture.invalid/vacancy-import/scheduler-history',{method:'POST',headers:{origin:'https://fixture.invalid',authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(invocationFilter)}));
assert.equal(conflictResponse.status,503);assert.deepEqual(await conflictResponse.json(),{status:'unavailable'});
console.log('PASS scheduler history rejects repeated invocation identities and contradictory global admission evidence');

import {startVacancySchedulerHistory} from '../client/proposals/vacancy-scheduler-history-view.mjs';
{
 const root=new MonitorNode('main'),nodes=()=>monitorNodes(root),find=(tag,value)=>nodes().find(n=>n.tag===tag&&n.textContent===value);
 let viewer={owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'},locale='en',calls=0,hold=false,release;
 const filter={...invocationFilter,state:'all',cursor:null,limit:25};
 const page=projectSchedulerHistory([invocationRow],[invocationBlocker],filter);
 const deps={root,document:monitorDocument,origin:historyOrigin,getSession:()=>viewer,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl:async(url,o)=>{
  assert.equal(url,historyOrigin+'/vacancy-import/scheduler-history');assert.deepEqual(JSON.parse(o.body),filter);calls++;
  const response=new Response(JSON.stringify({status:'ok',page:{...page,blocker:{...page.blocker,actorId:actor,private:'SECRET'},records:page.records.map(r=>({...r,private:'SECRET'}))}}),{headers:{'content-type':'application/json'}});
  if(hold)return new Promise(resolve=>release=()=>resolve(response));return response;
 }};
 assert.equal(startVacancySchedulerHistory(deps).sync(),false);assert.equal(calls,0);
 const view=startVacancySchedulerHistory({...deps,enabled:true});
 assert.ok(find('p','Global admission status not confirmed'));
 find('button','Load invocations').click();assert.equal(calls,0);assert.ok(find('p','Enter a valid UTC date range of at most 366 days.'));
 const dates=nodes().filter(n=>n.type==='date');dates[0].value=filter.from;dates[0].events.input();dates[1].value=filter.through;dates[1].events.input();
 find('button','Load invocations').click();await monitorTick();await monitorTick();assert.equal(calls,1);
 assert.ok(find('p','Global admission blocked by unresolved invocation'));assert.ok(find('h4',session));assert.ok(find('h4',batchId));assert.ok(find('p','Outcome counts unknown'));
 assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')||n.textContent===actor));
 assert.deepEqual(nodes().filter(n=>n.tag==='button').map(n=>n.textContent),['Load invocations','Next page']);
 const stale=find('button','Load invocations');locale='zh';view.sync();stale.click();await monitorTick();assert.equal(calls,1);assert.ok(find('h3','调度运行监控'));
 // Locale transitions must preserve the read-only state without issuing another request.
 locale='km';view.sync();
 assert.ok(find('h3','ការតាមដានប្រតិបត្តិការកាលវិភាគ'));
 assert.ok(find('p','ការអនុញ្ញាតសរុបត្រូវបានរារាំងដោយការដំណើរការមិនទាន់ដោះស្រាយ'));
 assert.equal(calls,1);
 locale='en';view.sync();
 // Editing filters must immediately invalidate the old global snapshot and cursor.
 const editedDate=nodes().filter(n=>n.type==='date')[0];
 editedDate.value='2026-12-02';editedDate.events.input();
 assert.ok(find('p','Global admission status not confirmed'));
 assert.equal(find('h4',session),undefined);
 assert.equal(find('h4',batchId),undefined);
 assert.equal(find('button','Next page').disabled,true);
 assert.equal(calls,1);
 editedDate.value=filter.from;editedDate.events.input();
 hold=true;find('button','Load invocations').click();await monitorTick();assert.equal(calls,2);
 viewer={...viewer,generation:2,verifiedAdmin:false};view.sync();release();await monitorTick();await monitorTick();assert.equal(root.children.length,0);
 view.destroy();
}
console.log('PASS scheduler monitoring workspace: global blocker beyond filters, unknown counts, minimized records, read-only controls and session isolation');



 // Clock faults must fail before dispatch and never strand local overlap state.
for(const fault of ['invalid-start','invalid-current','finish-clock-failure']){
 let clock=dispatchNow(),calls=0,finished=false;
 const startClock=clock;
 const runtime=createSchedulerRuntime({enabled:true,schedulerActorId:actor,
  now:()=>{if(finished)throw Error('Synthetic clock unavailable');return fault==='invalid-start'?8640000000000001:clock;},
  acquireCredential:async()=>{if(fault==='invalid-current')clock=NaN;return 'token';},
  verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:startClock/1000+3600}),
  coordination:{admit:async()=>({invocationId:batchId,startedAt:dispatchAt,maxSources:1,state:'running'}),
   finish:async(t,a,v,status)=>{finished=true;return {invocationId:v.invocationId,state:status};}},
  dispatch:async()=>{calls++;return {asOf:dispatchAt,records:[],stopped:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};}
 });
 if(fault==='finish-clock-failure'){
  assert.equal((await runtime.tick()).status,'completed');
  assert.equal(calls,1);
 }else{await assert.rejects(runtime.tick());assert.equal(calls,0);}
 assert.equal(runtime.health().running,false);
 assert.equal(runtime.health().lastFinished,null);
 assert.equal(runtime.health().retryAuthorized,false);
}
console.log('PASS scheduler runtime clock fault isolation');

{
 const admission={invocationId:session,startedAt:dispatchAt,maxSources:1,state:'running'};
 const item={ordinal:0,batchId,sourceId:'fixture',scheduleRevision,slotDate:'2026-12-04'};
 for(const scenario of ['closed','foreign-actor','wrong-day','wrong-ordinal','missing-binding','future-binding','wrong-receipt','success','lost-commit']){
  let checkouts=0,writes=0;
  const coordinator=createSchedulerCoordination({enabled:scenario!=='closed',schedulerActorId:actor,now:dispatchNow,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),connect:async()=>{checkouts++;return {release:async()=>{},query:async(q,p)=>{
   if(['begin','commit','rollback'].includes(q)){if(q==='commit'&&scenario==='lost-commit')throw Error('Commit unavailable');return {command:q.toUpperCase()};}
   if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
   if(q.includes('from auth.users'))return {rows:[{id:actor}]};
   if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
   if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
   assert.ok(q.startsWith('insert into private.vacancy_scheduler_dispatch_items'));assert.ok(q.includes("i.state='running'"));assert.ok(q.includes('count(*)'));assert.ok(q.includes('exists(select 1 from private.vacancy_scheduler_worker_bindings w where w.invocation_id=i.invocation_id and w.started_at=i.started_at and w.bound_at<=$10::timestamptz)'));writes++;
   assert.deepEqual(p,[session,actor,dispatchAt,1,0,batchId,'fixture',scheduleRevision,'2026-12-04',dispatchAt]);
   return {rows:['missing-binding','future-binding'].includes(scenario)?[]:[{invocation_id:session,ordinal:0,batch_id:batchId,source_id:scenario==='wrong-receipt'?'other':'fixture',schedule_revision:scheduleRevision,slot_date:'2026-12-04'}]};
  }};}});
  const ref=scenario==='wrong-day'?{...item,slotDate:'2026-12-05'}:scenario==='wrong-ordinal'?{...item,ordinal:1}:item;
  if(scenario==='success')assert.deepEqual(await coordinator.recordIntent('token',actor,admission,ref),{invocationId:session,...item});
  else await assert.rejects(coordinator.recordIntent('token',scenario==='foreign-actor'?session:actor,admission,ref));
  assert.equal(writes,['success','missing-binding','future-binding','wrong-receipt','lost-commit'].includes(scenario)?1:0);
  assert.equal(checkouts,writes);
 }
 for(const scenario of ['confirmed','denied','exception','window-closed']){
  let writes=0,executions=0,clock=dispatchNow();
  const dispatch=createScheduledDispatcher({enabled:true,schedulerActorId:actor,maxPerTick:1,now:()=>clock,newBatchId:()=>batchId,selectCandidates:async()=>({asOf:dispatchAt,candidates:[dispatchCandidates[0]],executionAuthorized:false}),execute:async(t,a,input)=>{assert.equal(writes,1);executions++;return {...input,slotDate:item.slotDate,status:'recorded',persisted:true,retryAuthorized:false,publicationEnabled:false};}});
  const outcome=await dispatch('token',async intent=>{writes++;assert.deepEqual(intent,item);if(scenario==='exception')throw Error('Unconfirmed evidence');if(scenario==='window-closed')clock=Date.parse(dispatchEnd);return scenario!=='denied';});
  assert.equal(writes,1);assert.equal(executions,scenario==='confirmed'?1:0);assert.equal(outcome.records[0].status,scenario==='confirmed'?'recorded':'unconfirmed');assert.equal(outcome.retryAuthorized,false);
 }
}
console.log('PASS dispatch intent admission: exact evidence, ownership, ambiguous commit, pre-execution denial and expiry');

import {projectInvocationEvidence,createInvocationEvidenceInspector} from '../server/proposals/vacancy-scheduler-reconciliation.mjs';
{
 const ref={invocationId:session,startedAt:dispatchAt},inv={...ref,actorId:actor,state:'unconfirmed',maxSources:1};
 const item={invocationId:session,ordinal:0,batchId,sourceId:'fixture',scheduleRevision,slotDate:'2026-12-04',plannedAt:dispatchAt};
 const attempt={batchId,sourceId:'fixture',actorId:actor,startedAt:dispatchAt,state:'recorded'};
 const slot={batchId,sourceId:'fixture',scheduleRevision,slotDate:item.slotDate,exactAttempt:true};
 const batch={batchId,actorId:actor,sourceId:'fixture',expectedRows:1};
 const rows=[{row_index:0,outcome:'pending-review',source_id:'fixture'}];
 const recorded={...item,attempt,slot,batch,rows};
 for(const [status,evidence] of [
  ['recorded',recorded],
  ['committed-pending-reconciliation',{...recorded,attempt:{...attempt,state:'uncertain'}}],
  ['empty',{...recorded,attempt:{...attempt,state:'empty'},batch:null,rows:[]}],
  ['unresolved',{...recorded,attempt:{...attempt,state:'reserved'},batch:null,rows:[]}],
  ['not-observed',{...item,attempt:null,slot:null,batch:null,rows:[]}]
 ]){
  const page=projectInvocationEvidence(inv,[evidence],ref);assert.equal(page.records[0].status,status);assert.equal(page.everyObservedIntentTerminal,['recorded','empty'].includes(status));assert.equal(page.admissionHeld,true);
  for(const key of ['workerTerminationVerified','reconciliationAuthorized','admissionReleaseAuthorized','executionAuthorized','retryAuthorized','publicationEnabled'])assert.equal(page[key],false);
  assert.ok(!JSON.stringify(page).includes(actor));
 }
 assert.equal(projectInvocationEvidence(inv,[],ref).everyObservedIntentTerminal,false);
 for(const invalid of [
  {...recorded,ordinal:1},{...recorded,attempt:{...attempt,actorId:session}},{...recorded,slot:{...slot,exactAttempt:false}},{...recorded,slot:{...slot,scheduleRevision:session}},
  {...recorded,attempt:null},{...recorded,batch:null,rows:[]},{...recorded,batch:{...batch,expectedRows:2}},{...recorded,rows:[{...rows[0],source_id:'other'}]},
  {...recorded,attempt:{...attempt,state:'empty'}}
 ])assert.throws(()=>projectInvocationEvidence(inv,[invalid],ref));
 let checkouts=0;const queries=[];
 const inspector=createInvocationEvidenceInspector({enabled:true,now:dispatchNow,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),connect:async()=>{checkouts++;return {release:async()=>{},query:async(q,p)=>{
  queries.push(q);
  if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};
  if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
  if(q.includes('from auth.users'))return {rows:[{id:actor}]};
  if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
  if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
  if(q.includes('from private.vacancy_scheduler_invocations where')){assert.deepEqual(p,[session,dispatchAt]);return {rows:[inv]};}
  if(q.includes('from private.vacancy_scheduler_dispatch_items where'))return {rows:[item]};
  if(q.includes('from private.vacancy_sync_daily_slots d where'))return {rows:[slot]};
  if(q.includes('from private.vacancy_sync_attempts where'))return {rows:[attempt]};
  if(q.includes('from private.vacancy_import_batches where'))return {rows:[batch]};
  if(q.includes('from private.vacancy_import_review_rows where'))return {rows};
  throw Error('Unexpected evidence query');
 }};}});
 assert.deepEqual(await inspector('token',actor,ref),projectInvocationEvidence(inv,[recorded],ref));assert.equal(checkouts,1);
 assert.ok(!queries.some(q=>/^(update|insert|delete|truncate) /i.test(q)));
}
console.log('PASS interrupted invocation evidence: exact historical identities, full committed rows, no inferred termination or unlock');

import {generateKeyPairSync as makeSupervisorKeyPair,sign as signSupervisorAttestation} from 'node:crypto';
import {createWorkerTerminationVerifier,terminationSigningBytes} from '../server/proposals/vacancy-scheduler-termination.mjs';
{
 const key=makeSupervisorKeyPair('ed25519'),other=makeSupervisorKeyPair('ed25519');
 const ref={invocationId:session,startedAt:dispatchAt};
 const binding={...ref,workerRunId:batchId,supervisorId:actor};
 const payload={...binding,evidenceId:scheduleRevision,terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',permanentTermination:true,executionAuthorityRevoked:true,inFlightWorkDrained:true};
 const envelope=p=>({payload:p,signature:signSupervisorAttestation(null,terminationSigningBytes(p),key.privateKey).toString('base64url')});
 const valid=envelope(payload);
 for(const scenario of ['closed','valid','binding-mismatch','foreign-invocation','foreign-worker','foreign-supervisor','wrong-key','tampered','stale','future','not-permanent','not-revoked','not-drained','unknown-field','provider-error']){
  let reads=0,attestations=0;
  const verifyTermination=createWorkerTerminationVerifier({enabled:scenario!=='closed',supervisorId:actor,publicKey:key.publicKey.export({type:'spki',format:'pem'}),now:()=>Date.parse(scenario==='stale'?'2026-12-04T10:06:16.000Z':scenario==='future'?'2026-12-04T10:05:14.000Z':'2026-12-04T10:05:20.000Z'),
   loadWorkerBinding:async r=>{reads++;assert.deepEqual(r,ref);return scenario==='binding-mismatch'?{...binding,startedAt:'2026-12-04T10:00:00.000Z'}:binding;},
   loadAttestation:async b=>{attestations++;assert.deepEqual(b,binding);
    if(scenario==='provider-error')throw Error('Private supervisor diagnostic');
    if(scenario==='foreign-invocation')return envelope({...payload,invocationId:batchId});
    if(scenario==='foreign-worker')return envelope({...payload,workerRunId:session});
    if(scenario==='foreign-supervisor')return envelope({...payload,supervisorId:session});
    if(scenario==='wrong-key')return {...valid,signature:signSupervisorAttestation(null,terminationSigningBytes(payload),other.privateKey).toString('base64url')};
    if(scenario==='tampered')return {...valid,payload:{...payload,evidenceId:session}};
    if(scenario==='not-permanent')return {...valid,payload:{...payload,permanentTermination:false}};
    if(scenario==='not-revoked')return {...valid,payload:{...payload,executionAuthorityRevoked:false}};
    if(scenario==='not-drained')return {...valid,payload:{...payload,inFlightWorkDrained:false}};
    if(scenario==='unknown-field')return {...valid,payload:{...payload,unexpected:true}};
    return valid;
   }
  });
  if(scenario==='valid'){
   const result=await verifyTermination(ref);
   assert.equal(result.workerTerminationVerified,true);assert.equal(result.evidenceId,scheduleRevision);
   for(const k of ['reconciliationAuthorized','admissionReleaseAuthorized','executionAuthorized','retryAuthorized','publicationEnabled'])assert.equal(result[k],false);
   assert.ok(!Object.hasOwn(result,'workerRunId'));assert.ok(!Object.hasOwn(result,'signature'));
  }else await assert.rejects(verifyTermination(ref),e=>!e.message.includes('Private supervisor diagnostic'));
  assert.equal(reads,scenario==='closed'?0:1);
  assert.equal(attestations,['closed','binding-mismatch'].includes(scenario)?0:1);
 }
}
console.log('PASS independent supervisor termination: pinned signature, exact worker binding, fresh evidence and no release authorization');

import {createWorkerBindingStore} from '../server/proposals/vacancy-scheduler-worker-binding.mjs';
{
 const ref={invocationId:session,startedAt:dispatchAt};
 const binding={...ref,workerRunId:batchId,supervisorId:scheduleRevision};
 for(const scenario of ['closed','foreign-actor','foreign-supervisor','invalid-worker','extra-field','missing-invocation','wrong-worker-receipt','lost-commit','success','load-mismatch']){
  let checkouts=0,writes=0,reads=0;const queries=[];
  const store=createWorkerBindingStore({enabled:scenario!=='closed',schedulerActorId:actor,supervisorId:scheduleRevision,now:dispatchNow,
   verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),
   connect:async()=>{checkouts++;return {release:async()=>{},query:async(q,p)=>{
    queries.push(q);
    if(['begin','commit','rollback'].includes(q)){if(q==='commit'&&scenario==='lost-commit')throw Error('Synthetic commit loss');return {command:q.toUpperCase()};}
    if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
    if(q.includes('from auth.users'))return {rows:[{id:actor}]};
    if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
    if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
    if(q.startsWith('insert into private.vacancy_scheduler_worker_bindings')){
     writes++;assert.deepEqual(p,[session,dispatchAt,actor,batchId,scheduleRevision,dispatchAt]);
     return {rows:scenario==='missing-invocation'?[]:[scenario==='wrong-worker-receipt'?{...binding,workerRunId:session}:binding]};
    }
    if(q.includes('from private.vacancy_scheduler_worker_bindings where')){
     reads++;assert.deepEqual(p,[session,dispatchAt]);return {rows:[scenario==='load-mismatch'?{...binding,supervisorId:actor}:binding]};
    }
    throw Error('Unexpected worker binding query');
   }};}
  });
  if(scenario==='success'){
   assert.deepEqual(await store.bind('token',actor,binding),binding);
   assert.deepEqual(await store.load('token',actor,ref),binding);
   assert.equal(writes,1);assert.equal(reads,1);assert.equal(checkouts,2);
  }else if(scenario==='load-mismatch'){
   await assert.rejects(store.load('token',actor,ref));assert.equal(reads,1);assert.equal(writes,0);
  }else{
   const input=scenario==='foreign-supervisor'?{...binding,supervisorId:actor}:scenario==='invalid-worker'?{...binding,workerRunId:'invalid'}:scenario==='extra-field'?{...binding,extra:true}:binding;
   await assert.rejects(store.bind('token',scenario==='foreign-actor'?session:actor,input));
   const reaches=['missing-invocation','wrong-worker-receipt','lost-commit'].includes(scenario)?1:0;
   assert.equal(writes,reaches);assert.equal(checkouts,reaches);assert.equal(reads,0);
  }
  assert.ok(!queries.some(q=>/^(update|delete|truncate) /i.test(q)));
 }
}
console.log('PASS durable worker binding: exact identities, preflight denial, insert-only evidence and ambiguous commit refusal');


{
 const ref={invocationId:session,startedAt:dispatchAt},binding={...ref,workerRunId:batchId,supervisorId:actor};
 for(const scenario of ['closed','wrong-actor','wrong-supervisor','wrong-invocation','no-binding','lost-commit','success']){
  let writes=0,loads=0;
  const store=createWorkerBindingStore({enabled:scenario!=='closed',schedulerActorId:actor,supervisorId:actor,now:dispatchNow,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),connect:async()=>({release:async()=>{},query:async(q,p)=>{
   if(['begin','commit','rollback'].includes(q)){if(q==='commit'&&scenario==='lost-commit')throw Error('Commit response lost');return {command:q.toUpperCase()};}
   if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
   if(q.includes('from auth.users'))return {rows:[{id:actor}]};
   if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
   if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
   if(q.startsWith('insert into private.vacancy_scheduler_worker_bindings')){
    writes++;assert.ok(q.includes("i.state='running'"));assert.ok(q.includes('not exists(select 1 from private.vacancy_scheduler_dispatch_items'));assert.deepEqual(p,[session,dispatchAt,actor,batchId,actor,dispatchAt]);
    return {rows:scenario==='no-binding'?[]:[scenario==='wrong-invocation'?{...binding,invocationId:batchId}:binding]};
   }
   if(q.includes('from private.vacancy_scheduler_worker_bindings where')){loads++;assert.deepEqual(p,[session,dispatchAt]);return {rows:[binding]};}
   throw Error('Unexpected binding query');
  }})});
  if(scenario==='success'){assert.deepEqual(await store.bind('token',actor,binding),binding);assert.deepEqual(await store.load('token',actor,ref),binding);}
  else await assert.rejects(store.bind('token',scenario==='wrong-actor'?session:actor,scenario==='wrong-supervisor'?{...binding,supervisorId:session}:binding));
  assert.equal(writes,['closed','wrong-actor','wrong-supervisor'].includes(scenario)?0:1);assert.equal(loads,scenario==='success'?1:0);
 }
 for(const scenario of ['confirmed','missing','mismatched','failed']){
  let bound=0,dispatched=0,finished=0;
  const runtime=createSchedulerRuntime({enabled:true,schedulerActorId:actor,now:dispatchNow,acquireCredential:async()=> 'token',verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),coordination:{admit:async()=>({...ref,maxSources:1,state:'running'}),finish:async(t,a,v,status)=>{finished++;return {invocationId:v.invocationId,state:status};}},bindWorker:async(t,a,r)=>{bound++;assert.deepEqual(r,ref);if(scenario==='failed')throw Error('Unconfirmed commit');return scenario==='missing'?null:scenario==='mismatched'?{...binding,startedAt:'2026-12-04T10:00:00.000Z'}:binding;},dispatch:async()=>{dispatched++;assert.equal(bound,1);return {asOf:dispatchAt,records:[],stopped:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};}});
  if(scenario==='confirmed')assert.equal((await runtime.tick()).status,'completed');else await assert.rejects(runtime.tick());
  assert.equal(bound,1);assert.equal(dispatched,scenario==='confirmed'?1:0);assert.equal(finished,1);
 }
}
console.log('PASS durable supervisor worker binding: exact identity, private insert-only scope, confirmed commit required before dispatch');

import {prepareReconciliationAudit,createReconciliationReview} from '../server/proposals/vacancy-scheduler-reconciliation-review.mjs';
{
 const ref={invocationId:session,startedAt:dispatchAt},review={...ref,reviewId:batchId,confirmation:true};
 const flags={reconciliationAuthorized:false,admissionReleaseAuthorized:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
 const item={ordinal:0,batchId,sourceId:'fixture',scheduleRevision,slotDate:dispatchAt.slice(0,10),plannedAt:dispatchAt,status:'empty',counts:null,dailySlotConsumed:true};
 const evidence={...ref,scope:'private-scheduler-reconciliation-evidence',admissionHeld:true,state:'unconfirmed',everyObservedIntentTerminal:true,maxSources:1,records:[item],...flags};
 const termination={...ref,evidenceId:scheduleRevision,terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',workerTerminationVerified:true,...flags};
 const reviewedAt='2026-12-04T10:05:20.000Z';
 const a=prepareReconciliationAudit(evidence,termination,review,reviewedAt);
 assert.equal(a.recordedCount,0);assert.equal(a.emptyCount,1);assert.match(a.evidenceDigest,/^[0-9a-f]{64}$/);
 assert.deepEqual(prepareReconciliationAudit(evidence,termination,review,reviewedAt),a);
 const changed=prepareReconciliationAudit({...evidence,records:[{...item,batchId:session}]},termination,review,reviewedAt);
 assert.notEqual(changed.evidenceDigest,a.evidenceDigest);

 const validCounts={'pending-review':1,duplicate:0,'conflict-review':0,'possible-duplicate-review':0,rejected:0};
 const recordedItem={...item,status:'recorded',counts:validCounts};
 const recordedAudit=prepareReconciliationAudit({...evidence,records:[recordedItem]},termination,review,reviewedAt);
 assert.equal(recordedAudit.recordedCount,1);assert.equal(recordedAudit.emptyCount,0);
 assert.equal(prepareReconciliationAudit({...evidence,records:[{...recordedItem,counts:Object.fromEntries(Object.entries(validCounts).reverse())}]},termination,review,reviewedAt).evidenceDigest,recordedAudit.evidenceDigest);
 for(const counts of [null,{}, {...validCounts,rejected:-1},{...validCounts,rejected:200},{...validCounts,extra:0},{...validCounts,'pending-review':0},{...validCounts,rejected:0.5}]){
  assert.throws(()=>prepareReconciliationAudit({...evidence,records:[{...recordedItem,counts}]},termination,review,reviewedAt));
 }
 assert.throws(()=>prepareReconciliationAudit({...evidence,records:[{...item,counts:validCounts}]},termination,review,reviewedAt));
 const nextItem={...item,ordinal:1,batchId:session,sourceId:'other'};
 for(const second of [{...nextItem,batchId:item.batchId},{...nextItem,sourceId:item.sourceId}]){
  assert.throws(()=>prepareReconciliationAudit({...evidence,maxSources:2,records:[item,second]},termination,review,reviewedAt));
 }
 assert.throws(()=>prepareReconciliationAudit({...evidence,maxSources:2,records:[{...item,plannedAt:'2026-12-04T10:05:09.000Z'},nextItem]},termination,review,reviewedAt));

 for(const e of [{...evidence,admissionHeld:false},{...evidence,records:[]},{...evidence,records:[{...item,status:'not-observed'}]},{...evidence,records:[{...item,dailySlotConsumed:false}]},{...evidence,records:[{...item,plannedAt:'2026-12-04T10:05:11.000Z'}]},{...evidence,retryAuthorized:true}]){
  assert.throws(()=>prepareReconciliationAudit(e,termination,review,reviewedAt));
 }
 for(const t of [{...termination,workerTerminationVerified:false},{...termination,invocationId:batchId},{...termination,admissionReleaseAuthorized:true},{...termination,observedAt:'2026-12-04T10:05:21.000Z'}])assert.throws(()=>prepareReconciliationAudit(evidence,t,review,reviewedAt));
 assert.throws(()=>prepareReconciliationAudit(evidence,termination,review,'2026-12-04T10:06:16.000Z'));
 assert.throws(()=>prepareReconciliationAudit(evidence,termination,{...review,confirmation:false},reviewedAt));
 let connects=0,loads=0;
 const deps={reviewerId:session,schedulerActorId:actor,supervisorId:scheduleRevision,connect:async()=>{connects++;throw Error('Must not connect');},loadAttestation:async()=>{loads++;throw Error('Must not load');},verifyCredential:async()=>({}),now:dispatchNow};
 assert.throws(()=>createReconciliationReview({...deps,enabled:true,reviewerId:actor}));
 const disabled=createReconciliationReview(deps);await assert.rejects(disabled('token',session,review));
 const restricted=createReconciliationReview({...deps,enabled:true});
 await assert.rejects(restricted('token',actor,review));await assert.rejects(restricted('token',session,{...review,confirmation:false}));
 assert.equal(connects,0);assert.equal(loads,0);
}
console.log('PASS independent reconciliation audit preparation: deterministic digest, exact terminal evidence, fresh termination and reviewer preflight');

{
 const ref={invocationId:session,startedAt:dispatchAt},review={...ref,reviewId:batchId,confirmation:true};
 const binding={...ref,workerRunId:batchId,supervisorId:scheduleRevision};
 const payload={...binding,evidenceId:scheduleRevision,terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',permanentTermination:true,executionAuthorityRevoked:true,inFlightWorkDrained:true};
 const key=makeSupervisorKeyPair('ed25519'),signature=signSupervisorAttestation(null,terminationSigningBytes(payload),key.privateKey).toString('base64url');
 const now=()=>Date.parse('2026-12-04T10:05:20.000Z');
 const item={invocationId:session,ordinal:0,batchId,sourceId:'fixture',scheduleRevision,slotDate:dispatchAt.slice(0,10),plannedAt:dispatchAt};
 for(const scenario of ['success','binding-changed','duplicate-audit','wrong-audit-receipt','commit-loss']){
  let checkouts=0,writes=0;const releases=[],commits=[],rollbacks=[];
  const run=createReconciliationReview({enabled:true,reviewerId:session,schedulerActorId:actor,supervisorId:scheduleRevision,publicKey:key.publicKey.export({type:'spki',format:'pem'}),now,
   verifyCredential:async()=>({sub:session,session_id:batchId,role:'authenticated',is_anonymous:false,exp:now()/1000+3600}),
   loadAttestation:async b=>{assert.deepEqual(b,binding);return {payload,signature};},
   connect:async()=>{const tx=++checkouts;return {release:async discard=>{releases.push([tx,discard]);},query:async(q,p)=>{
    if(q==='begin')return {command:'BEGIN'};
    if(q==='commit'){commits.push(tx);if(tx===2&&scenario==='commit-loss')throw Error('Synthetic lost commit');return {command:'COMMIT'};}
    if(q==='rollback'){rollbacks.push(tx);return {command:'ROLLBACK'};}
    if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
    if(q.includes('from auth.users'))return {rows:[{id:session}]};
    if(q.includes('from auth.sessions'))return {rows:[{id:batchId}]};
    if(q.includes('private.is_admin()'))return {rows:[{actor:session,active:true,administrator:true}]};
    if(q.includes('from private.vacancy_scheduler_worker_bindings where')){
     assert.deepEqual(p,[ref.invocationId,ref.startedAt]);
     return {rows:tx===1?[binding]:[{worker_run_id:scenario==='binding-changed'?actor:binding.workerRunId,supervisor_id:binding.supervisorId}]};
    }
    if(q.includes('from private.vacancy_scheduler_invocations where'))return {rows:[{...ref,actorId:actor,state:'unconfirmed',maxSources:1}]};
    if(q.includes('from private.vacancy_scheduler_dispatch_items where'))return {rows:[item]};
    if(q.includes('from private.vacancy_sync_attempts where'))return {rows:[{batchId,sourceId:'fixture',actorId:actor,state:'empty',startedAt:dispatchAt}]};
    if(q.includes('from private.vacancy_sync_daily_slots d where'))return {rows:[{batchId,sourceId:'fixture',scheduleRevision,slotDate:item.slotDate,exactAttempt:true}]};
    if(q.includes('from private.vacancy_import_batches where')||q.includes('from private.vacancy_import_review_rows where'))return {rows:[]};
    if(q.startsWith('insert into private.vacancy_scheduler_reconciliation_reviews')){
     writes++;assert.deepEqual(p.slice(0,8),[batchId,session,dispatchAt,session,scheduleRevision,payload.terminatedAt,payload.observedAt,new Date(now()).toISOString()]);
     assert.match(p[8],/^[0-9a-f]{64}$/);assert.deepEqual(p.slice(9),[0,1]);
     if(scenario==='duplicate-audit')throw Error('Synthetic unique conflict');
     return {rows:[{review_id:scenario==='wrong-audit-receipt'?actor:p[0],invocation_id:p[1],evidence_id:p[4],evidence_digest:p[8]}]};
    }
    throw Error('Unexpected reconciliation transaction query');
   }};}
  });
  if(scenario==='success'){
   const result=await run('token',session,review);assert.equal(result.status,'review-recorded');assert.equal(result.reviewId,batchId);assert.equal(result.admissionHeld,true);
   for(const k of ['reconciliationAuthorized','admissionReleaseAuthorized','executionAuthorized','retryAuthorized','publicationEnabled'])assert.equal(result[k],false);
  }else await assert.rejects(run('token',session,review));
  assert.equal(checkouts,2);assert.equal(writes,scenario==='binding-changed'?0:1);
  assert.deepEqual(commits,['success','commit-loss'].includes(scenario)?[1,2]:[1]);
  assert.deepEqual(rollbacks,scenario==='success'?[]:[2]);
  assert.deepEqual(releases,[[1,false],[2,scenario!=='success']]);
 }
}
console.log('PASS signed reconciliation audit transaction: binding recheck, exact insert, duplicate denial and ambiguous commit disposal');


import {createReconciliationReviewHandler,createIntegratedReconciliationReview} from '../server/proposals/vacancy-scheduler-reconciliation-review-http.mjs';
import {createReconciliationReceipt,projectReconciliationReceipt,reviewFlags} from '../server/proposals/vacancy-scheduler-reconciliation-receipt.mjs';
{
 const origin='https://fixture.invalid',ref={invocationId:session,startedAt:dispatchAt,reviewId:batchId};
 const record={...ref,reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:'a'.repeat(64),recordedCount:1,emptyCount:0,reviewerId:actor,private:'SECRET'};
 const historical=projectReconciliationReceipt(record,ref),absent=projectReconciliationReceipt(null,ref);
 const success={...ref,status:'review-recorded',admissionHeld:true,workerTerminationVerified:true,...reviewFlags};
 for(const bad of [{...record,reviewId:session},{...record,evidenceDigest:'invalid'},{...record,recordedCount:6},{...record,recordedCount:0},{...record,reviewedAt:'2026-12-04T10:06:16.000Z'}])assert.throws(()=>projectReconciliationReceipt(bad,ref));
 for(const [scenario,expected] of [['closed',503],['cross-origin',403],['get',405],['query',400],['unknown',404],['no-token',401],['wrong-actor',403],['rate-limit',429],['invalid-confirmation',400],['extra-field',400],['oversized',400],['receipt-only',503],['review-only',503],['bad-review',503],['bad-receipt',503],['bad-digest',503],['review',200],['receipt',200],['absent',200]]){
  let calls=0;
  const receiptMode=['receipt','absent','review-only','bad-receipt','bad-digest'].includes(scenario);
  const handler=createReconciliationReviewHandler({enabled:scenario!=='closed',origin,reviewerId:actor,authorizeRequest:async()=>({actorId:scenario==='wrong-actor'?session:actor,allowed:scenario!=='rate-limit'}),
   review:scenario==='receipt-only'?null:async(t,a,input)=>{calls++;assert.equal(a,actor);assert.deepEqual(input,{...ref,confirmation:true});return {...success,private:'SECRET',...(scenario==='bad-review'?{admissionReleaseAuthorized:true}:{})};},
   receipt:scenario==='review-only'?null:async(t,a,input)=>{calls++;assert.equal(a,actor);assert.deepEqual(input,ref);return {...(scenario==='absent'?absent:historical),private:'SECRET',...(scenario==='bad-receipt'?{retryAuthorized:true}:scenario==='bad-digest'?{evidenceDigest:'invalid'}:{})};}
  });
  const route=scenario==='unknown'?'/unknown':'/vacancy-import/scheduler-reconciliation-'+(receiptMode?'receipt':'review');
  const body=receiptMode?ref:{...ref,confirmation:scenario!=='invalid-confirmation',...(scenario==='extra-field'?{actorId:actor}:scenario==='oversized'?{padding:'a'.repeat(1024)}:{})};
  const headers={origin:scenario==='cross-origin'?'https://other.invalid':origin,'content-type':'application/json',...(scenario==='no-token'?{}:{authorization:'Bearer a.b.c'})};
  const response=await handler(new Request(origin+route+(scenario==='query'?'?x=1':''),{method:scenario==='get'?'GET':'POST',headers,...(scenario==='get'?{}:{body:JSON.stringify(body)})}));
  assert.equal(response.status,expected,scenario);assert.equal(response.headers.get('cache-control'),'no-store, private');
  const result=await response.json();assert.ok(!JSON.stringify(result).includes('SECRET'));
  assert.equal(calls,['bad-review','bad-receipt','bad-digest','review','receipt','absent'].includes(scenario)?1:0);
  if(expected===200){assert.deepEqual(result,scenario==='review'?success:scenario==='receipt'?historical:absent);for(const k of Object.keys(reviewFlags))assert.equal(result[k],false);}
 }
 for(const scenario of ['closed','foreign','recorded','absent','commit-loss','duplicate-row','session-revoked','admin-revoked','rollback-loss']){
  let queries=0,sessionChecks=0,adminChecks=0,commits=0,rollbacks=0;const releases=[];
  const lookup=createReconciliationReceipt({enabled:scenario!=='closed',reviewerId:actor,now:dispatchNow,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600}),connect:async()=>({release:async discard=>{releases.push(discard);},query:async(q,p)=>{
   if(['begin','commit','rollback'].includes(q)){if(q==='commit'){commits++;if(scenario==='commit-loss')throw Error('Lost commit');}if(q==='rollback'){rollbacks++;if(scenario==='rollback-loss')throw Error('Lost rollback');}return {command:q.toUpperCase()};}
   if(q.startsWith('select set_config'))return {rows:[]};
   if(q.includes('from auth.users'))return {rows:[{id:actor}]};
   if(q.includes('from auth.sessions')){sessionChecks++;return {rows:scenario==='session-revoked'&&sessionChecks===2?[]:[{id:session}]};}
   if(q.includes('private.is_admin()')){adminChecks++;return {rows:[{actor,active:true,administrator:!(scenario==='admin-revoked'&&adminChecks===2)}]};}
   assert.ok(q.startsWith('select invocation_id'));assert.ok(q.includes('reviewer_id=$4::uuid'));assert.deepEqual(p,[session,dispatchAt,batchId,actor]);queries++;return {rows:scenario==='absent'?[]:['duplicate-row','rollback-loss'].includes(scenario)?[record,record]:[record]};
  }})});
  if(scenario==='recorded'||scenario==='absent')assert.deepEqual(await lookup('token',actor,ref),scenario==='recorded'?historical:absent);
  else await assert.rejects(lookup('token',scenario==='foreign'?session:actor,ref));
  const preflight=['closed','foreign'].includes(scenario),success=['recorded','absent'].includes(scenario);
  assert.equal(queries,preflight?0:1);
  assert.equal(commits,success||scenario==='commit-loss'?1:0);
  assert.equal(rollbacks,preflight||success?0:1);
  assert.deepEqual(releases,preflight?[]:[!success]);
 }
}
console.log('PASS reconciliation API and historical receipt boundaries: independent gates, exact reviewer, minimized outcomes and no retry');

{
 const origin='https://fixture.invalid',ref={invocationId:session,startedAt:dispatchAt,reviewId:batchId};
 const record={...ref,reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:'a'.repeat(64),recordedCount:1,emptyCount:0};
 for(const [scenario,expected] of [['disabled',503],['receipt-disabled',503],['review-disabled',503],['invalid-token',403],['lock-busy',403],['rate-limited',429],['malformed-limit',403],['limit-commit-loss',403],['unlock-loss',403],['session-revoked',503],['recorded',200],['absent',200]]){
  let connects=0,debits=0,lookups=0;const commits=[],rollbacks=[],releases=[],locks=[];
  const handler=createIntegratedReconciliationReview({enabled:scenario!=='disabled',allowReview:false,allowReceipt:scenario!=='receipt-disabled',origin,reviewerId:actor,now:dispatchNow,
   verifyCredential:async token=>{assert.equal(token,'a.b.c');if(scenario==='invalid-token')throw Error('Invalid fixture token');return {sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:dispatchNow()/1000+3600};},
   connect:async()=>{const tx=++connects;return {release:async discard=>{releases.push([tx,discard]);},query:async(q,p)=>{
    if(q.startsWith('select pg_try_advisory_lock')){assert.equal(tx,1);assert.deepEqual(p,['pkaajobs:account-access:'+actor]);locks.push('acquire');return {rows:[{acquired:scenario!=='lock-busy'}]};}
    if(q.startsWith('select pg_advisory_unlock')){assert.equal(tx,1);assert.deepEqual(p,['pkaajobs:account-access:'+actor]);locks.push('release');return {rows:[{released:scenario!=='unlock-loss'}]};}
    if(q==='begin')return {command:'BEGIN'};
    if(q==='commit'){commits.push(tx);if(tx===1&&scenario==='limit-commit-loss')throw Error('Unconfirmed rate debit');return {command:'COMMIT'};}
    if(q==='rollback'){rollbacks.push(tx);return {command:'ROLLBACK'};}
    if(q.startsWith('select set_config'))return {rows:[]};
    if(q.includes('from auth.users')){assert.ok(tx===1||tx===2);assert.deepEqual(p,[actor]);return {rows:[{id:actor}]};}
    if(q.includes('from auth.sessions')){assert.ok(tx===1||tx===2);assert.deepEqual(p,[session,actor]);return {rows:scenario==='session-revoked'&&tx===2?[]:[{id:session}]};}
    if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};
    if(q==='select private.consume_account_access_rate_limit() as allowed'){assert.equal(tx,1);debits++;return {rows:[{allowed:scenario==='malformed-limit'?'true':scenario!=='rate-limited'}]};}
    assert.equal(tx,2);assert.ok(q.startsWith('select invocation_id'));assert.deepEqual(p,[session,dispatchAt,batchId,actor]);lookups++;return {rows:scenario==='absent'?[]:[record]};
   }};}
  });
  const path='/vacancy-import/scheduler-reconciliation-'+(scenario==='review-disabled'?'review':'receipt');
  const response=await handler(new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(ref)}));
  assert.equal(response.status,expected,scenario);
  const result=await response.json();
  if(expected===200)assert.deepEqual(result,projectReconciliationReceipt(scenario==='absent'?null:record,ref));
  else assert.deepEqual(Object.keys(result),['status']);
  const preflight=['disabled','receipt-disabled','review-disabled','invalid-token'].includes(scenario);
  const success=['recorded','absent'].includes(scenario),second=success||scenario==='session-revoked';
  assert.equal(connects,preflight?0:second?2:1);
  assert.equal(debits,preflight||scenario==='lock-busy'?0:1);
  assert.equal(lookups,success?1:0);
  assert.deepEqual(locks,preflight?[]:['lock-busy','limit-commit-loss'].includes(scenario)?['acquire']:['acquire','release']);
  assert.deepEqual(commits,preflight||['lock-busy','malformed-limit'].includes(scenario)?[]:success?[1,2]:[1]);
  assert.deepEqual(rollbacks,['malformed-limit','limit-commit-loss'].includes(scenario)?[1]:scenario==='session-revoked'?[2]:[]);
  assert.deepEqual(releases,preflight?[]:second?[[1,false],[2,!success]]:[[1,['limit-commit-loss','unlock-loss'].includes(scenario)]]);
 }
}
console.log('PASS integrated reconciliation rate-limit debit, lock quarantine, session recheck and receipt-only boundary');


{
 const origin='https://fixture.invalid',ref={invocationId:session,startedAt:dispatchAt,reviewId:batchId};
 const flags={reconciliationAuthorized:false,admissionReleaseAuthorized:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
 const review={...ref,status:'review-recorded',admissionHeld:true,workerTerminationVerified:true,...flags};
 const receipt={...ref,status:'review-recorded',historicalOnly:true,workerTerminationVerified:true,reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:'a'.repeat(64),recordedCount:1,emptyCount:0,...flags};
 const absent={...ref,status:'not-observed',historicalOnly:true,workerTerminationVerified:false,...flags};
 for(const [kind,result,valid] of [
  ['schedulerReconciliationReview',review,true],
  ['schedulerReconciliationReview',{...review,admissionHeld:false},false],
  ['schedulerReconciliationReview',{...review,workerTerminationVerified:false},false],
  ['schedulerReconciliationReview',{...review,reviewId:session},false],
  ['schedulerReconciliationReceipt',receipt,true],
  ['schedulerReconciliationReceipt',absent,true],
  ['schedulerReconciliationReceipt',{...absent,workerTerminationVerified:true},false],
  ['schedulerReconciliationReceipt',{...receipt,historicalOnly:false},false],
  ['schedulerReconciliationReceipt',{...receipt,evidenceDigest:'A'.repeat(64)},false],
  ['schedulerReconciliationReceipt',{...receipt,recordedCount:0},false],
  ['schedulerReconciliationReceipt',{...receipt,reviewedAt:'2026-12-04T10:06:16.000Z'},false],
  ['schedulerReconciliationReceipt',{...receipt,admissionReleaseAuthorized:true},false]
 ]){
  const isReview=kind==='schedulerReconciliationReview',input=isReview?{...ref,confirmation:true}:ref;
  let calls=0;
  const client=createVacancyImportAdminClient({enabled:true,origin,getSession:()=>({owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'}),ensureSession:async()=>{},fetchImpl:async(url,o)=>{
   calls++;assert.equal(url,origin+'/vacancy-import/scheduler-reconciliation-'+(isReview?'review':'receipt'));assert.deepEqual(JSON.parse(o.body),input);return new Response(JSON.stringify({...result,private:'SECRET'}),{headers:{'content-type':'application/json'}});
  }});
  if(valid){const value=await client(kind,input);assert.deepEqual(value,result);assert.ok(!JSON.stringify(value).includes('SECRET'));}
  else await assert.rejects(client(kind,input));
  assert.equal(calls,1);
 }
}
console.log('PASS administrator reconciliation client: exact audit identity, historical evidence validation, minimized responses and no release authority');

import {startVacancySchedulerReconciliation} from '../client/proposals/vacancy-scheduler-reconciliation-view.mjs';
// Explicit deterministic lock provider for single-process synthetic UI fixtures.
const reconciliationFixtureLocks={request:async(name,options,callback)=>callback({name,mode:'exclusive'})};
{
 class ConsentNode{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;this.checked=false;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  addEventListener(k,fn){this.events[k]=fn;}
  click(){if(!this.disabled)this.events.click?.();}
 }
 const root=new ConsentNode('main'),all=(n=root)=>[n,...n.children.flatMap(all)],find=(tag,value)=>all().find(n=>n.tag===tag&&n.textContent===value);
 let stored=null,calls=0;
 const view=startVacancySchedulerReconciliation({getLocks:()=>reconciliationFixtureLocks,enabled:true,allowReview:true,allowReceipt:true,reviewerId:actor,origin:'https://fixture.invalid',root,document:{createElement:t=>new ConsentNode(t)},getSession:()=>({owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'}),ensureSession:async()=>{},makeId:()=>batchId,getStorage:()=>({getItem:()=>stored,setItem:(k,v)=>{stored=v;},removeItem:()=>{stored=null;}}),fetchImpl:async(url,o)=>{
  calls++;assert.equal(url,'https://fixture.invalid/vacancy-import/scheduler-reconciliation-review');
  const ref={invocationId:scheduleRevision,startedAt:dispatchAt,reviewId:batchId};
  assert.deepEqual(JSON.parse(o.body),{...ref,confirmation:true});
  return new Response(JSON.stringify({...ref,status:'review-recorded',admissionHeld:true,workerTerminationVerified:true,...reviewFlags}),{headers:{'content-type':'application/json'}});
 }});
 const fields=()=>all().filter(n=>n.type==='text'),consent=()=>all().find(n=>n.type==='checkbox');
 function edit(index,value){const input=fields()[index];input.value=value;input.events.input();}
 edit(0,session);edit(1,dispatchAt);consent().checked=true;
 edit(0,scheduleRevision);assert.equal(consent().checked,false);
 find('button','Record review').click();assert.equal(calls,0);assert.equal(stored,null);
 // Each editable reference field independently invalidates existing consent.
 consent().checked=true;edit(1,'2026-12-05T00:00:00.000Z');assert.equal(consent().checked,false);
 find('button','Record review').click();assert.equal(calls,0);assert.equal(stored,null);
 consent().checked=true;edit(1,dispatchAt);assert.equal(consent().checked,false);
 consent().checked=true;edit(2,batchId);assert.equal(consent().checked,false);
 find('button','Record review').click();assert.equal(calls,0);assert.equal(stored,null);
 consent().checked=true;find('button','Record review').click();
 await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);assert.deepEqual(JSON.parse(stored),{invocationId:scheduleRevision,startedAt:dispatchAt,reviewId:batchId});
 assert.ok(find('button','Check historical receipt'));assert.equal(find('button','Record review'),undefined);
 view.destroy();assert.equal(root.children.length,0);
 // A pending review must remain recoverable after the write gate closes.
 const recoveredRef={invocationId:scheduleRevision,startedAt:dispatchAt,reviewId:batchId};
 let receiptCalls=0,receiptMode='absent',finishReceipt=null,viewer={owner:actor,generation:2,verifiedAdmin:true,accessToken:'a.b.c'};
 const recovery=startVacancySchedulerReconciliation({getLocks:()=>reconciliationFixtureLocks,enabled:true,allowReview:false,allowReceipt:true,reviewerId:actor,origin:'https://fixture.invalid',root,document:{createElement:t=>new ConsentNode(t)},getSession:()=>viewer,ensureSession:async()=>{},makeId:()=>{throw Error('Receipt-only mode must not generate review identities');},getStorage:()=>({getItem:()=>stored,setItem:()=>{throw Error('Receipt-only mode must not write pending references');},removeItem:()=>{stored=null;}}),fetchImpl:async(url,o)=>{
  receiptCalls++;assert.equal(url,'https://fixture.invalid/vacancy-import/scheduler-reconciliation-receipt');assert.deepEqual(JSON.parse(o.body),recoveredRef);
  const receipt=receiptMode==='absent'?{...recoveredRef,status:'not-observed',historicalOnly:true,workerTerminationVerified:false,...reviewFlags}:{...recoveredRef,status:'review-recorded',historicalOnly:true,workerTerminationVerified:true,reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:'a'.repeat(64),recordedCount:1,emptyCount:0,...reviewFlags};
  if(receiptMode==='mismatch')receipt.reviewId=session;
  if(receiptMode==='deferred')await new Promise(resolve=>{finishReceipt=resolve;});
  return new Response(JSON.stringify(receipt),{headers:{'content-type':'application/json'}});
 }});
 assert.ok(find('p',recoveredRef.reviewId));assert.ok(find('button','Check historical receipt'));assert.equal(find('button','Record review'),undefined);
 const tick=async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));};
 for(const mode of ['absent','mismatch']){
  receiptMode=mode;find('button','Check historical receipt').click();await tick();
  assert.deepEqual(JSON.parse(stored),recoveredRef);assert.equal(find('button','Record review'),undefined);assert.ok(find('p',recoveredRef.reviewId));
 }
 // An in-flight response from a revoked session must not clear recovery storage or render evidence.
 receiptMode='deferred';
 const staleLookup=find('button','Check historical receipt');
 staleLookup.click();staleLookup.click();await tick();
 assert.equal(receiptCalls,3);assert.equal(typeof finishReceipt,'function');
 viewer={...viewer,verifiedAdmin:false};recovery.sync();assert.equal(root.children.length,0);assert.deepEqual(JSON.parse(stored),recoveredRef);
 viewer={...viewer,owner:session,generation:3,verifiedAdmin:true};recovery.sync();assert.equal(root.children.length,0);
 finishReceipt();await tick();assert.equal(root.children.length,0);assert.deepEqual(JSON.parse(stored),recoveredRef);
 viewer={...viewer,owner:actor,generation:4,verifiedAdmin:true};recovery.sync();
 assert.ok(find('p',recoveredRef.reviewId));assert.equal(find('dd','a'.repeat(64)),undefined);
 // Simulate another tab replacing the pending reference while a receipt is in flight.
 receiptMode='deferred';finishReceipt=null;find('button','Check historical receipt').click();await tick();
 assert.equal(receiptCalls,4);assert.equal(typeof finishReceipt,'function');
 const competingRef={...recoveredRef,reviewId:session};
 assert.notEqual(competingRef.reviewId,recoveredRef.reviewId);
 stored=JSON.stringify(competingRef);
 finishReceipt();await tick();
 assert.deepEqual(JSON.parse(stored),competingRef);
 assert.ok(find('p',recoveredRef.reviewId));assert.equal(find('dd','a'.repeat(64)),undefined);
 assert.equal(find('button','Record review'),undefined);
 // Restore the original fixture reference explicitly; only its matching receipt may clear it.
 stored=JSON.stringify(recoveredRef);
 receiptMode='confirmed';find('button','Check historical receipt').click();await tick();
 assert.equal(receiptCalls,5);assert.equal(stored,null);assert.ok(find('dd','a'.repeat(64)));assert.equal(find('button','Record review'),undefined);
 recovery.destroy();assert.equal(root.children.length,0);
}
console.log('PASS reconciliation review consent reset on edited reference; renewed consent and exact recovery identity required');

{
 class RecoveryWarningNode{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.attributes={};}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,fn){this.events[k]=fn;}
 }
 const root=new RecoveryWarningNode('main'),all=(n=root)=>[n,...n.children.flatMap(all)];
 let calls=0,mode='error';
 const ref={invocationId:scheduleRevision,startedAt:dispatchAt,reviewId:batchId};
 const view=startVacancySchedulerReconciliation({getLocks:()=>reconciliationFixtureLocks,enabled:true,allowReview:true,allowReceipt:true,reviewerId:actor,origin:'https://fixture.invalid',root,document:{createElement:t=>new RecoveryWarningNode(t)},getSession:()=>({owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'}),ensureSession:async()=>{},getStorage:()=>{throw Error('storage unavailable');},fetchImpl:async(url,o)=>{
  calls++;assert.equal(url,'https://fixture.invalid/vacancy-import/scheduler-reconciliation-receipt');assert.deepEqual(JSON.parse(o.body),ref);
  if(mode==='error')throw Error('fixture transport unavailable');
  const receipt=mode==='absent'?{...ref,status:'not-observed',historicalOnly:true,workerTerminationVerified:false,...reviewFlags}:{...ref,status:'review-recorded',historicalOnly:true,workerTerminationVerified:true,reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:'a'.repeat(64),recordedCount:1,emptyCount:0,...reviewFlags};
  return new Response(JSON.stringify(receipt),{headers:{'content-type':'application/json'}});
 }});
 const warning=()=>all().find(n=>n.attributes.role==='alert');
 assert.match(warning().textContent,/new reviews blocked/);
 for(const input of all().filter(n=>n.type==='text')){
  input.value=input.maxLength===24?dispatchAt:session;input.events.input();
  assert.match(warning().textContent,/new reviews blocked/);
 }
 assert.equal(all().some(n=>n.tag==='button'&&n.textContent==='Record review'),false);
 assert.equal(calls,0);
 const fields=all().filter(n=>n.type==='text');
 for(const [i,value] of [ref.invocationId,ref.startedAt,ref.reviewId].entries()){fields[i].value=value;fields[i].events.input();}
 for(const outcome of ['error','absent','recorded']){
  mode=outcome;
  const lookup=all().find(n=>n.tag==='button'&&n.textContent==='Check historical receipt');
  lookup.events.click();
  assert.match(warning().textContent,/new reviews blocked/);
  await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
  assert.match(warning().textContent,/new reviews blocked/);
  assert.equal(all().some(n=>n.tag==='button'&&n.textContent==='Record review'),false);
  const status=all().find(n=>n.attributes.role==='status').textContent;
  assert.match(status,outcome==='error'?/Receipt unavailable/:outcome==='absent'?/No matching receipt observed/:/Historical audit recorded/);
 }
 assert.equal(calls,3);assert.ok(all().some(n=>n.tag==='dd'&&n.textContent==='a'.repeat(64)));
 view.destroy();assert.equal(root.children.length,0);
}
console.log('PASS reconciliation recovery storage warning persists during reference edits without write authority');


{
 class CompetingReservationNode{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.attributes={};}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,fn){this.events[k]=fn;}
 }
 const competing={invocationId:session,startedAt:dispatchAt,reviewId:session};
 assert.notEqual(competing.reviewId,batchId);
 for(const scenario of ['occupied-before-submit','replaced-on-write','corrupt-on-write','lock-unavailable','lock-contended']){
  const root=new CompetingReservationNode('main'),all=(n=root)=>[n,...n.children.flatMap(all)];
  let stored=null,writes=0,removes=0,calls=0;
  const view=startVacancySchedulerReconciliation({getLocks:()=>scenario==='lock-unavailable'?undefined:scenario==='lock-contended'?{request:async(name,options,callback)=>{assert.equal(options.mode,'exclusive');assert.equal(options.ifAvailable,true);return callback(null);}}:reconciliationFixtureLocks,enabled:true,allowReview:true,allowReceipt:true,reviewerId:actor,origin:'https://fixture.invalid',root,document:{createElement:t=>new CompetingReservationNode(t)},getSession:()=>({owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'}),ensureSession:async()=>{},makeId:()=>batchId,getStorage:()=>({getItem:()=>stored,setItem:()=>{writes++;stored=scenario==='corrupt-on-write'?'invalid-json':JSON.stringify(competing);},removeItem:()=>{removes++;stored=null;}}),fetchImpl:async()=>{calls++;throw Error('Unexpected review transport');}});
  const fields=all().filter(n=>n.type==='text');
  for(const [i,value] of [scheduleRevision,dispatchAt].entries()){fields[i].value=value;fields[i].events.input();}
  all().find(n=>n.type==='checkbox').checked=true;
  if(scenario==='occupied-before-submit')stored=JSON.stringify(competing);
  all().find(n=>n.tag==='button'&&n.textContent==='Record review').events.click();
  await new Promise(r=>setImmediate(r));
  assert.equal(calls,0);assert.equal(removes,0);
  assert.equal(writes,['replaced-on-write','corrupt-on-write'].includes(scenario)?1:0);
  assert.equal(all().some(n=>n.tag==='button'&&n.textContent==='Record review'),false);
  if(scenario==='corrupt-on-write'){
   assert.equal(stored,'invalid-json');
   assert.match(all().find(n=>n.attributes.role==='alert').textContent,/new reviews blocked/);
  }else if(scenario.startsWith('lock-')){
   assert.equal(stored,null);
   assert.match(all().find(n=>n.attributes.role==='alert').textContent,/new reviews blocked/);
  }else{
   assert.deepEqual(JSON.parse(stored),competing);
   assert.ok(all().some(n=>n.tag==='p'&&n.textContent===competing.reviewId));
  }
  view.destroy();assert.equal(root.children.length,0);
 }
}
console.log('PASS competing or corrupt recovery reservation blocks review transport and preserves storage');


{
 class RevokedLockNode{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  addEventListener(k,fn){this.events[k]=fn;}
 }
 const ref={invocationId:scheduleRevision,startedAt:dispatchAt,reviewId:batchId};
 for(const operation of ['reserve','clear']){
  for(const transition of ['logout','generation','destroy']){
   const root=new RevokedLockNode('main'),all=(n=root)=>[n,...n.children.flatMap(all)];
   let stored=operation==='clear'?JSON.stringify(ref):null,writes=0,removes=0,calls=0,grant=null;
   let viewer={owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'};
   const locks={request:async(name,options,callback)=>{
    assert.equal(name,'pkaajobs:scheduler-reconciliation-pending:v1:'+actor);
    assert.deepEqual(options,{mode:'exclusive',ifAvailable:true});
    await new Promise(resolve=>{grant=resolve;});
    return callback({name,mode:'exclusive'});
   }};
   const view=startVacancySchedulerReconciliation({getLocks:()=>locks,enabled:true,allowReview:true,allowReceipt:true,reviewerId:actor,origin:'https://fixture.invalid',root,document:{createElement:t=>new RevokedLockNode(t)},getSession:()=>viewer,ensureSession:async()=>{},makeId:()=>batchId,getStorage:()=>({getItem:()=>stored,setItem:(k,v)=>{writes++;stored=v;},removeItem:()=>{removes++;stored=null;}}),fetchImpl:async(url,o)=>{
    calls++;assert.equal(operation,'clear');assert.equal(url,'https://fixture.invalid/vacancy-import/scheduler-reconciliation-receipt');assert.deepEqual(JSON.parse(o.body),ref);
    return new Response(JSON.stringify({...ref,status:'review-recorded',historicalOnly:true,workerTerminationVerified:true,reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:'a'.repeat(64),recordedCount:1,emptyCount:0,...reviewFlags}),{headers:{'content-type':'application/json'}});
   }});
   if(operation==='reserve'){
    const fields=all().filter(n=>n.type==='text');
    for(const [i,value] of [ref.invocationId,ref.startedAt].entries()){fields[i].value=value;fields[i].events.input();}
    all().find(n=>n.type==='checkbox').checked=true;
   }
   all().find(n=>n.tag==='button'&&n.textContent===(operation==='reserve'?'Record review':'Check historical receipt')).events.click();
   await new Promise(r=>setImmediate(r));
   assert.equal(typeof grant,'function');assert.equal(writes,0);assert.equal(removes,0);
   if(transition==='destroy')view.destroy();
   else {viewer={...viewer,...(transition==='logout'?{verifiedAdmin:false}:{generation:2})};view.sync();}
   grant();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
   assert.equal(writes,0);assert.equal(removes,0);assert.equal(calls,operation==='clear'?1:0);
   assert.equal(stored,operation==='clear'?JSON.stringify(ref):null);
   assert.equal(all().some(n=>n.tag==='dd'&&n.textContent==='a'.repeat(64)),false);
   if(transition!=='generation')assert.equal(root.children.length,0);
   view.destroy();
  }
 }
}
console.log('PASS delayed recovery lock cannot reserve or clear after logout, generation change or destroy');

{
 class CommittedLockNode{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  addEventListener(k,fn){this.events[k]=fn;}
 }
 const ref={invocationId:scheduleRevision,startedAt:dispatchAt,reviewId:batchId};
 for(const transition of ['logout','generation','destroy']){
  const root=new CommittedLockNode('main'),all=(n=root)=>[n,...n.children.flatMap(all)];
  let stored=null,writes=0,removes=0,calls=0,unlock=null;
  let viewer={owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'};
  const locks={request:async(name,options,callback)=>{
   assert.equal(name,'pkaajobs:scheduler-reconciliation-pending:v1:'+actor);
   assert.deepEqual(options,{mode:'exclusive',ifAvailable:true});
   callback({name,mode:'exclusive'});
   await new Promise(resolve=>{unlock=resolve;});
  }};
  const opts={enabled:true,allowReview:true,allowReceipt:true,reviewerId:actor,origin:'https://fixture.invalid',document:{createElement:t=>new CommittedLockNode(t)},root,getSession:()=>viewer,ensureSession:async()=>{},makeId:()=>batchId,getStorage:()=>({getItem:()=>stored,setItem:(k,v)=>{writes++;stored=v;},removeItem:()=>{removes++;stored=null;}}),fetchImpl:async()=>{calls++;throw Error('Unexpected review transport');}};
  const view=startVacancySchedulerReconciliation({...opts,getLocks:()=>locks});
  const fields=all().filter(n=>n.type==='text');
  for(const [i,value] of [ref.invocationId,ref.startedAt].entries()){fields[i].value=value;fields[i].events.input();}
  all().find(n=>n.type==='checkbox').checked=true;
  all().find(n=>n.tag==='button'&&n.textContent==='Record review').events.click();
  await new Promise(r=>setImmediate(r));
  assert.equal(typeof unlock,'function');assert.equal(writes,1);assert.deepEqual(JSON.parse(stored),ref);assert.equal(calls,0);
  if(transition==='destroy')view.destroy();
  else {viewer={...viewer,...(transition==='logout'?{verifiedAdmin:false}:{generation:2})};view.sync();}
  unlock();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
  assert.equal(calls,0);assert.equal(writes,1);assert.equal(removes,0);assert.deepEqual(JSON.parse(stored),ref);
  if(transition!=='generation')assert.equal(root.children.length,0);
  view.destroy();
  viewer={...viewer,generation:3,verifiedAdmin:true};
  const recovered=startVacancySchedulerReconciliation({...opts,getLocks:()=>reconciliationFixtureLocks});
  assert.ok(all().some(n=>n.tag==='p'&&n.textContent===ref.reviewId));
  assert.equal(all().some(n=>n.tag==='button'&&n.textContent==='Record review'),false);
  assert.ok(all().some(n=>n.tag==='button'&&n.textContent==='Check historical receipt'));
  assert.equal(calls,0);assert.equal(removes,0);
  recovered.destroy();
 }
}
console.log('PASS committed recovery reservation survives session revocation before lock completion without review transport');


console.log('PASS receipt-only reconciliation recovery preserves pending identity on absent or mismatched receipts and clears only matching confirmed audit');

