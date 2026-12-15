import assert from 'node:assert/strict';
import {createPrivacyRequestHandler} from '../server/proposals/privacy-request-http.mjs';
const origin='https://fixture.invalid',owner='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',requestId='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
const credential='synthetic.fixture.token',session={verified:true,anonymous:false,ownerId:owner,sessionId},input={requestId,type:'account-erasure-review',confirmation:true};
const req=(body=input,overrides={})=>new Request(overrides.url||origin+'/privacy/requests',{method:overrides.method||'POST',headers:{origin,authorization:'Bearer '+credential,'content-type':'application/json',...overrides.headers},...(overrides.method==='GET'?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
let calls=0,verified=0,mode='created';
const deps={enabled:true,origin,verifySession:async token=>{assert.equal(token,credential);verified++;return mode==='anonymous'?{...session,anonymous:true}:mode==='revoked'&&verified===2?null:mode==='changed'&&verified===2?{...session,ownerId:other}:session;},submitReview:async data=>{calls++;assert.deepEqual(data,{credential,ownerId:owner,sessionId,requestId,type:input.type});if(mode==='error')throw Error('PRIVATE');return {outcome:mode==='foreign'?'created':mode,ownerId:mode==='foreign'?other:owner,requestId,type:input.type,state:'pending_review',internal:'PRIVATE'};}};
const handler=createPrivacyRequestHandler(deps);
assert.equal((await createPrivacyRequestHandler()(req())).status,503);
assert.equal((await handler(req(input,{method:'GET'}))).status,405);
assert.equal((await handler(req(input,{headers:{origin:'https://foreign.invalid'}}))).status,403);
assert.equal((await handler(req(input,{url:origin+'/privacy/requests?owner='+other}))).status,400);
assert.equal((await handler(req(input,{headers:{authorization:''}}))).status,401);
for(const body of [{...input,ownerId:other},{...input,confirmation:false},{...input,type:'delete-now'},{...input,requestId:'bad'},'x'.repeat(1025),'{bad'])assert.equal((await handler(req(body))).status,400);
for(const state of ['anonymous','revoked','changed']){mode=state;verified=0;assert.equal((await handler(req())).status,403);}
assert.equal(calls,0);
for(const [state,status] of [['created',202],['existing',200],['rate_limited',429],['conflict',409],['denied',403],['foreign',503],['error',503]]){mode=state;verified=0;const response=await handler(req());assert.equal(response.status,status);assert.match(response.headers.get('cache-control'),/no-store/);const result=await response.json();assert.ok(!JSON.stringify(result).includes('PRIVATE'));if(status===202||status===200)assert.deepEqual(result,{status:'pending_review',requestId,type:input.type,accountDeleted:false});}
console.log('PASS inactive privacy intake: explicit confirmation, owner/session binding, bounded body, conflict and intake-only outcomes (synthetic adapter)');
