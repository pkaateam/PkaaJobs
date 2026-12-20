import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeStore} from '../server/proposals/recruitment-dispute-store.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const input={credential:'a.b.c',ownerId:id(1),sessionId:id(2),role:'candidate',applicationId:id(3),category:'vacancy_terms',reason:'Synthetic'};
function fixture({dirty=false,commitFailure=false,postDirty=false,deny=false,open=false}={}){
 const calls=[];let checks=0;
 const client={async query(s){
 calls.push(s);
 if(s.startsWith('select (transaction_timestamp()'))return {rows:[{fresh_statement:!open,role:'pkaa_dispute_intake',login:'pkaa_dispute_fixture',claims:dirty||(++checks>1&&postDirty)?'residue':null,sub:null,claim_role:null}]};
 if(s==='begin'||s==='rollback')return {command:s.toUpperCase()};
 if(s==='commit')return {command:commitFailure?'ROLLBACK':'COMMIT'};
 if(s.includes('communication_lock_participant_session'))return {rows:[{allowed:!deny}]};
 if(s.includes('record_recruitment_dispute'))return {rows:[{result:{status:'recorded',ownerId:id(1),applicationId:id(3),disputeId:id(4),reason:'private'}}]};
 return {rows:[]};
 },async release(discard){calls.push('release:'+discard);}};
 return {calls,run:createDisputeStore({enabled:true,loginName:'pkaa_dispute_fixture',checkout:async()=>client,verifySession:async()=>({...input,verified:true,anonymous:false})})};
}
test('confirmed commit and minimal projection',async()=>{const f=fixture();assert.deepEqual(await f.run(input),{status:'recorded',ownerId:id(1),applicationId:id(3),disputeId:id(4)});assert.equal(f.calls.at(-1),'release:false');assert.equal(f.calls.filter(s=>s==='commit').length,1);});
test('dirty checkout and postcommit disposal',async()=>{let f=fixture({dirty:true});await assert.rejects(f.run(input));assert.ok(!f.calls.includes('begin'));assert.equal(f.calls.at(-1),'release:true');f=fixture({postDirty:true});assert.equal((await f.run(input)).status,'recorded');assert.ok(!f.calls.includes('rollback'));assert.equal(f.calls.at(-1),'release:true');});
test('unconfirmed commit is never retried or rolled back',async()=>{const f=fixture({commitFailure:true});await assert.rejects(f.run(input));assert.ok(!f.calls.includes('rollback'));assert.equal(f.calls.filter(s=>s==='commit').length,1);assert.equal(f.calls.at(-1),'release:true');});
test('session denial rolls back before persistence',async()=>{const f=fixture({deny:true});await assert.rejects(f.run(input));assert.ok(f.calls.includes('rollback'));assert.ok(!f.calls.some(s=>s.includes('record_recruitment_dispute')));});

test('preexisting transaction discarded without nested begin',async()=>{const f=fixture({open:true});await assert.rejects(f.run(input));assert.ok(!f.calls.includes('begin'));assert.equal(f.calls.at(-1),'release:true');});
