import assert from 'node:assert/strict';
import {createPrivacyRouter} from '../server/proposals/privacy-router.mjs';
const origin='https://fixture.invalid',owner='92000000-0000-4000-8000-000000000001',sessionId='92000000-0000-4000-8000-000000000002',requestId='92000000-0000-4000-8000-000000000003',credential='synthetic.fixture.token',time='2026-12-03T12:00:00.000Z',clock=Date.parse(time);
const profile=Object.fromEntries(['full_name','phone','location','bio','discipline','experience','education','employment_history','skills','qualifications','job_preferences'].map(k=>[k,null]));
let rows=[],calls=[],quota=0,mode='normal';
const base={origin,now:()=>clock,verifySession:async t=>{assert.equal(t,credential);return {verified:true,anonymous:false,ownerId:owner,sessionId};},verifyCredential:async t=>{assert.equal(t,credential);return {sub:owner,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},admitRead:async scope=>{calls.push(scope);assert.equal(scope.credential,credential);assert.equal(scope.ownerId,owner);assert.equal(scope.sessionId,sessionId);return mode!=='limited';},readOwnProfile:async scope=>{assert.deepEqual(scope,{credential,ownerId:owner,sessionId});return {id:owner,...profile,private:'PRIVATE'};},connect:async()=>({query:async(sql,p=[])=>{
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:owner}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:[{id:sessionId}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor:owner,active:true,eligible:true,session:true}]};
 if(sql.startsWith('select owner_id,request_id'))return {rows:rows.filter(r=>r.owner_id===p[0]&&r.request_id===p[1])};
 if(sql.startsWith('select private.consume_privacy_intake_quota')){quota++;return {rows:[{allowed:true}]};}
 if(sql.startsWith('insert into private.privacy_review_requests')){const row={owner_id:p[0],request_id:p[1],request_type:p[2],state:'pending_review',created_at:time,updated_at:time};rows.push(row);return {rows:[row]};}
 if(sql.startsWith('select private.consume_privacy_read_quota')){assert.equal(p[0],owner);calls.push({operation:p[1]});return {rows:[{allowed:mode!=='limited'}]};}
 if(sql.startsWith('select id,full_name,phone')){assert.deepEqual(p,[owner]);return {rows:[{id:owner,...profile,private:'PRIVATE'}]};}
 if(sql.startsWith('select r.owner_id'))return {rows:rows.filter(r=>r.owner_id===p[0]&&r.request_id===p[1])};
 throw Error('Unexpected fixture SQL');
},release:async()=>{}})};
const req=(path,body,options={})=>new Request((options.url||origin)+path,{method:'POST',headers:{origin,authorization:'Bearer '+credential,...(body===undefined?{}:{'content-type':'application/json'}),...options.headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
const submission={requestId,type:'data-access-review',confirmation:true};
const closed=createPrivacyRouter({origin,features:{intake:true,status:true,export:true,admin:true}});
for(const path of ['/privacy/requests','/privacy/request-status','/privacy/profile-export','/privacy-admin/requests','/privacy-admin/decisions'])assert.equal((await closed(req(path))).status,503);
assert.equal((await closed(req('/privacy/delete'))).status,404);
assert.throws(()=>createPrivacyRouter({enabled:true,origin,features:{export:true},verifySession:base.verifySession}));
const router=createPrivacyRouter({...base,enabled:true,features:{intake:true,status:true,export:true}});
assert.equal((await router(req('/privacy-admin/requests',{}))).status,503);
assert.equal((await router(req('/privacy/delete',{}))).status,404);
assert.equal((await router(req('/privacy/requests',submission,{url:'https://foreign.invalid'}))).status,403);
assert.equal((await router(req('/privacy/requests',submission,{headers:{authorization:''}}))).status,401);
const intake=await router(req('/privacy/requests',submission));assert.equal(intake.status,202);assert.deepEqual(await intake.json(),{status:'pending_review',requestId,type:submission.type,accountDeleted:false});
assert.equal((await router(req('/privacy/requests',submission))).status,200);assert.equal(rows.length,1);assert.equal(quota,1);
const result=await router(req('/privacy/request-status',{requestId}));assert.equal(result.status,200);assert.equal((await result.json()).reviewState,'pending_review');assert.equal(calls.at(-1).operation,'privacy-status');
rows[0].state='closed_without_action';assert.equal((await (await router(req('/privacy/request-status',{requestId}))).json()).reviewState,'closed');
const exp=await router(req('/privacy/profile-export'));assert.equal(exp.status,200);assert.deepEqual((await exp.json()).profile,profile);assert.equal(calls.at(-1).operation,'profile-export');
mode='limited';assert.equal((await router(req('/privacy/profile-export'))).status,429);assert.equal((await router(req('/privacy/request-status',{requestId}))).status,429);
console.log('PASS privacy router: closed gates, owner intake, status mapping, profile projection and read quota binding (synthetic dependencies)');

const defaultRouter=createPrivacyRouter({...base,admitRead:undefined,readOwnProfile:undefined,enabled:true,features:{status:true,export:true}});
mode='normal';
const defaultStatus=await defaultRouter(req('/privacy/request-status',{requestId}));assert.equal(defaultStatus.status,200);assert.equal((await defaultStatus.json()).reviewState,'closed');assert.equal(calls.at(-1).operation,'privacy-status');
const defaultExport=await defaultRouter(req('/privacy/profile-export'));assert.equal(defaultExport.status,200);assert.deepEqual((await defaultExport.json()).profile,profile);assert.equal(calls.at(-1).operation,'profile-export');
mode='limited';assert.equal((await defaultRouter(req('/privacy/profile-export'))).status,429);assert.equal((await defaultRouter(req('/privacy/request-status',{requestId}))).status,429);
console.log('PASS default privacy database adapters and separate read quotas (synthetic connection)');
