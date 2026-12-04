import assert from 'node:assert/strict';
import {createCommunicationReadStore as make} from '../server/proposals/communication-read-store.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ownerId=id(1),sessionId=id(2),applicationId=id(3),participant=id(4),messageId=id(5),clock=Date.parse('2026-12-03T00:00:00Z');
const scope={credential:'synthetic.fixture.token',ownerId,sessionId,role:'candidate'};
let blocked=false,reported=false;
let mode='normal',calls=[],checks=0,verifies=0,released=[],connections=0;
const row={id:messageId,application_id:applicationId,sender_id:participant,body:'Synthetic',created_at:'2026-12-03T00:00:00.123456Z'};
const config={now:()=>clock,verifyCredential:async()=>({sub:mode==='foreign'?id(9):ownerId,session_id:mode==='lateCredential'&&++verifies===2?id(9):sessionId,role:'authenticated',is_anonymous:false,exp:mode==='expiredCredential'?clock/1000:clock/1000+60}),connect:async()=>{connections++;return {query:async(sql,args)=>{
 calls.push({sql,args});
 if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql==='commit')return {command:mode==='commitFailure'?'ROLLBACK':'COMMIT'};
 if(sql==='set transaction isolation level read committed'||sql.startsWith('set local')||sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.includes('pg_advisory_xact_lock')){assert.deepEqual(args,[applicationId]);return {rows:[{}]};}
 if(sql.startsWith('insert into public.application_message_blocks')){assert.deepEqual(args,[applicationId,ownerId]);blocked=true;return {rows:[]};}
 if(sql.startsWith('delete from public.application_message_blocks')){assert.deepEqual(args,[applicationId,ownerId]);blocked=false;return {rows:[]};}
 if(sql.includes('as own_blocked')){assert.deepEqual(args,[applicationId,ownerId]);return {rows:[{own_blocked:blocked}]};}
 if(sql.startsWith('select id from public.application_messages')){assert.deepEqual(args,[messageId,applicationId,participant]);return {rows:mode==='foreignMessage'?[]:[{id:messageId}]};}
 if(sql.startsWith('insert into public.application_message_reports')){assert.deepEqual(args,[messageId,ownerId,'spam','Synthetic reason']);if(reported)return {rows:[]};reported=true;return {rows:[{id:id(6)}]};}

 if(sql.startsWith('select id from auth.users'))return {rows:[{id:ownerId}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='missingSession'?[]:[{id:sessionId}]};
 if(sql.startsWith('select user_id'))return {rows:[{user_id:ownerId}]};
 if(sql.startsWith('select a.id'))return {rows:mode==='foreignApplication'?[]:[{id:applicationId,applicant_id:ownerId,owner_id:participant}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:ownerId,active:true,session:true,role_ok:true,permitted:!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select id,application_id')){assert.deepEqual(args,[applicationId,ownerId,participant,null,null,26]);return {rows:[row]};}
 if(sql.includes('from private.application_message_inbox')){assert.deepEqual(args,[mode==='employerRole'?'employer':'candidate',null,null,26]);return {rows:[{application_id:applicationId,last_message_id:messageId,last_message_at:row.created_at,unread_count:mode==='overflow'?'9007199254740992':'1'}]};}
 if(sql.startsWith('select private.can_access_application_message')){assert.deepEqual(args,[applicationId,ownerId,mode==='employerRole'?'employer':'candidate']);return {rows:[{permitted:mode!=='inboxDenied'}]};}
 if(sql.startsWith('select private.mark_application_messages_read')){assert.deepEqual(args,[applicationId,[messageId]]);return {rows:[{marked:mode==='invalidMark'?2:1}]};}
 throw Error('Unexpected SQL');
 },release:async destroy=>released.push(destroy)};}};
const reset=m=>{mode=m;calls=[];checks=verifies=0;released=[];};
const query={...scope,applicationId,before:null,limit:26},batch={...scope,applicationId,messageIds:[messageId]};
await assert.rejects(()=>make(config).readPage(query));assert.equal(connections,0);
const store=make({...config,enabled:true});
assert.deepEqual(await store.readPage(query),{ownerId,applicationId,participantId:participant,messages:[row]});assert.equal(checks,2);assert.deepEqual(released,[false]);
reset('normal');assert.equal((await store.readInbox({...scope,before:null,limit:26})).rows[0].unread_count,1);
reset('employerRole');assert.equal((await store.readInbox({...scope,role:'employer',before:null,limit:26})).rows[0].unread_count,1);
reset('normal');assert.deepEqual(await store.markRead(batch),{status:'recorded',ownerId,applicationId,marked:1});
for(const m of ['missingSession','foreignApplication','revoked','lateCredential','commitFailure']){reset(m);await assert.rejects(()=>store.readPage(query));assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(released,[true]);}
for(const m of ['overflow','inboxDenied']){reset(m);await assert.rejects(()=>store.readInbox({...scope,before:null,limit:26}));assert.deepEqual(released,[true]);}
reset('invalidMark');await assert.rejects(()=>store.markRead(batch));assert.deepEqual(released,[true]);
const count=connections;reset('foreign');await assert.rejects(()=>store.readPage(query));assert.equal(connections,count);
await assert.rejects(()=>store.markRead({...batch,messageIds:[messageId,messageId]}));assert.equal(connections,count);
reset('normal');const safety={...scope,applicationId};
assert.equal((await store.applySafety({...safety,action:'block'})).ownBlocked,true);
assert.ok(calls.findIndex(c=>c.sql.includes('pg_advisory_xact_lock'))<calls.findIndex(c=>c.sql.startsWith('insert into public.application_message_blocks')));
assert.equal((await store.applySafety({...safety,action:'block'})).ownBlocked,true);
assert.equal((await store.applySafety({...safety,action:'status'})).ownBlocked,true);
assert.equal((await store.applySafety({...safety,action:'unblock'})).ownBlocked,false);
const report={...safety,action:'report',messageId,category:'spam',reason:'Synthetic reason'};
assert.equal((await store.applySafety(report)).reportId,id(6));
assert.deepEqual(await store.applySafety(report),{status:'conflict'});
reset('foreignMessage');assert.deepEqual(await store.applySafety(report),{status:'denied'});
assert.equal(calls.some(c=>c.sql.startsWith('insert into public.application_message_reports')),false);
reset('foreignApplication');await assert.rejects(()=>store.applySafety({...safety,action:'block'}));assert.equal(calls.some(c=>c.sql.startsWith('insert into public.application_message_blocks')),false);
await assert.rejects(()=>store.applySafety({...report,reason:' '}));
// Invalid inputs and expired tokens must fail before opening a database connection.
reset('expiredCredential');
const beforeExpired=connections;
await assert.rejects(()=>store.readPage(query),/Participant identity unconfirmed/);
assert.equal(connections,beforeExpired);
reset('normal');
const beforeInvalid=connections;
for(const limit of [0,52,1.5,NaN])await assert.rejects(()=>store.readPage({...query,limit}),/Invalid page/);
for(const limit of [0,51,1.5,NaN])await assert.rejects(()=>store.readInbox({...scope,before:null,limit}),/Invalid page/);
for(const before of [{created_at:row.created_at,id:'invalid'},{created_at:'2026-02-30T00:00:00.123456Z',id:messageId},{created_at:row.created_at,id:messageId,unexpected:true}]){
 await assert.rejects(()=>store.readPage({...query,before}),/Invalid page/);
 await assert.rejects(()=>store.readInbox({...scope,before,limit:26}),/Invalid page/);
}
await assert.rejects(()=>store.markRead({...batch,messageIds:[]}),/Invalid read batch/);
await assert.rejects(()=>store.markRead({...batch,messageIds:[id(9),'invalid']}),/Invalid read batch/);
assert.equal(connections,beforeInvalid);
assert.equal(calls.length,0);
console.log('PASS review communication read store: verified session, scoped query parameters, read batches, bigint and rollback');
