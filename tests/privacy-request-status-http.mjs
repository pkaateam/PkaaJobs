import assert from 'node:assert/strict';
import {createPrivacyStatusHandler} from '../server/proposals/privacy-request-status-http.mjs';
const origin='https://fixture.invalid',ownerId='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',requestId='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
const credential='synthetic.fixture.token',session={verified:true,anonymous:false,ownerId,sessionId},row={ownerId,requestId,type:'account-erasure-review',state:'pending_review',createdAt:'2026-12-03T00:00:00.000Z',updatedAt:'2026-12-03T01:00:00.000Z',reviewerNotes:'PRIVATE NOTES'};
const req=(body={requestId},options={})=>new Request(options.url||origin+'/privacy/request-status',{method:options.method||'POST',headers:{origin,authorization:'Bearer '+credential,'content-type':'application/json',...options.headers},...(options.method==='GET'?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
let mode='ok',checks=0,reads=0;
const handler=createPrivacyStatusHandler({enabled:true,origin,verifySession:async token=>{assert.equal(token,credential);checks++;return mode==='anonymous'?{...session,anonymous:true}:mode==='revoked'&&checks===3?null:session;},admit:async op=>{assert.deepEqual(op,{ownerId,sessionId,operation:'privacy-status'});return mode!=='limited';},readStatus:async op=>{reads++;assert.deepEqual(op,{credential,ownerId,sessionId,requestId});if(mode==='error')throw Error('PRIVATE');return mode==='absent'?null:mode==='foreign'?{...row,ownerId:other}:mode==='mismatch'?{...row,requestId:other}:mode==='invalid-state'?{...row,state:'deleted'}:mode==='invalid-time'?{...row,updatedAt:'2026-12-02T00:00:00.000Z'}:mode==='closed'?{...row,state:'closed'}:row;}});
assert.equal((await createPrivacyStatusHandler()(req())).status,503);
assert.equal((await handler(req(undefined,{method:'GET'}))).status,405);
assert.equal((await handler(req(undefined,{headers:{origin:'https://foreign.invalid'}}))).status,403);
assert.equal((await handler(req(undefined,{headers:{authorization:''}}))).status,401);
assert.equal((await handler(req(undefined,{url:origin+'/privacy/request-status?owner='+other}))).status,400);
for(const body of [{requestId,ownerId:other},{requestId:'bad'},'x'.repeat(257),'{bad'])assert.equal((await handler(req(body))).status,400);
mode='anonymous';assert.equal((await handler(req())).status,403);
mode='limited';assert.equal((await handler(req())).status,429);assert.equal(reads,0);
for(const [state,status] of [['ok',200],['closed',200],['absent',404],['foreign',404],['mismatch',404],['invalid-state',503],['invalid-time',503],['error',503],['revoked',403]]){
 mode=state;checks=0;const response=await handler(req());assert.equal(response.status,status,state);assert.match(response.headers.get('cache-control'),/no-store/);
 const result=await response.json();assert.ok(!JSON.stringify(result).includes('PRIVATE'));
 if(status===200){assert.deepEqual(Object.keys(result).sort(),['createdAt','requestId','reviewState','scope','status','type','updatedAt']);assert.equal(result.reviewState,state==='closed'?'closed':'pending_review');assert.equal(result.scope,'review-status-only');}
 if(status===404)assert.deepEqual(result,{status:'not_found'});
}
console.log('PASS privacy request status proposal: owner/session binding, no existence disclosure, bounded input and minimized review status (synthetic only)');
