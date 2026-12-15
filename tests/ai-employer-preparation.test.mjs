import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareEmployerGuidance as prepare} from '../client/proposals/ai-employer-preparation.mjs';
const input=(overrides={})=>({consent:true,locale:'en',goal:'duties',...overrides});
const deny={status:'unavailable',text:null,humanReviewRequired:true,applicantAssessment:'not-performed',vacancyPublished:false};
test('three employer preparation goals across three locales select distinct reviewed text',()=>{
 const outputs=[];
 for(const locale of ['en','km','zh']){
  const localized=['duties','conditions','inclusive-wording'].map(goal=>prepare(input({locale,goal})));
  assert.ok(localized.every(r=>r.status==='local-model-selection'&&r.text.length>0));
  assert.equal(new Set(localized.map(r=>r.text)).size,3);
  outputs.push(...localized.map(r=>r.text));
 }
 assert.equal(new Set(outputs).size,9);
 assert.match(outputs[0],/main duties/);assert.match(outputs[1],/pay range/);assert.match(outputs[2],/neutral, job-related/);
 assert.match(outputs[3],/\p{Script=Khmer}/u);assert.match(outputs[6],/\p{Script=Han}/u);
});
test('explicit true consent required',()=>{for(const v of [false,null,1,'true',undefined])assert.deepEqual(prepare(input({consent:v})),deny);});
test('extra private or applicant characteristics are rejected without reading values',()=>{
 for(const key of ['candidate','cv','age','gender','religion','disability','salaryHistory','accountId','vacancyText','token']){
  let reads=0;const x=input();Object.defineProperty(x,key,{get(){reads++;return 'PRIVATE';}});
  assert.deepEqual(prepare(x),deny);assert.equal(reads,0);
 }
});
test('reject unsupported locales, non-preparation goals and malformed input',()=>{
 for(const x of [null,[],Object.create(input()),input({locale:'__proto__'}),input({goal:'rank-applicants'}),input({goal:'publish'}),input({goal:'reject'}),input({goal:{}})])assert.deepEqual(prepare(x),deny);
});
test('reject accessor fields and hostile descriptor exceptions',()=>{
 let reads=0;const x=input();Object.defineProperty(x,'goal',{get(){reads++;return 'duties';}});
 assert.deepEqual(prepare(x),deny);assert.equal(reads,0);
 const revocable=Proxy.revocable(input(),{});revocable.revoke();assert.deepEqual(prepare(revocable.proxy),deny);
});
test('outputs immutable advisory only with no hiring or publication action',()=>{
 for(const value of [prepare(input()),prepare(null)]){
  assert.ok(Object.isFrozen(value));assert.equal(value.humanReviewRequired,true);
  assert.equal(value.applicantAssessment,'not-performed');assert.equal(value.vacancyPublished,false);
  assert.deepEqual(Object.keys(value).sort(),['applicantAssessment','humanReviewRequired','status','text','vacancyPublished']);
 }
});
