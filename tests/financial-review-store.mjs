import assert from 'node:assert/strict';
import {createFinancialReviewStore} from '../server/proposals/financial-review-store.mjs';
import {fingerprintReconciliationSnapshot} from '../server/proposals/financial-review-audit.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),payment=id(2),requestId=id(3),credential='synthetic.fixture.token',digest='a'.repeat(64),time=Date.parse('2026-12-03T12:00:00Z');
const snapshot={records:[{recordId:payment,disposition:'recorded_paid_match'}],manualReviewRequired:true,unmatchedStatementRows:0};
const request={requestId,recordId:payment,decision:'acknowledged',reason:'Reviewed matching synthetic evidence.',expectedSnapshot:fingerprintReconciliationSnapshot(snapshot),expectedEvidence:digest};
let commands=[],released=[],connectCount=0,checks=0,deny=false,lateDeny=false,failInsert=false,badInsert=false,failCommit=false,complete=true,prior=[];
const config={connect:async()=>{connectCount++;return {query:async(sql,params=[])=>{
 commands.push({sql,params});
 if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql==='commit')return {command:failCommit?'ROLLBACK':'COMMIT'};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:!deny&&!(lateDeny&&checks===2)}]};}
 if(sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select request_id'))return {rows:prior};
 if(sql.startsWith('insert into private.business_financial_review_events')){if(failInsert)throw Error('private DB error');return {rows:[{request_id:badInsert?id(9):params[0],payment_id:params[1],actor_id:params[2]}]};}
 throw Error('Unexpected query');
 },release:async destroy=>released.push(destroy)};},verifyCredential:async token=>{assert.equal(token,credential);return {sub:actor,session_id:id(4),role:'authenticated',is_anonymous:false,exp:time/1000+60};},loadEvidence:async(db,recordId)=>{assert.equal(recordId,payment);return {complete,snapshot,evidenceDigest:digest};},now:()=>time};
const disabled=createFinancialReviewStore(config);
await assert.rejects(()=>disabled(credential,actor,request));assert.equal(connectCount,0);
const store=createFinancialReviewStore({...config,enabled:true});
const reset=()=>{commands=[];released=[];checks=0;deny=lateDeny=failInsert=badInsert=failCommit=false;complete=true;prior=[];};
const result=await store(credential,actor,request);
assert.equal(result.paymentStatusChanged,false);assert.equal(result.entitlementGranted,false);assert.equal(result.requestId,requestId);
assert.deepEqual(released,[false]);assert.equal(commands.at(-1).sql,'commit');
const insert=commands.find(c=>c.sql.startsWith('insert into'));assert.equal(insert.params[0],requestId);assert.equal(insert.params[1],payment);assert.equal(insert.params[2],actor);assert.equal(insert.params[5],'recorded_paid_match');
assert.ok(!commands.some(c=>/^(update|delete) /i.test(c.sql)));
for(const scenario of ['deny','lateDeny','failInsert','badInsert','failCommit','incomplete','duplicate','stale']){
 reset();let input=request;
 if(scenario==='deny')deny=true;
 if(scenario==='lateDeny')lateDeny=true;
 if(scenario==='failInsert')failInsert=true;
 if(scenario==='badInsert')badInsert=true;
 if(scenario==='failCommit')failCommit=true;
 if(scenario==='incomplete')complete=false;
 if(scenario==='duplicate')prior=[result];
 if(scenario==='stale')input={...request,expectedEvidence:'b'.repeat(64)};
 await assert.rejects(()=>store(credential,actor,input));
 assert.deepEqual(released,[true]);
 assert.equal(commands.at(-1).sql,'rollback');
 if(['deny','incomplete','duplicate','stale'].includes(scenario))assert.ok(!commands.some(c=>c.sql.startsWith('insert into')));
}
console.log('PASS gated financial review persistence, verified transaction, duplicate and stale evidence denial, rollback and connection disposal');
