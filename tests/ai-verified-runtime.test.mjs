import test from 'node:test';
import assert from 'node:assert/strict';
import {createVerifiedLocalAdvisory as create} from '../server/proposals/ai-verified-runtime.mjs';
const actor='10000000-0000-4000-8000-000000000001',session='10000000-0000-4000-8000-000000000002';
const claims=()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+60});
const snapshot={identity:{rolesVerified:false,roles:['candidate']},overview:{pending_verifications:2,vacancy_health:{pending:3}},incidents:{open:4,active_critical:1}};
function fixture({admitted=true,commit='COMMIT',live=true,role=true,release=true}={}){
 const queries=[],releases=[];
 const client={async query(q,p){queries.push(q);if(q==='commit')return {command:commit};if(q==='rollback')return {command:'ROLLBACK'};
 if(q.includes('from auth.users'))return {rows:[{id:actor}]};
 if(q.includes('from auth.sessions'))return {rows:live?[{id:session}]:[]};
 if(q.includes('private.is_admin'))return {rows:[{actor,active:true,administrator:role}]};
 if(q.includes('reserve_local_guidance'))return {rows:[{admitted}]};
 return {rows:[]};},async release(discard){releases.push(discard);return release;}};
 return {client,queries,releases};
}
const reserve='select pkaa_ai_review.reserve_local_guidance() as admitted';
test('verified session binds quota, ignores supplied identity and physically disposes',async()=>{
 const f=fixture();let checks=0;
 const advise=create({enabled:true,connect:async()=>f.client,verifyCredential:async()=>{checks++;return claims();}});
 const r=await advise('synthetic',snapshot,'en');assert.equal(r.status,'advisory');assert.equal(r.advice.guidance.source,'model-selection');assert.equal(r.advice.humanReviewRequired,true);
 assert.equal(checks,3);assert.equal(f.queries.filter(q=>q===reserve).length,1);assert.ok(f.queries.indexOf('set local role pkaa_ai_admission')<f.queries.indexOf(reserve));assert.ok(f.queries.indexOf('reset role')<f.queries.indexOf('commit'));assert.deepEqual(f.releases,[true]);
});
test('missing session or administrator permission never reserves',async()=>{
 for(const flags of [{live:false},{role:false}]){
  const f=fixture(flags);const r=await create({enabled:true,connect:async()=>f.client,verifyCredential:async()=>claims()})('synthetic',snapshot);
  assert.equal(r.status,'unavailable');assert.ok(!f.queries.includes(reserve));assert.deepEqual(f.releases,[true]);
 }
});
test('changed credential before commit cannot deliver advisory',async()=>{
 const f=fixture();let checks=0;
 const r=await create({enabled:true,connect:async()=>f.client,verifyCredential:async()=>({...claims(),session_id:++checks===3?actor:session})})('synthetic',snapshot);
 assert.equal(r.status,'unavailable');assert.ok(f.queries.includes('rollback'));assert.ok(!f.queries.includes('commit'));assert.deepEqual(f.releases,[true]);
});
test('uncertain commit never retries or returns advice; connection discarded',async()=>{
 const f=fixture({commit:'ROLLBACK'});
 const r=await create({enabled:true,connect:async()=>f.client,verifyCredential:async()=>claims()})('synthetic',snapshot);
 assert.equal(r.status,'unavailable');assert.equal(f.queries.filter(q=>q===reserve).length,1);assert.deepEqual(f.releases,[true]);
});
test('confirmed exhausted quota returns only deterministic fallback',async()=>{
 const f=fixture({admitted:false});const r=await create({enabled:true,connect:async()=>f.client,verifyCredential:async()=>claims()})('synthetic',snapshot);
 assert.equal(r.status,'advisory');assert.equal(r.advice.guidance.source,'offline');assert.deepEqual(f.releases,[true]);
});
test('late acquisition is destroyed without SQL; two pending acquisitions bound capacity',async()=>{
 const pending=[],f=fixture();
 const advise=create({enabled:true,deadlineMs:15,connect:()=>new Promise(r=>pending.push(r)),verifyCredential:async()=>claims()});
 const results=await Promise.all([advise('synthetic',snapshot),advise('synthetic',snapshot)]);
 assert.ok(results.every(r=>r.status==='unavailable'));assert.equal((await advise('synthetic',snapshot)).status,'unavailable');assert.equal(pending.length,2);
 pending[0](f.client);pending[1](fixture().client);await new Promise(r=>setImmediate(r));assert.deepEqual(f.releases,[true]);assert.deepEqual(f.queries,[]);
});
test('hung SQL timeout initiates destruction, forbids late SQL and returns no advice',async()=>{
 const f=fixture();let finish;
 const query=f.client.query;f.client.query=async(q,p)=>{if(q==='begin'){f.queries.push(q);return new Promise(r=>finish=r);}return query(q,p);};
 const r=await create({enabled:true,deadlineMs:15,connect:async()=>f.client,verifyCredential:async()=>claims()})('synthetic',snapshot);
 assert.equal(r.status,'unavailable');assert.deepEqual(f.releases,[true]);finish({command:'BEGIN'});await new Promise(r=>setImmediate(r));assert.deepEqual(f.queries,['begin']);
});
test('unconfirmed physical destruction denies advice and retains capacity',async()=>{
 let calls=0;const advise=create({enabled:true,connect:async()=>{calls++;return fixture({release:false}).client;},verifyCredential:async()=>claims()});
 for(let i=0;i<3;i++)assert.equal((await advise('synthetic',snapshot)).status,'unavailable');
 assert.equal(calls,2);
});

const scopedLock='select private.lock_ai_administrator_identity() as allowed';
function scopedFixture(answers){
 const f=fixture();const original=f.client.query;let i=0;
 f.client.query=async(q,p)=>{if(q===scopedLock){f.queries.push(q);return {rows:[{allowed:answers[i++]}]};}return original(q,p);};
 return f;
}
test('scoped identity lock checks before reservation and before commit without direct Auth table reads',async()=>{
 const f=scopedFixture([true,true]);const r=await create({enabled:true,scopedIdentityLocks:true,connect:async()=>f.client,verifyCredential:async()=>claims()})('synthetic',snapshot);
 assert.equal(r.status,'advisory');assert.equal(r.advice.guidance.source,'model-selection');assert.equal(f.queries.filter(q=>q===scopedLock).length,2);assert.ok(f.queries.indexOf(scopedLock)<f.queries.indexOf(reserve));assert.ok(f.queries.lastIndexOf(scopedLock)<f.queries.indexOf('commit'));assert.ok(!f.queries.some(q=>q.includes('from auth.users')||q.includes('from auth.sessions')));assert.deepEqual(f.releases,[true]);
});
test('scoped identity denial before admission fails closed',async()=>{
 const f=scopedFixture([false]);const r=await create({enabled:true,scopedIdentityLocks:true,connect:async()=>f.client,verifyCredential:async()=>claims()})('synthetic',snapshot);
 assert.equal(r.status,'unavailable');assert.ok(!f.queries.includes(reserve));assert.ok(f.queries.includes('rollback'));assert.deepEqual(f.releases,[true]);
});
test('scoped identity denial before commit rolls back and delivers no advice',async()=>{
 const f=scopedFixture([true,false]);const r=await create({enabled:true,scopedIdentityLocks:true,connect:async()=>f.client,verifyCredential:async()=>claims()})('synthetic',snapshot);
 assert.equal(r.status,'unavailable');assert.ok(f.queries.includes(reserve));assert.ok(!f.queries.includes('commit'));assert.ok(f.queries.includes('rollback'));assert.deepEqual(f.releases,[true]);
});
