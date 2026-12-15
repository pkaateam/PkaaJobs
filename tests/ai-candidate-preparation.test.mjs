import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCandidateGuidance as prepare} from '../client/proposals/ai-candidate-preparation.mjs';
const input={consent:true,locale:'en',goal:'requirements'};
test('candidate local classifier selects distinct reviewed preparation templates in three languages',()=>{
 for(const locale of ['en','km','zh']){
  const results=['requirements','evidence','practice'].map(goal=>prepare({consent:true,locale,goal}));
  assert.ok(results.every(r=>r.status==='local-model-selection'&&r.humanReviewRequired&&r.eligibility==='not-assessed'&&!r.applicationSent));
  assert.equal(new Set(results.map(r=>r.text)).size,3);
 }
 assert.equal(prepare(input).text,'Review the vacancy and confirm its requirements before applying.');
});
test('no explicit consent means no inference',()=>{
 for(const consent of [false,null,1,'true',undefined])assert.equal(prepare({...input,consent}).status,'unavailable');
});
test('reject private or extra input rather than process candidate identity or CV',()=>{
 for(const extra of [{cv:'PRIVATE'},{accountId:'PRIVATE'},{salary:100},{age:30},{skills:['PRIVATE']}])assert.deepEqual(prepare({...input,...extra}),{status:'unavailable',text:null,humanReviewRequired:true,eligibility:'not-assessed',applicationSent:false});
});
test('reject accessors, inherited records, unknown goals and locales',()=>{
 let called=false;const record={...input};Object.defineProperty(record,'goal',{get(){called=true;return 'requirements';}});
 assert.equal(prepare(record).status,'unavailable');assert.equal(called,false);
 for(const value of [Object.create(input),null,[],{...input,goal:'private text'},{...input,locale:'fr'},{...input,locale:'__proto__'}])assert.equal(prepare(value).status,'unavailable');
});
test('local preparation returns immutable minimal human-reviewed output',()=>{
 const result=prepare(input);assert.ok(Object.isFrozen(result));assert.deepEqual(Object.keys(result).sort(),['applicationSent','eligibility','humanReviewRequired','status','text']);
 assert.equal(result.applicationSent,false);assert.equal(result.eligibility,'not-assessed');
});
