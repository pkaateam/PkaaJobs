import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeAdmission} from '../server/proposals/recruitment-dispute-admission.mjs';
const input={credential:'a.b.c',ownerId:'00000000-0000-4000-8000-000000000001',sessionId:'00000000-0000-4000-8000-000000000002',role:'candidate',operation:'dispute-intake'};
function fixture(mode='ok',strictOutcomes=false){
 const calls=[],releases=[];let checks=0,contexts=0;
 const clean={fresh_statement:true,role:'pkaa_dispute_intake',login:'pkaa_dispute_fixture',claims:null,sub:null,claim_role:null,statement_timeout:'17s',lock_timeout:'7s',idle_timeout:'23s'};
 const client={query:async(s,p)=>{calls.push([s,p]);
 if(s.startsWith('select (transaction_timestamp()')){contexts++;return {rows:[{...clean,...(mode==='open'?{fresh_statement:false}:{}),...(mode==='dirty'&&contexts===1?{sub:input.ownerId}:{}),...(mode==='mismatch'&&contexts===2?{lock_timeout:'9s'}:{})}]};}
 if(s==='commit'&&mode==='ambiguous')throw Error('lost response');
 if(['begin','commit','rollback'].includes(s))return {command:s.toUpperCase()};
 if(s.includes('private.admit_recruitment_dispute'))return {rows:[{allowed:mode!=='quota'}]};
 return {rows:[]};},release:async d=>releases.push(d)};
 const adapter=createDisputeAdmission({enabled:true,strictOutcomes,loginName:'pkaa_dispute_fixture',checkout:async()=>client,verifySession:async token=>token===input.credential&&!(mode==='drift'&&++checks===3)?{verified:true,anonymous:false,...input}:null});
 return {adapter,calls,releases};
}
test('confirmed commit binds identity and transaction-local timeouts',async()=>{
 const f=fixture();assert.equal(await f.adapter(input),true);assert.deepEqual(f.releases,[false]);
 assert.ok(f.calls.some(([s])=>s.includes("'statement_timeout','5s',true")&&s.includes("'lock_timeout','2s',true")&&s.includes("'idle_in_transaction_session_timeout','10s',true")));
 const binding=f.calls.find(([s])=>s.includes("set_config('request.jwt.claims'"));
 assert.deepEqual(JSON.parse(binding[1][0]),{sub:input.ownerId,session_id:input.sessionId,role:'authenticated',is_anonymous:false});
 assert.deepEqual(f.calls.find(([s])=>s.includes('private.admit_recruitment_dispute'))[1],[input.sessionId,input.role]);
});
for(const [mode,allowed,discard,commit,rollback] of [['open',false,true,0,0],['dirty',false,true,0,0],['mismatch',true,true,1,0],['ambiguous',false,true,1,0],['drift',false,false,0,1],['quota',false,false,1,0]]){
 test(mode,async()=>{const f=fixture(mode);assert.equal(await f.adapter(input),allowed);assert.deepEqual(f.releases,[discard]);assert.equal(f.calls.filter(([s])=>s==='commit').length,commit);assert.equal(f.calls.filter(([s])=>s==='rollback').length,rollback);});
}
test('disabled and invalid identity never checkout',async()=>{assert.equal(await createDisputeAdmission()(input),false);const f=fixture();assert.equal(await f.adapter({...input,credential:'x.y.z'}),false);assert.equal(await f.adapter({...input,operation:'other'}),false);assert.equal(f.calls.length,0);});

for(const [mode,commit,rollback,discard] of [['dirty',0,0,true],['ambiguous',1,0,true],['drift',0,1,false]]){
 test('strict outcome '+mode,async()=>{const f=fixture(mode,true);await assert.rejects(()=>f.adapter(input),{message:'Admission unavailable'});assert.deepEqual(f.releases,[discard]);assert.equal(f.calls.filter(([s])=>s==='commit').length,commit);assert.equal(f.calls.filter(([s])=>s==='rollback').length,rollback);});
}
test('strict confirmed quota exhaustion is false',async()=>{const f=fixture('quota',true);assert.equal(await f.adapter(input),false);assert.deepEqual(f.releases,[false]);assert.equal(f.calls.filter(([s])=>s==='commit').length,1);});
test('strict confirmed commit survives cleanup mismatch',async()=>{const f=fixture('mismatch',true);assert.equal(await f.adapter(input),true);assert.deepEqual(f.releases,[true]);});
