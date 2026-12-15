import assert from 'node:assert/strict';
import {createCommunicationModerationStore as make} from '../server/proposals/communication-moderation-store.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ownerId=id(1),sessionId=id(2),reportId=id(3),messageId=id(4),clock=Date.parse('2026-12-03T00:00:00Z'),created_at='2026-12-03T00:00:00.123456Z';
const scope={credential:'synthetic.fixture.token',ownerId,sessionId},row={id:reportId,message_id:messageId,category:'spam',status:'pending',created_at},event={id:id(5),report_id:reportId,reviewer_id:ownerId,decision:'resolved',created_at};
let mode='normal',calls=[],released=[],connections=0,checks=0,verifies=0;
const config={now:()=>clock,verifyCredential:async()=>({sub:ownerId,session_id:mode==='wrongSession'?id(9):sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+60}),connect:async()=>{connections++;return {query:async(sql,args)=>{
 calls.push({sql,args});
 if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql==='commit')return {command:mode==='commitFailure'?'ROLLBACK':'COMMIT'};
 if(sql.startsWith('select set_config')||sql.startsWith('set local'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:ownerId}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:[{id:sessionId}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:ownerId,active:true,administrator:mode!=='notAdmin'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select user_id'))return {rows:mode==='missingRole'?[]:[{user_id:ownerId}]};
 if(sql.startsWith('select id,message_id')){assert.deepEqual(args,['pending','spam',null,null,26]);return {rows:[row]};}
 if(sql.includes('private.application_message_report_evidence')){assert.deepEqual(args,[reportId]);return {rows:[{report_id:reportId,message_id:messageId,sender_id:id(6),body:'Synthetic evidence',created_at}]};}
 if(sql.startsWith('select id,status'))return {rows:mode==='conflict'?[{id:reportId,status:'resolved'}]:[{id:reportId,status:'pending'}]};
 if(sql.startsWith('select private.resolve_application_message_report')){assert.deepEqual(args,[reportId,'resolved','Synthetic reason']);return {rows:[{report_id:reportId}]};}
 if(sql.includes('from public.application_message_report_events'))return {rows:[mode==='wrongAudit'?{...event,reviewer_id:id(9)}:event]};
 throw Error('Unexpected SQL');
 },release:async destroy=>released.push(destroy)};}};
const reset=m=>{mode=m;calls=[];released=[];checks=verifies=0;};
const query={...scope,status:'pending',category:'spam',before:null,limit:26},decision={...scope,reportId,decision:'resolved',reason:'Synthetic reason'};
await assert.rejects(()=>make(config).list(query));assert.equal(connections,0);
const store=make({...config,enabled:true});
assert.deepEqual(await store.list(query),{status:'ok',ownerId,rows:[row]});assert.equal(checks,2);assert.deepEqual(released,[false]);
reset('normal');assert.equal((await store.evidence({...scope,reportId})).message.message_id,messageId);
reset('normal');assert.deepEqual((await store.audit({...scope,reportId})).event,event);
reset('normal');const r=await store.resolve(decision);assert.deepEqual(r.event,event);assert.equal(r.accountChanged,false);assert.equal(r.messageDeleted,false);
reset('conflict');assert.deepEqual(await store.resolve(decision),{status:'conflict'});assert.equal(calls.some(c=>c.sql.startsWith('select private.resolve')),false);
for(const m of ['notAdmin','missingRole','revoked','wrongAudit','commitFailure']){reset(m);await assert.rejects(()=>store.resolve(decision));assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(released,[true]);}
reset('wrongSession');await assert.rejects(()=>store.list(query));assert.deepEqual(released,[true]);
await assert.rejects(()=>store.resolve({...decision,decision:'suspend'}));await assert.rejects(()=>store.resolve({...decision,reason:' '}));
console.log('PASS review moderation store: restricted evidence, admin authorization, atomic decision and audit, conflict and rollback');
