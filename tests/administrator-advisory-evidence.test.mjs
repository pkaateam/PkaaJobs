import test from 'node:test';
import assert from 'node:assert/strict';
import {createIntegratedAdministratorAdvisory} from '../server/proposals/administrator-advisory-evidence.mjs';
import {administratorAdvice} from '../server/admin-advisor.mjs';

const founderId='00000000-0000-4000-8000-000000000001';
const sessionId='00000000-0000-4000-8000-000000000002';
const now=()=>1000;
function fixture(overrides={}){
 const state={loads:0,connections:0,releases:[],session:true,admin:true,claims:{sub:founderId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:10},snapshot:{complete:true,overview:{pending_verifications:2,vacancy_health:{pending:3},notes:'private note'},incidents:{open:4,active_critical:1},email:'private@example.invalid'}};
 const connect=async()=>{state.connections++;return {
  async query(sql){
   if(sql==='commit')return {command:'COMMIT'};
   if(sql==='rollback')return {command:'ROLLBACK'};
   if(sql.includes('from auth.users'))return {rows:[{id:founderId}]};
   if(sql.includes('from auth.sessions'))return {rows:state.session?[{id:sessionId}]:[]};
   if(sql.includes('private.is_admin()'))return {rows:[{actor:founderId,active:true,administrator:state.admin}]};
   if(sql==='begin'||sql.includes('set_config'))return {rows:[]};
   throw Error('Unexpected fixture operation');
  },
  async release(discard){state.releases.push(discard);}
 };};
 const read=createIntegratedAdministratorAdvisory({enabled:true,founderId,now,connect,verifyCredential:async()=>state.claims,loadSnapshot:async()=>{state.loads++;return state.snapshot;},...overrides});
 return {state,read};
}
test('default remains disabled',async()=>{const {read,state}=fixture({enabled:false});await assert.rejects(read('fixture'),/unavailable/);assert.equal(state.connections,0);});
test('founder restriction precedes evidence loading',async()=>{const {read,state}=fixture();state.claims.sub='00000000-0000-4000-8000-000000000003';await assert.rejects(read('fixture'),/authorization/);assert.equal(state.loads,0);assert.equal(state.connections,0);});
test('expired credential and inactive database session fail closed',async()=>{const a=fixture();a.state.claims.exp=1;await assert.rejects(a.read('fixture'));assert.equal(a.state.loads,0);const b=fixture();b.state.session=false;await assert.rejects(b.read('fixture'));assert.equal(b.state.loads,0);assert.deepEqual(b.state.releases,[true]);});
test('database administrator check remains mandatory',async()=>{const {read,state}=fixture();state.admin=false;await assert.rejects(read('fixture'));assert.equal(state.loads,0);});
test('complete evidence reuses accepted recommendations and public localized guidance',async()=>{for(const locale of ['en','km','zh']){const {read,state}=fixture();const result=await read('fixture',locale);const expected=administratorAdvice({...state.snapshot,identity:{rolesVerified:true,roles:['admin']}});assert.equal(result.status,'ok');assert.equal(result.humanReviewRequired,true);assert.deepEqual(result.recommendations.map(({evidenceSource,...item})=>item),expected.recommendations);assert.deepEqual(result.recommendations.map(x=>x.evidenceSource),['incidents.active_critical','incidents.open','overview.pending_verifications','overview.vacancy_health.pending']);assert.equal(result.guidance.source,'offline');assert.ok(result.guidance.text);assert.doesNotMatch(JSON.stringify(result),/private/);assert.deepEqual(state.releases,[false]);}});
test('missing or invalid evidence does not become zero',async()=>{for(const snapshot of [null,{complete:false},{complete:true,overview:{pending_verifications:0,vacancy_health:{pending:0}},incidents:{open:0}},{complete:true,overview:{pending_verifications:-1,vacancy_health:{pending:0}},incidents:{open:0,active_critical:0}}]){const {read,state}=fixture();state.snapshot=snapshot;assert.deepEqual(await read('fixture'),{status:'unavailable',reason:'incomplete_evidence',humanReviewRequired:true,recommendations:[]});}});
test('verified zero queues are distinct from missing data',async()=>{const {read,state}=fixture();state.snapshot={complete:true,overview:{pending_verifications:0,vacancy_health:{pending:0}},incidents:{open:0,active_critical:0}};const result=await read('fixture');assert.equal(result.status,'ok');assert.deepEqual(result.recommendations,[]);});
test('session lost while collecting evidence prevents result release',async()=>{let f;f=fixture({loadSnapshot:async()=>{f.state.session=false;return f.state.snapshot;}});await assert.rejects(f.read('fixture'));assert.deepEqual(f.state.releases,[true]);});

test('shared locale aliases produce identical guidance and unsupported locales abstain',async()=>{const {read}=fixture();const base=await read('fixture','zh');for(const alias of ['zh-Hans','zh-CN'])assert.deepEqual(await read('fixture',alias),base);for(const locale of ['zh-Hant','fr','constructor'])assert.equal((await read('fixture',locale)).guidance.source,'unavailable');});
test('invalid credential input does not call verification or load evidence',async()=>{let calls=0;const {read,state}=fixture({verifyCredential:async()=>{calls++;}});for(const value of [null,'',42,'x'.repeat(16385)])await assert.rejects(read(value),/authorization/);assert.equal(calls,0);assert.equal(state.loads,0);});
