import test from 'node:test';
import assert from 'node:assert/strict';
import {recruitmentLocale,prepareRecruitmentPhrase as prepare,recruitmentPhraseIds} from '../client/proposals/ai-multilingual-foundation.mjs';
const input=(overrides={})=>({consent:true,phraseId:'confirm-interview',from:'en',to:'km',...overrides});
const denied={status:'unavailable',source:null,target:null,humanReviewRequired:true,messageSent:false};
test('shared locale contract maps exact supported UI, model and translation identifiers',()=>{
 for(const [value,expected] of Object.entries({en:{language:'en',ui:'en',translation:'en'},km:{language:'km',ui:'km',translation:'km'},zh:{language:'zh',ui:'zh-Hans',translation:'zh-CN'},'zh-Hans':{language:'zh',ui:'zh-Hans',translation:'zh-CN'},'zh-CN':{language:'zh',ui:'zh-Hans',translation:'zh-CN'}})){
  assert.deepEqual(recruitmentLocale(value),expected);assert.ok(Object.isFrozen(recruitmentLocale(value)));
 }
});
test('unsupported language identifiers do not silently fall back',()=>{
 for(const value of ['zh-Hant','zh-TW','fr','EN','__proto__','constructor',' en',null,{},1])assert.equal(recruitmentLocale(value),null);
});
test('three public recruitment phrases translate across all six directed language pairs',()=>{
 assert.equal(recruitmentPhraseIds.length,3);assert.ok(Object.isFrozen(recruitmentPhraseIds));
 let cases=0;
 for(const phraseId of recruitmentPhraseIds)for(const from of ['en','km','zh'])for(const to of ['en','km','zh']){
  if(from===to)continue;
  const result=prepare(input({phraseId,from,to}));
  assert.equal(result.status,'local-reviewed-phrase');assert.notEqual(result.source,result.target);
  assert.equal(result.humanReviewRequired,true);assert.equal(result.messageSent,false);
  if(to==='km')assert.match(result.target,/\p{Script=Khmer}/u);
  if(to==='zh')assert.match(result.target,/\p{Script=Han}/u);
  const reverse=prepare(input({phraseId,from:to,to:from}));assert.equal(reverse.target,result.source);assert.equal(reverse.source,result.target);
  cases++;
 }
 assert.equal(cases,18);
});
test('Chinese aliases canonicalize consistently and same-language pairs abstain',()=>{
 assert.deepEqual(prepare(input({to:'zh-Hans'})),prepare(input({to:'zh-CN'})));
 for(const from of ['en','km','zh','zh-Hans','zh-CN'])assert.deepEqual(prepare(input({from,to:recruitmentLocale(from).translation})),denied);
});
test('explicit true consent and known phrase are mandatory',()=>{
 for(const consent of [false,0,1,null,undefined,'true'])assert.deepEqual(prepare(input({consent})),denied);
 for(const phraseId of ['__proto__','private-message','constructor','unknown',{},null])assert.deepEqual(prepare(input({phraseId})),denied);
 assert.deepEqual(prepare(input({to:'zh-Hant'})),denied);
});
test('reject extra private text, credentials or account fields without evaluating getters',()=>{
 for(const key of ['text','cv','applicant','company','accountId','accessToken','message','recipient']){
  let reads=0;const record=input();Object.defineProperty(record,key,{get(){reads++;return 'SYNTHETIC_PRIVATE';}});
  assert.deepEqual(prepare(record),denied);assert.equal(reads,0);
 }
});
test('reject malformed records and accessor or revoked proxy inputs',()=>{
 for(const record of [null,[],Object.create(input())])assert.deepEqual(prepare(record),denied);
 let reads=0;const record=input();Object.defineProperty(record,'from',{get(){reads++;return 'en';}});
 assert.deepEqual(prepare(record),denied);assert.equal(reads,0);
 const p=Proxy.revocable(input(),{});p.revoke();assert.deepEqual(prepare(p.proxy),denied);
});
test('outputs immutable minimal human-reviewed text without transmission or automatic action',()=>{
 for(const result of [prepare(input()),prepare(null)]){
  assert.ok(Object.isFrozen(result));assert.deepEqual(Object.keys(result).sort(),['humanReviewRequired','messageSent','source','status','target']);
  assert.equal(result.humanReviewRequired,true);assert.equal(result.messageSent,false);
 }
});
