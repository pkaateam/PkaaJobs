import assert from 'node:assert/strict';
import {withVacancySyncJournal,createVacancySyncJournal} from '../server/proposals/vacancy-sync-journal.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',batchId='94000000-0000-4000-8000-000000000003',sourceId='fixture',input={batchId,sourceId,confirmation:true};
let states=[],reads=0,fail=false,blocked=false;
const deps={journal:async(t,a,v,state)=>{states.push(state);if(blocked&&state==='reserved')throw Error('Conflict');return {batchId,sourceId,state};},synchronize:async()=>{reads++;if(fail)throw Error('Uncertain');return {batchId,sourceId,status:'empty',persisted:false,publicationEnabled:false};}};
await assert.rejects(withVacancySyncJournal(deps)('token',actor,input));
const run=withVacancySyncJournal({...deps,enabled:true});
blocked=true;await assert.rejects(run('token',actor,input));assert.equal(reads,0);
blocked=false;states=[];assert.equal((await run('token',actor,input)).status,'empty');assert.deepEqual(states,['reserved','empty']);
states=[];fail=true;await assert.rejects(run('token',actor,input));assert.deepEqual(states,['reserved','uncertain']);
const now=()=>Date.parse('2026-12-04T00:00:00Z');let calls=[],current=null,allowed=true;
const client={release:async()=>{},query:async(q,p)=>{calls.push(q);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};if(q.startsWith('select s.source_id'))return {rows:allowed?[{source_id:sourceId}]:[]};if(q.startsWith('insert into private.vacancy_sync_attempts')){if(current)throw Error('Duplicate');current='reserved';return {rows:[{batch_id:batchId,source_id:sourceId,state:current}]};}if(q.startsWith('select batch_id,actor_id'))return {rows:[]};if(q.startsWith('update private.vacancy_sync_attempts')){if(current!=='reserved')return {rows:[]};current=p[3];return {rows:[{batch_id:batchId,source_id:sourceId,state:current}]};}throw Error('Unexpected SQL');}};
const journal=createVacancySyncJournal({enabled:true,connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})});
allowed=false;await assert.rejects(journal('token',actor,input,'reserved'));allowed=true;
assert.equal((await journal('token',actor,input,'reserved')).state,'reserved');await assert.rejects(journal('token',actor,input,'reserved'));await assert.rejects(journal('token',actor,input,'recorded'));
assert.equal((await journal('token',actor,input,'empty')).state,'empty');assert.ok(calls.every(q=>!q.includes('public.jobs')));
// A reservation whose commit receipt is uncertain must never trigger retrieval.
// A malformed completion receipt must never be presented as a completed sync.
for(const ambiguousReservation of ['wrong-batch','wrong-source','wrong-state','throw']){
 const trace=[];let retrievals=0;
 const attempt=withVacancySyncJournal({enabled:true,journal:async(t,a,v,state)=>{
  trace.push(state);
  if(ambiguousReservation==='throw')throw Error('Reservation receipt unavailable');
  return {batchId:ambiguousReservation==='wrong-batch'?session:batchId,sourceId:ambiguousReservation==='wrong-source'?'other':sourceId,state:ambiguousReservation==='wrong-state'?'recorded':state};
 },synchronize:async()=>{retrievals++;throw Error('Unexpected retrieval');}});
 await assert.rejects(attempt('token',actor,input));
 assert.deepEqual(trace,['reserved']);assert.equal(retrievals,0);
}
const recorded={batchId,sourceId,status:'recorded',persisted:true,publicationEnabled:false};
for(const badResult of [{...recorded,batchId:session},{...recorded,sourceId:'other'},{...recorded,persisted:false},{...recorded,publicationEnabled:true},{...recorded,status:'unknown'}]){
 const trace=[];let retrievals=0;
 const attempt=withVacancySyncJournal({enabled:true,journal:async(t,a,v,state)=>{trace.push(state);return {batchId,sourceId,state};},synchronize:async()=>{retrievals++;return badResult;}});
 await assert.rejects(attempt('token',actor,input));
 assert.deepEqual(trace,['reserved','uncertain']);assert.equal(retrievals,1);
}
{
 const trace=[];let retrievals=0;
 const attempt=withVacancySyncJournal({enabled:true,journal:async(t,a,v,state)=>{trace.push(state);if(state!=='reserved')throw Error('Completion receipt unavailable');return {batchId,sourceId,state};},synchronize:async()=>{retrievals++;return recorded;}});
 await assert.rejects(attempt('token',actor,input),/Completion receipt unavailable/);
 assert.deepEqual(trace,['reserved','recorded','uncertain']);assert.equal(retrievals,1);
}
console.log('PASS durable sync reservations: reserve before fetch, source conflict, uncertain failure, terminal empty and verified batch boundary');
