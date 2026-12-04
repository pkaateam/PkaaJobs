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
const run=createVacancyDailyReservation({...deps,enabled:true});
await assert.rejects(run('token',actor,v));verified=true;revision=session;await assert.rejects(run('token',actor,v));revision=scheduleRevision;
expires='2026-12-03';await assert.rejects(run('token',actor,v));expires='2026-12-04';
stamp='2026-12-04T10:15:00.000Z';await assert.rejects(run('token',actor,v));stamp='2026-12-04T10:05:00.000Z';
unresolved=true;await assert.rejects(run('token',actor,v));unresolved=false;last='2026-12-04T09:00:00.000Z';await assert.rejects(run('token',actor,v));last=null;assert.equal(writes,0);
failSlot=true;calls=[];await assert.rejects(run('token',actor,v));assert.ok(calls.includes('rollback'));assert.equal(slots,0);failSlot=false;
calls=[];const receipt=await run('token',actor,v);assert.equal(receipt.executionAuthorized,false);assert.equal(receipt.state,'reserved');assert.equal(slots,1);assert.ok(calls.indexOf('lock table private.vacancy_sync_attempts in share row exclusive mode')<calls.findIndex(q=>q.startsWith('select exists')));
await assert.rejects(run('token',actor,v));assert.equal(writes,2);
console.log('PASS atomic daily reservation: live admin, exact revision, permission, UTC window, shared journal and slot transaction');
