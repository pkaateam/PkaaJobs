import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readHistoricalSource} from './integration-historical-source.mjs';
import {execFileSync} from 'node:child_process';
import {prepareCandidateGuidance} from '../client/proposals/ai-candidate-preparation.mjs';
import {prepareEmployerGuidance} from '../client/proposals/ai-employer-preparation.mjs';
import {recruitmentLocale,prepareRecruitmentPhrase} from '../client/proposals/ai-multilingual-foundation.mjs';
import {createLocalAdministratorModelAdvisory} from '../server/proposals/ai-local-administrator-advisory.mjs';
import {administratorAdvice} from '../server/admin-advisor.mjs';
import {reviewGuidanceTemplates} from '../server/proposals/ai-model-provider.mjs';
const fixture=()=>({identity:{rolesVerified:true,roles:['admin'],email:'SYNTHETIC_PRIVATE_ADMIN'},overview:{pending_verifications:2,vacancy_health:{pending:3}},incidents:{open:4,active_critical:1}});
const candidateGoals=['requirements','evidence','practice'],employerGoals=['duties','conditions','inclusive-wording'];
const phrases=['confirm-requirements','confirm-interview','confirm-conditions'];
const aliases=['en','km','zh','zh-Hans','zh-CN'];
const candidate=(locale,goal,consent=true)=>prepareCandidateGuidance({consent,locale,goal});
const employer=(locale,goal,consent=true)=>prepareEmployerGuidance({consent,locale,goal});
const phrase=(from,to,phraseId,consent=true)=>prepareRecruitmentPhrase({consent,from,to,phraseId});
test('all four scoped services compose using the common locale contract without changing their native outputs',async()=>{
 let admissions=0;
 const advice=createLocalAdministratorModelAdvisory({enabled:true,admitFreeRequest:async request=>{assert.deepEqual(request,{task:'public-review-guidance',units:1});admissions++;return true;}});
 let cases=0;
 for(const alias of aliases){
  const locale=recruitmentLocale(alias).language;
  for(const goal of candidateGoals){const result=candidate(locale,goal);assert.equal(result.status,'local-model-selection');assert.equal(result.humanReviewRequired,true);assert.equal(result.eligibility,'not-assessed');assert.equal(result.applicationSent,false);cases++;}
  for(const goal of employerGoals){const result=employer(locale,goal);assert.equal(result.status,'local-model-selection');assert.equal(result.humanReviewRequired,true);assert.equal(result.applicantAssessment,'not-performed');assert.equal(result.vacancyPublished,false);cases++;}
  for(const id of phrases)for(const target of ['en','km','zh'].filter(x=>x!==locale)){const result=phrase(alias,target,id);assert.equal(result.status,'local-reviewed-phrase');assert.equal(result.humanReviewRequired,true);assert.equal(result.messageSent,false);cases++;}
  const input=fixture(),{guidance,...base}=await advice(input,locale);
  assert.deepEqual(base,administratorAdvice(input));assert.deepEqual(guidance,{source:'model-selection',text:reviewGuidanceTemplates[locale][1],humanReviewRequired:true});cases++;
 }
 assert.equal(cases,65);assert.equal(admissions,5);
});
test('client preparation remains separate from administrator admission and exhausted allowance',async()=>{
 let attempts=0;
 const advice=createLocalAdministratorModelAdvisory({enabled:true,admitFreeRequest:async()=>++attempts===1});
 const first=await advice(fixture(),'en');assert.equal(first.guidance.source,'model-selection');
 for(const locale of ['en','km','zh']){
  for(const goal of candidateGoals)assert.equal(candidate(locale,goal).status,'local-model-selection');
  for(const goal of employerGoals)assert.equal(employer(locale,goal).status,'local-model-selection');
  for(const id of phrases)for(const target of ['en','km','zh'].filter(x=>x!==locale))assert.equal(phrase(locale,target,id).status,'local-reviewed-phrase');
 }
 assert.equal(attempts,1);
 const exhausted=await advice(fixture(),'km');assert.equal(exhausted.guidance.source,'offline');assert.equal(attempts,2);
});
test('client services independently deny missing consent and cross-module task inputs',()=>{
 for(const locale of ['en','km','zh']){
  for(const goal of candidateGoals){assert.equal(candidate(locale,goal,false).status,'unavailable');assert.equal(employer(locale,goal).status,'unavailable');}
  for(const goal of employerGoals){assert.equal(employer(locale,goal,false).status,'unavailable');assert.equal(candidate(locale,goal).status,'unavailable');}
  for(const id of phrases){assert.equal(phrase(locale,locale==='en'?'km':'en',id,false).status,'unavailable');assert.equal(candidate(locale,id).status,'unavailable');assert.equal(employer(locale,id).status,'unavailable');}
 }
});
test('private free text and identity fields are rejected without evaluation across local clients',()=>{
 for(const [invoke,input] of [[prepareCandidateGuidance,{consent:true,locale:'en',goal:'requirements'}],[prepareEmployerGuidance,{consent:true,locale:'en',goal:'duties'}],[prepareRecruitmentPhrase,{consent:true,from:'en',to:'km',phraseId:'confirm-interview'}]]){
  for(const key of ['text','cv','applicant','account','recipient','accessToken','company','salary']){
   let reads=0;const record={...input};Object.defineProperty(record,key,{get(){reads++;return 'SYNTHETIC_PRIVATE';}});
   const result=invoke(record);assert.equal(result.status,'unavailable');assert.equal(reads,0);assert.ok(!JSON.stringify(result).includes('SYNTHETIC_PRIVATE'));
  }
 }
});
test('unsupported locales abstain instead of silently selecting an unrelated language',async()=>{
 let admissions=0;const advice=createLocalAdministratorModelAdvisory({enabled:true,admitFreeRequest:async()=>{admissions++;return true;}});
 for(const locale of ['zh-Hant','zh-TW','fr','EN','__proto__','constructor']){
  assert.equal(recruitmentLocale(locale),null);assert.equal(candidate(locale,'requirements').status,'unavailable');assert.equal(employer(locale,'duties').status,'unavailable');assert.equal(phrase(locale,'km','confirm-interview').status,'unavailable');
  const result=await advice(fixture(),locale);assert.equal(result.guidance.source,'unavailable');
 }
 assert.equal(admissions,0);
});
test('cross-module client work cannot authorize administrator advisory or change its baseline',async()=>{
 let admissions=0;const advice=createLocalAdministratorModelAdvisory({enabled:true,admitFreeRequest:async()=>{admissions++;return true;}});
 assert.equal(candidate('en','requirements').status,'local-model-selection');assert.equal(employer('en','duties').status,'local-model-selection');assert.equal(phrase('en','km','confirm-interview').status,'local-reviewed-phrase');
 for(const role of ['candidate','employer'])await assert.rejects(advice({...fixture(),identity:{rolesVerified:true,roles:[role]}}),/authorization/);
 assert.equal(admissions,0);
 const input=fixture(),{guidance,...result}=await advice(input,'en');assert.deepEqual(result,administratorAdvice(input));assert.equal(guidance.humanReviewRequired,true);assert.equal(admissions,1);
});
test('accepted workflow, runtime, fixtures and historical manifests are unchanged',()=>{
 const root=new URL('../',import.meta.url),read=p=>readHistoricalSource(p,root,'utf8');
 const prior=p=>execFileSync('git',['show','9215b4510f978b53b1603429955e13aa8cf43e1c:'+p],{cwd:root,encoding:'utf8'});
 for(const p of ['index.html','.github/workflows/ai-r01-core-regression.yml','.github/workflows/ai-r04-employer-regression.yml','.github/workflows/ai-r05-multilingual-regression.yml','docs/ai-r03-final-acceptance.json','docs/ai-r04-final-acceptance.json','docs/ai-r05-final-acceptance.json','tests/ai-r03-final-acceptance.test.mjs','tests/ai-r04-final-acceptance.test.mjs','tests/ai-r05-final-acceptance.test.mjs','tests/ai-local-auth-acceptance.mjs','server/founder-telegram.mjs','server/proposals/telegram-founder-bot.mjs','server/proposals/telegram-ai-orchestrator.mjs'])assert.equal(read(p),prior(p),p);
});
