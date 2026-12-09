import assert from 'node:assert/strict';
import {createRecruitmentAdminRouter} from '../server/proposals/recruitment-admin-router.mjs';
import {startRecruitmentAdmin} from '../client/proposals/recruitment-admin-bootstrap.mjs';
const origin='https://fixture.invalid';
const request=(path,otherOrigin=origin)=>new Request(origin+path,{method:'POST',headers:{origin:otherOrigin,'content-type':'application/json'},body:'{}'});
const disabled=createRecruitmentAdminRouter({origin,features:{market:true}});
assert.equal((await disabled(request('/vacancy-import/market-intelligence'))).status,503);
assert.equal((await disabled(request('/vacancy-import/publish'))).status,404);
assert.throws(()=>createRecruitmentAdminRouter({origin,features:{publish:true}}));
let connections=0;
const router=createRecruitmentAdminRouter({origin,enabled:true,features:{market:true},connect:async()=>{connections++;throw Error('Unexpected connection');},verifyCredential:async()=>{throw Error('Unexpected credential verification');}});
assert.equal((await router(request('/vacancy-import/history'))).status,503);
assert.equal((await router(request('/vacancy-import/market-intelligence','https://foreign.invalid'))).status,403);
assert.equal((await router(request('/vacancy-import/market-intelligence'))).status,401);assert.equal(connections,0);
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}}
const document={createElement:t=>new El(t)},importRoot=new El('main'),marketRoot=new El('main');
let session={owner:'94000000-0000-4000-8000-000000000001',generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'};
const deps={origin,document,importRoot,marketRoot,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async()=>{throw Error('Unexpected request');},makeId:()=>session.owner,features:{imports:true,market:true}};
assert.equal(startRecruitmentAdmin(deps).sync(),false);
assert.throws(()=>startRecruitmentAdmin({...deps,enabled:true,marketRoot:importRoot}));
const view=startRecruitmentAdmin({...deps,enabled:true});assert.equal(view.sync(),true);assert.ok(importRoot.children.length&&marketRoot.children.length);
session={...session,verifiedAdmin:false,generation:2};assert.equal(view.sync(),false);assert.equal(importRoot.children.length,0);assert.equal(marketRoot.children.length,0);view.destroy();assert.equal(view.sync(),false);
console.log('PASS inactive recruitment composition, independent feature gates, no publication and shared lifecycle cleanup');

 // Scheduler operational monitoring has its own gate and distinct read-only root.
const schedulerRoot=new El('main'),schedulerPath='/vacancy-import/scheduler-history';
assert.equal((await disabled(request(schedulerPath))).status,503);
assert.equal((await router(request(schedulerPath))).status,503);
const schedulerRouter=createRecruitmentAdminRouter({origin,enabled:true,features:{schedulerHistory:true},connect:async()=>{connections++;throw Error('Unexpected connection');},verifyCredential:async()=>{throw Error('Unexpected credential verification');}});
assert.equal((await schedulerRouter(request(schedulerPath,'https://foreign.invalid'))).status,403);
assert.equal((await schedulerRouter(request(schedulerPath))).status,401);
for(const route of ['/vacancy-import/scheduler-dispatch','/vacancy-import/scheduler-retry','/vacancy-import/scheduler-unlock'])assert.equal((await schedulerRouter(request(route))).status,404);
assert.equal(connections,0);
session={...session,verifiedAdmin:true,generation:3};
const schedulerOpts={...deps,features:{schedulerHistory:true},schedulerHistoryRoot:schedulerRoot};
assert.equal(startRecruitmentAdmin(schedulerOpts).sync(),false);
assert.equal(schedulerRoot.children.length,0);
assert.throws(()=>startRecruitmentAdmin({...schedulerOpts,enabled:true,schedulerHistoryRoot:null}),/Distinct dashboard roots/);
assert.throws(()=>startRecruitmentAdmin({...schedulerOpts,enabled:true,features:{imports:true,schedulerHistory:true},schedulerHistoryRoot:importRoot}),/Distinct dashboard roots/);
const closedScheduler=startRecruitmentAdmin({...schedulerOpts,enabled:true,features:{schedulerHistory:false}});assert.equal(closedScheduler.sync(),false);assert.equal(schedulerRoot.children.length,0);closedScheduler.destroy();
const schedulerView=startRecruitmentAdmin({...schedulerOpts,enabled:true});assert.equal(schedulerView.sync(),true);assert.ok(schedulerRoot.children.length);
session={...session,verifiedAdmin:false,generation:4};assert.equal(schedulerView.sync(),false);assert.equal(schedulerRoot.children.length,0);
schedulerView.destroy();
console.log('PASS scheduler history composition: independent server and browser gates, distinct roots, no dispatch routes and role-loss cleanup');

