import test from 'node:test';
import assert from 'node:assert/strict';
import {createDurableLocalAdmission,createGovernedLocalAdministratorAdvisory} from '../server/proposals/ai-durable-admission.mjs';
const request=Object.freeze({task:'public-review-guidance',units:1});
const opts=()=>({signal:new AbortController().signal});
const yes={rowCount:1,rows:[{admitted:true}]};
const fixture=()=>({identity:{rolesVerified:true,roles:['admin'],email:'PRIVATE'},overview:{pending_verifications:2,vacancy_health:{pending:3}},incidents:{open:4,active_critical:1}});
test('disabled, missing, malformed and aborted admission never touch database',async()=>{
 let calls=0;const executeCommitted=async()=>{calls++;return yes;};
 assert.equal(await createDurableLocalAdmission({executeCommitted})(request,opts()),false);
 assert.equal(await createDurableLocalAdmission({enabled:true})(request,opts()),false);
 const admit=createDurableLocalAdmission({enabled:true,executeCommitted});
 for(const v of [null,{}, {...request,units:2},{...request,account:'PRIVATE'},Object.create(request),Object.defineProperty({...request},'units',{get(){throw Error('getter');}})])assert.equal(await admit(v,opts()),false);
 const c=new AbortController();c.abort();assert.equal(await admit(request,{signal:c.signal}),false);
 assert.equal(calls,0);
});
test('fixed database statement only and confirmed single boolean row',async()=>{
 const admit=createDurableLocalAdmission({enabled:true,executeCommitted:async(q,p,{signal})=>{
  assert.equal(q,'select pkaa_ai_review.reserve_local_guidance() as admitted');assert.deepEqual(p,[]);assert.ok(signal instanceof AbortSignal);return yes;
 }});
 assert.equal(await admit(request,opts()),true);
});
test('denied, ambiguous, malformed and rejected execution fail closed',async()=>{
 for(const value of [null,{rowCount:0,rows:[]},{rowCount:1,rows:[{admitted:false}]},{rowCount:1,rows:[{admitted:'true'}]},{rowCount:2,rows:[{admitted:true}]}]){
  assert.equal(await createDurableLocalAdmission({enabled:true,executeCommitted:async()=>value})(request,opts()),false);
 }
 assert.equal(await createDurableLocalAdmission({enabled:true,executeCommitted:async()=>{throw Error('PRIVATE');}})(request,opts()),false);
});
test('two in-flight maximum, no queue, aborted pending call holds slot until settled',async()=>{
 const pending=[];const admit=createDurableLocalAdmission({enabled:true,executeCommitted:()=>new Promise(r=>pending.push(r))});
 const c=new AbortController(),a=admit(request,{signal:c.signal}),b=admit(request,opts());
 c.abort();assert.equal(await admit(request,opts()),false);assert.equal(pending.length,2);
 pending[0](yes);assert.equal(await a,false);
 const d=admit(request,opts());assert.equal(pending.length,3);pending[1](yes);pending[2](yes);
 assert.equal(await b,true);assert.equal(await d,true);
});
test('governed composition requires authorization and confirmed quota',async()=>{
 let calls=0;const executeCommitted=async()=>{calls++;return yes;};
 const advise=createGovernedLocalAdministratorAdvisory({enabled:true,executeCommitted});
 await assert.rejects(advise({...fixture(),identity:{rolesVerified:false,roles:['admin']}}),/authorization/);assert.equal(calls,0);
 const result=await advise(fixture(),'en');assert.equal(result.guidance.source,'model-selection');assert.equal(result.guidance.humanReviewRequired,true);assert.equal(calls,1);
 assert.equal((await createGovernedLocalAdministratorAdvisory({enabled:true,executeCommitted:async()=>({rowCount:1,rows:[{admitted:false}]})})(fixture())).guidance.source,'offline');
});
test('timeout consumes no later inference and does not release pending capacity prematurely',async()=>{
 const pending=[];const advise=createGovernedLocalAdministratorAdvisory({enabled:true,timeoutMs:10,executeCommitted:()=>new Promise(r=>pending.push(r))});
 const results=await Promise.all([advise(fixture()),advise(fixture())]);assert.ok(results.every(r=>r.guidance.source==='offline'));
 assert.equal((await advise(fixture())).guidance.source,'offline');assert.equal(pending.length,2);
 pending.forEach(r=>r(yes));await new Promise(r=>setImmediate(r));
});
