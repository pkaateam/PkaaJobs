import test from 'node:test';
import assert from 'node:assert/strict';
import {createModelProvider} from '../server/proposals/ai-model-provider.mjs';
import {createAdministratorModelAdvisory} from '../server/proposals/ai-administrator-advisory.mjs';
import {administratorAdvice} from '../server/admin-advisor.mjs';
const fixture = () => ({identity:{rolesVerified:true,roles:['admin'],email:'PRIVATE_EMAIL'},overview:{pending_verifications:2,vacancy_health:{pending:3},notes:'PRIVATE_NOTE'},incidents:{open:4,active_critical:1}});
const enabled = {enabled:true,admitFreeRequest:async()=>true,provider:async()=>({index:1})};
test('default disabled and missing dependencies never invoke model',async()=>{
  let calls=0;
  const provider=async()=>{calls++;return {index:1};};
  for(const opts of [{provider,admitFreeRequest:async()=>true},{enabled:true,provider},{enabled:true,provider,admitFreeRequest:async()=>false},{enabled:true,provider,admitFreeRequest:async()=>1}]){
    assert.equal((await createModelProvider(opts).reviewGuidance()).source,'offline');
  }
  assert.equal(calls,0);
});
test('only fixed public template payload crosses boundary; one reservation and one call',async()=>{
  let admissions=0,calls=0;
  const advise=createAdministratorModelAdvisory({enabled:true,admitFreeRequest:async (x,{signal})=>{
    admissions++;assert.deepEqual(x,{task:'public-review-guidance',units:1});assert.ok(signal instanceof AbortSignal);return true;
  },provider:async (x,{signal})=>{
    calls++;assert.equal(admissions,1);assert.deepEqual(Object.keys(x).sort(),['choices','locale','task']);assert.equal(x.locale,'en');assert.ok(Object.isFrozen(x.choices));assert.ok(signal instanceof AbortSignal);assert.doesNotMatch(JSON.stringify(x),/PRIVATE|pending|critical/i);return {index:1};
  }});
  const input=fixture(),actual=await advise(input);
  assert.equal(actual.guidance.source,'model-selection');assert.equal(actual.guidance.humanReviewRequired,true);
  const {guidance,...base}=actual;assert.deepEqual(base,administratorAdvice(input));assert.equal(calls,1);assert.equal(admissions,1);
});
test('unverified or unauthorized admin never reaches admission',async()=>{
  let calls=0;
  const advise=createAdministratorModelAdvisory({...enabled,admitFreeRequest:async()=>{calls++;return true;}});
  for(const identity of [{rolesVerified:false,roles:['admin']},{rolesVerified:true,roles:['candidate']}])await assert.rejects(advise({...fixture(),identity}),/authorization/);
  assert.equal(calls,0);
});
test('invalid output, arbitrary text, extra action and exceptions fail closed',async()=>{
  const getter=Object.defineProperty({},'index',{get(){throw Error('getter');}});
  for(const value of [null,{}, {index:99},{index:-1},{index:'1'},{index:1,action:'deploy'},{text:'arbitrary'},getter,Object.create({index:1})]){
    const r=await createModelProvider({...enabled,provider:async()=>value}).reviewGuidance();
    assert.equal(r.source,'offline');assert.equal(r.humanReviewRequired,true);
  }
  assert.equal((await createModelProvider({...enabled,provider:async()=>{throw Error('PRIVATE');}}).reviewGuidance()).source,'offline');
});
test('admission timeout never triggers provider after late admission',async()=>{
  let complete,calls=0,signal;
  const model=createModelProvider({...enabled,timeoutMs:15,admitFreeRequest:(_,opts)=>{signal=opts.signal;return new Promise(r=>complete=r);},provider:async()=>{calls++;return {index:1};}});
  assert.equal((await model.reviewGuidance()).source,'offline');assert.equal(signal.aborted,true);
  complete(true);await Promise.resolve();await Promise.resolve();assert.equal(calls,0);
});
test('provider timeout aborts signal; late rejection cannot change result or retry',async()=>{
  let reject,calls=0,signal;
  const model=createModelProvider({...enabled,timeoutMs:15,provider:(_,opts)=>{calls++;signal=opts.signal;return new Promise((_,r)=>reject=r);}});
  const r=await model.reviewGuidance();assert.equal(r.source,'offline');assert.equal(signal.aborted,true);
  reject(Error('late private error'));await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);
});
test('supported locales return reviewed templates and unknown locale denies admission',async()=>{
  let calls=0;
  const model=createModelProvider({...enabled,provider:async()=>{calls++;return {index:1};}});
  for(const locale of ['en','km','zh']) assert.equal((await model.reviewGuidance(locale)).source,'model-selection');
  for(const locale of ['__proto__','constructor','fr',{},null])assert.equal((await model.reviewGuidance(locale)).source,'unavailable');
  assert.equal(calls,3);
});
test('invalid deadlines rejected',()=>{for(const timeoutMs of [0,-1,5001,NaN,1.5])assert.throws(()=>createModelProvider({timeoutMs}),/deadline/);});

test('admission rejection is contained without model invocation or private error disclosure',async()=>{
  let calls=0;
  const model=createModelProvider({...enabled,admitFreeRequest:async()=>{throw Error('PRIVATE_ADMISSION_FAILURE');},provider:async()=>{calls++;return {index:1};}});
  const r=await model.reviewGuidance();
  assert.equal(r.source,'offline');assert.equal(r.humanReviewRequired,true);assert.equal(calls,0);
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE_ADMISSION_FAILURE/);
});
