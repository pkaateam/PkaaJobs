import assert from 'node:assert/strict';
import {createVacancySyncRecovery} from '../server/proposals/vacancy-sync-recovery.mjs';
import {createVacancySyncRecoveryHandler} from '../server/proposals/vacancy-sync-recovery-http.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',batchId='94000000-0000-4000-8000-000000000003',sourceId='fixture',input={batchId,sourceId,confirmation:true},now=()=>Date.parse('2026-12-04T00:00:00Z');
let state='uncertain',batch=false,invalid=false,writes=0,missing=false;
let batchOverride={},rowOverride={};
const client={release:async()=>{},query:async(q,p)=>{
 if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.startsWith('select batch_id,source_id,actor_id,state'))return {rows:missing?[]:[{batch_id:batchId,source_id:sourceId,actor_id:actor,state}]};
 if(q.startsWith('select batch_id,actor_id,feed_source_id'))return {rows:batch?[{batch_id:batchId,actor_id:actor,feed_source_id:sourceId,expected_rows:1,...batchOverride}]:[]};
 if(q.startsWith('select row_index'))return {rows:[{row_index:invalid?1:0,outcome:'pending-review',source_id:sourceId,...rowOverride}]};
 if(q.startsWith('update private.vacancy_sync_attempts')){writes++;state='recorded';return {rows:[{batch_id:batchId,source_id:sourceId,state}]};}throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})};
await assert.rejects(createVacancySyncRecovery(deps)('token',actor,input));const run=createVacancySyncRecovery({...deps,enabled:true});
assert.equal((await run('token',actor,input)).status,'unresolved');assert.equal(writes,0);
missing=true;assert.equal((await run('token',actor,input)).status,'not-observed');missing=false;
state='empty';assert.equal((await run('token',actor,input)).status,'empty');state='uncertain';batch=true;invalid=true;await assert.rejects(run('token',actor,input));assert.equal(writes,0);
invalid=false;const receipt=await run('token',actor,input);assert.equal(receipt.status,'recorded');assert.equal(receipt.counts['pending-review'],1);assert.equal(writes,1);
assert.deepEqual(await run('token',actor,input),receipt);assert.equal(writes,1);
const origin='https://fixture.invalid',req=v=>new Request(origin+'/vacancy-import/sync-recovery',{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(v)});
const handler=createVacancySyncRecoveryHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),recover:async()=>({...receipt,private:'SECRET'})});
assert.equal((await handler(req({...input,confirmation:false}))).status,400);assert.deepEqual(await (await handler(req(input))).json(),receipt);
// Neither a mismatched batch nor malformed review rows can release a reservation.
state='uncertain';batch=true;const beforeWrites=writes;
for(const override of [{actor_id:session},{feed_source_id:'foreign'},{batch_id:session},{expected_rows:0},{expected_rows:201},{expected_rows:2}]){
 batchOverride=override;await assert.rejects(run('token',actor,input));assert.equal(writes,beforeWrites);
}
batchOverride={};
for(const override of [{source_id:'foreign'},{outcome:'unknown'},{outcome:'rejected',source_id:sourceId},{row_index:1}]){
 rowOverride=override;await assert.rejects(run('token',actor,input));assert.equal(writes,beforeWrites);
}
rowOverride={};state='empty';await assert.rejects(run('token',actor,input));assert.equal(writes,beforeWrites);
state='recorded';batch=false;await assert.rejects(run('token',actor,input));assert.equal(writes,beforeWrites);
// Fail closed on a receipt that grants retries, changes scope, or invents counts.
for(const override of [{retryAuthorized:true},{publicationEnabled:true},{batchId:session},{sourceId:'foreign'},{reservationResolved:false},{counts:{...receipt.counts,'pending-review':201}}]){
 const malformed=createVacancySyncRecoveryHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),recover:async()=>({...receipt,...override})});
 const response=await malformed(req(input));assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});
}
let recoveryCalls=0;
const denied=createVacancySyncRecoveryHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:false}),recover:async()=>{recoveryCalls++;return receipt;}});
assert.equal((await denied(req(input))).status,429);assert.equal(recoveryCalls,0);
console.log('PASS synchronization recovery: explicit confirmation, owner-bound journal, complete committed batch, terminal empty, no absence unlock, repeat read');
