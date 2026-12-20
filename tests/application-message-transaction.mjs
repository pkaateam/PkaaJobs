import assert from 'node:assert/strict';
import {createApplicationMessageTransaction as make} from '../server/proposals/application-message-transaction.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ownerId=id(1),sessionId=id(2),applicationId=id(3),requestId=id(4),body='Synthetic message',clock=Date.parse('2026-12-03T00:00:00Z');
const input={credential:'synthetic.fixture.token',ownerId,sessionId,role:'candidate',applicationId,requestId,body};
let mode='normal',calls=[],released=[],connects=0,checks=0,now=clock;
const result={status:'recorded',requestId,message:{id:id(5),application_id:applicationId,sender_id:ownerId,body,created_at:'2026-12-03T00:00:00.000000Z'}};
const config={now:()=>now,verifyCredential:async()=>({sub:mode==='foreign'?id(9):ownerId,session_id:mode==='wrongSession'?id(9):sessionId,role:'authenticated',is_anonymous:mode==='anonymous',exp:clock/1000+60}),connect:async()=>{connects++;return {query:async(sql,params)=>{
 calls.push({sql,params});
 if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql==='commit')return {command:mode==='commitFailure'?'ROLLBACK':'COMMIT'};
 if(sql.startsWith('set local')||sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:mode==='missingUser'?[]:[{id:ownerId}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='missingSession'?[]:[{id:sessionId}]};
 if(sql.startsWith('select user_id'))return {rows:mode==='missingRole'?[]:[{user_id:ownerId}]};
 if(sql.startsWith('select a.id')){assert.deepEqual(params,[applicationId,ownerId,input.role]);return {rows:mode==='foreignApplication'?[]:[{id:applicationId,applicant_id:ownerId,owner_id:id(8)}]};}
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:ownerId,active:mode!=='inactive',session:!(mode==='revoked'&&checks===2),role_ok:true,can_send:mode!=='blocked'&&!(mode==='lateBlock'&&checks===2)}]};}
 if(sql.startsWith('select private.record_application_message')){
  assert.deepEqual(params,[applicationId,requestId,body]);
  if(mode==='expired')now+=61000;
  if(mode==='writeFailure')throw Error('Sensitive failure');
  return {rows:[{result:mode==='wrongResult'?{...result,message:{...result.message,sender_id:id(9)}}:result}]};
 }
 throw Error('Unexpected query');
 },release:async destroy=>released.push(destroy)};}};
const reset=m=>{mode=m;calls=[];released=[];checks=0;now=clock;};
const run=make({...config,enabled:true});
await assert.rejects(()=>make(config)(input));assert.equal(connects,0);
assert.deepEqual(await run(input),result);assert.equal(checks,2);assert.equal(calls.at(-1).sql,'commit');assert.deepEqual(released,[false]);
for(const status of ['recorded','replayed']){
 const original=result.message.created_at;
 result.status=status;
 for(const invalid of ['invalid','2026-02-30T00:00:00.000000Z','2026-12-03T00:00:00.000Z']){
  reset('normal');
  result.message.created_at=invalid;
  await assert.rejects(()=>run(input),/Communication transaction unconfirmed/);
  assert.equal(calls.at(-1).sql,'rollback');
  assert.ok(!calls.some(c=>c.sql==='commit'));
  assert.deepEqual(released,[true]);
 }
 result.message.created_at=original;
 reset('normal');
 assert.deepEqual(await run(input),result);
}
result.status='recorded';
reset('blocked');assert.deepEqual(await run(input),{status:'denied'});assert.equal(calls.some(c=>c.sql.startsWith('select private.record_application_message')),false);
for(const m of ['missingUser','missingSession','missingRole','foreignApplication','inactive','revoked','lateBlock','expired','writeFailure','wrongResult','commitFailure']){
 reset(m);await assert.rejects(()=>run(input),/Communication transaction unconfirmed/);
 assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(released,[true]);
 if(['missingUser','missingSession','missingRole','foreignApplication','inactive'].includes(m))assert.equal(calls.some(c=>c.sql.startsWith('select private.record_application_message')),false);
}
const before=connects;
for(const m of ['foreign','wrongSession','anonymous']){reset(m);await assert.rejects(()=>run(input));}
assert.equal(connects,before);
console.log('PASS review-only communication transaction, session and role locks, participant denial, rollback and uncertain commit');
