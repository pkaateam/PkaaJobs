import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewGuidanceTemplates} from '../server/proposals/ai-model-provider.mjs';
import {localGuidanceProvider} from '../server/proposals/ai-local-guidance-model.mjs';
import {createLocalAdministratorModelAdvisory} from '../server/proposals/ai-local-administrator-advisory.mjs';
import {administratorAdvice} from '../server/admin-advisor.mjs';
const fixture=()=>({identity:{rolesVerified:true,roles:['admin'],email:'PRIVATE'},overview:{pending_verifications:2,vacancy_health:{pending:3}},incidents:{open:4,active_critical:1}});
const payload=locale=>Object.freeze({task:'select-template',locale,choices:reviewGuidanceTemplates[locale]});
const opts=()=>({signal:new AbortController().signal});
test('real local learned inference selects explicit human-review template in each supported locale',async()=>{
 for(const locale of ['en','km','zh']){
  assert.deepEqual(await localGuidanceProvider(payload(locale),opts()),{index:1});
 }
});
test('local provider rejects non-reviewed text, arbitrary task, malformed locale and extra fields',async()=>{
 const p=payload('en');
 for(const invalid of [null,{}, {...p,choices:[...p.choices]}, {...p,choices:['private','text']},{...p,locale:'__proto__'},{...p,task:'generate'}, {...p,account:'PRIVATE'}]){
  assert.equal(await localGuidanceProvider(invalid,opts()),null);
 }
});
test('local provider rejects accessor payloads without evaluating them',async()=>{
 const p=Object.defineProperty({...payload('en')},'choices',{get(){throw Error('must not run');}});
 assert.equal(await localGuidanceProvider(p,opts()),null);
});
test('aborted or missing signal denies local inference',async()=>{
 const controller=new AbortController();controller.abort();
 assert.equal(await localGuidanceProvider(payload('en'),{signal:controller.signal}),null);
 assert.equal(await localGuidanceProvider(payload('en')),null);
});
test('local administrator composition is disabled by default and requires admission',async()=>{
 let calls=0;const admission=async()=>{calls++;return true;};
 for(const config of [{admitFreeRequest:admission},{enabled:true},{enabled:true,admitFreeRequest:async()=>false}]){
  assert.equal((await createLocalAdministratorModelAdvisory(config)(fixture())).guidance.source,'offline');
 }
 assert.equal(calls,0);
});
test('enabled local composition uses actual learned inference without changing recommendations',async()=>{
 let calls=0;
 const advise=createLocalAdministratorModelAdvisory({enabled:true,admitFreeRequest:async request=>{calls++;assert.deepEqual(request,{task:'public-review-guidance',units:1});return true;}});
 for(const locale of ['en','km','zh']){
  const input=fixture(),{guidance,...base}=await advise(input,locale);
  assert.deepEqual(base,administratorAdvice(input));assert.equal(guidance.source,'model-selection');
  assert.equal(guidance.text,reviewGuidanceTemplates[locale][1]);assert.equal(guidance.humanReviewRequired,true);
 }
 assert.equal(calls,3);
});
test('local composition rejects unauthorized identities before admission',async()=>{
 let calls=0;
 const advise=createLocalAdministratorModelAdvisory({enabled:true,admitFreeRequest:async()=>{calls++;return true;}});
 await assert.rejects(advise({...fixture(),identity:{rolesVerified:true,roles:['candidate']}}),/authorization/);
 assert.equal(calls,0);
});
