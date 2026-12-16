import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {createPublicTelegramGuidance as create} from '../server/proposals/telegram-public-ai-guidance.mjs';
import {createModelProvider,publicGuidanceTemplates as catalog,reviewGuidanceTemplates} from '../server/proposals/ai-model-provider.mjs';
import {localGuidanceProvider} from '../server/proposals/ai-local-guidance-model.mjs';
import {createTelegramDualBotReview} from '../server/proposals/telegram-dual-bot-composition.mjs';
import {createTelegramBotProposal} from '../server/proposals/telegram-bot.mjs';
const req={intent:'jobs',locale:'en'};
const permit=async()=>true;
const fallback={source:'offline',text:catalog.jobs.en[0]};
for(const locale of ['en','km','zh','zh-Hans'])test('local model and offline fallback: '+locale,async()=>{
 const model=create({enabled:true,admitRequest:permit}),offline=create();
 const canonical=locale==='zh-Hans'?'zh':locale;
 for(const intent of Object.keys(catalog)){
  const r=await model({intent,locale});
  assert.equal(r.source,'model-selection');assert.ok(catalog[intent][canonical].includes(r.text));
  assert.deepEqual(await offline({intent,locale}),{source:'offline',text:catalog[intent][canonical][0]});
 }
 assert.equal(model.getUsageSnapshot().selected,7);assert.equal(offline.getUsageSnapshot().providerCalls,0);
});
test('provider independence and fixed redacted request; arbitrary private fields never read',async()=>{
 let calls=0,admissions=0,reads=0;
 const input={...req,role:'user',cv:'PRIVATE_CV',token:'PRIVATE_TOKEN',chatId:123};
 Object.defineProperty(input,'message',{get(){reads++;throw Error('private');}});
 const client=create({enabled:true,admitRequest:async(x,o)=>{admissions++;assert.deepEqual(x,{role:'user',intent:'jobs',units:1});assert.ok(o.signal instanceof AbortSignal);assert.ok(Object.isFrozen(x));return true;},provider:async(x,o)=>{calls++;assert.deepEqual(x,{task:'select-template',locale:'en',choices:catalog.jobs.en});assert.ok(Object.isFrozen(x));assert.ok(Object.isFrozen(x.choices));assert.equal(o.signal.aborted,false);return {index:1};}});
 assert.deepEqual(await client(input),{source:'model-selection',text:catalog.jobs.en[1]});
 assert.deepEqual({calls,admissions,reads},{calls:1,admissions:1,reads:0});
 assert.doesNotMatch(JSON.stringify(client.getUsageSnapshot()),/PRIVATE|token|chatId|jobs/);
 assert.ok(Object.isFrozen(client.getUsageSnapshot()));
});
test('closed gates, absent quota, denial and unfamiliar role/task/locale fail closed',async()=>{
 let calls=0;const provider=async()=>{calls++;return {index:1};};
 for(const options of [{enabled:false,admitRequest:permit},{enabled:true},{enabled:true,admitRequest:async()=>false},{enabled:true,admitRequest:async()=>({allowed:true})},{enabled:true,admitRequest:async()=>{throw Error('private');}}]){
  assert.deepEqual(await create({...options,provider})(req),fallback);
 }
 const p=create({enabled:true,admitRequest:permit,provider});
 let getter=0;const bad={get intent(){getter++;return 'jobs';},locale:'en'};
 for(const input of [bad,{...req,role:'founder'},{...req,intent:'deploy'},{...req,intent:'__proto__'},{...req,locale:'fr'},Object.create(req),{...req,get locale(){getter++;return 'en';}}])assert.deepEqual(await p(input),{source:'unavailable',text:null});
 assert.equal(calls,0);assert.equal(getter,0);
});
test('malformed/provider errors and getters never become text or actions',async()=>{
 let getter=0;const accessor={get index(){getter++;return 1;}};
 for(const value of [accessor,{index:1,execute:'deploy'},{index:1,[Symbol('secret')]:1},Object.create({index:1}),{index:99},{index:'1'},{index:-1},{index:0.1},null,[],{text:'PRIVATE'}]){
  const p=create({enabled:true,admitRequest:permit,provider:async()=>value});
  assert.deepEqual(await p(req),fallback);assert.equal(p.getUsageSnapshot().invalidOutput,1);
 }
 assert.equal(getter,0);
 const p=create({enabled:true,admitRequest:permit,provider:async()=>{throw Error('PRIVATE');}});
 assert.deepEqual(await p(req),fallback);assert.equal(p.getUsageSnapshot().error,1);
});
test('admission deadline: abort, no late invocation, outstanding slot released only when settled',async()=>{
 let release,calls=0,signal;
 const p=create({enabled:true,timeoutMs:25,admitRequest:async(_,o)=>{signal=o.signal;return new Promise(r=>release=r);},provider:async()=>{calls++;return {index:1};}});
 assert.deepEqual(await p(req),fallback);assert.equal(signal.aborted,true);assert.equal(p.getUsageSnapshot().inFlight,1);
 release(true);await sleep(5);assert.equal(calls,0);assert.equal(p.getUsageSnapshot().inFlight,0);assert.equal(p.getUsageSnapshot().timeout,1);assert.equal(p.getUsageSnapshot().providerCalls,0);
});
test('uncooperative provider: bounded outstanding work, no retries or late result',async()=>{
 const releases=[],signals=[];let admits=0;
 const p=create({enabled:true,timeoutMs:25,admitRequest:async()=>{admits++;return true;},provider:async(_,o)=>{signals.push(o.signal);return new Promise(r=>releases.push(r));}});
 const a=p(req),b=p(req);assert.deepEqual(await p(req),fallback);
 assert.deepEqual(await a,fallback);assert.deepEqual(await b,fallback);
 assert.equal(admits,2);assert.equal(signals.length,2);assert.ok(signals.every(s=>s.aborted));assert.equal(p.getUsageSnapshot().inFlight,2);assert.equal(p.getUsageSnapshot().busy,1);assert.equal(p.getUsageSnapshot().timeout,2);
 assert.deepEqual(await p(req),fallback);assert.equal(admits,2);
 releases.forEach(r=>r({index:1}));await sleep(5);assert.equal(p.getUsageSnapshot().inFlight,0);assert.equal(p.getUsageSnapshot().selected,0);
});
test('original administrator provider contract preserved; unfamiliar arbitrary model input rejected',async()=>{
 const p=createModelProvider({enabled:true,admitFreeRequest:async x=>{assert.deepEqual(x,{task:'public-review-guidance',units:1});return true;},provider:localGuidanceProvider});
 for(const locale of ['km','en','zh']){
  const r=await p.reviewGuidance(locale);assert.equal(r.source,'model-selection');assert.equal(r.humanReviewRequired,true);assert.ok(reviewGuidanceTemplates[locale].includes(r.text));
 }
 assert.equal(await localGuidanceProvider({task:'select-template',locale:'en',choices:['Hello','Private']},{signal:new AbortController().signal}),null);
});
const userSecret='u'.repeat(32),founderSecret='f'.repeat(32);
const body=(text,id=1,secretHeader=userSecret)=>({method:'POST',secretHeader,body:JSON.stringify({update_id:id,message:{chat:{id:123,type:'private'},from:{id:123,is_bot:false,language_code:'en'},text}})});
test('public webhook routes explicit commands only, after authentication/replay admission; no raw data',async()=>{
 const admitted=new Set(),seen=[];
 const bot=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:async({updateId})=>{if(admitted.has(updateId))return false;admitted.add(updateId);return true;},getLanguagePreference:async()=> 'zh-Hans',presentGuidance:async request=>{seen.push(request);return {source:'model-selection',text:catalog[request.intent].zh[1]};}});
 assert.equal((await bot(body('/cvhelp',1,'wrong'))).status,403);
 assert.equal((await bot(body('/cvhelp',1))).body.text,catalog.cv.zh[1]);assert.equal((await bot(body('/cvhelp',1))).body,null);
 await bot(body('/ai PRIVATE_CV',2));await bot(body('deploy the system',3));await bot(body('/jobs',4));
 assert.deepEqual(seen,[{intent:'cv',locale:'zh'}]);
});
test('invalid presentation output and absent callback use catalog, with no result getter executed',async()=>{
 let getter=0;
 for(const presentGuidance of [undefined,async()=>({source:'model-selection',text:'PRIVATE'}),async()=>({source:'model-selection',get text(){getter++;return 'PRIVATE';}}),async()=>{throw Error('PRIVATE');}]){
  const bot=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:permit,presentGuidance});
  assert.equal((await bot(body('/jobhelp'))).body.text,catalog.jobs.en[0]);
 }
 assert.equal(getter,0);
});
test('dual public route has local model only behind both review gates and admission; Founder provider independent',async()=>{
 let admissions=0,founderCalls=0;
 const config={reviewEnabled:true,gates:{userWebhook:true,ai:true},user:{webhookSecret:userSecret,admitUpdate:permit},founder:{id:42,webhookSecret:founderSecret},ai:{user:{enabled:true,admitRequest:async()=>{admissions++;return true;}},founder:{enabled:true,admitRequest:permit,provider:async()=>{founderCalls++;return {index:1};}}}};
 const service=createTelegramDualBotReview(config);
 const result=await service.userWebhook(body('/jobhelp'));assert.ok(catalog.jobs.en.includes(result.body.text));assert.equal(service.userPresentation.getUsageSnapshot().selected,1);assert.equal(admissions,1);assert.equal(founderCalls,0);
 const off=createTelegramDualBotReview({...config,gates:{userWebhook:true,ai:false}});assert.equal((await off.userWebhook(body('/jobhelp'))).body.text,catalog.jobs.en[0]);assert.equal(admissions,1);
 const invalid=createTelegramDualBotReview({...config,ai:{...config.ai,user:{...config.ai.user,timeoutMs:-1}}});assert.equal((await invalid.userWebhook(body('/jobhelp'))).body.text,catalog.jobs.en[0]);assert.equal(admissions,1);
 const disabled=createTelegramDualBotReview({...config,reviewEnabled:false});assert.equal((await disabled.userWebhook(body('/jobhelp'))).status,503);
});

for(const [locale,label] of [['en','Assistant'],['km','ជំនួយការ'],['zh','助手']]){
 test('localized Assistant uses existing guidance and retains legacy command: '+locale,async()=>{
  const seen=[];
  const bot=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:permit,getLanguagePreference:async()=>locale,presentGuidance:async request=>{
   seen.push(request);return {source:'model-selection',text:catalog.help[locale][1]};
  }});
  const menu=await bot(body('/menu',101));assert.ok(menu.body.reply_markup.keyboard.flat().some(button=>button.text===label));
  const help=await bot(body('/help',102));assert.ok(help.body.text.includes('/assistant'));
  for(const [index,command] of [label,'/assistant','/ai'].entries()){
   const reply=await bot(body(command,103+index));assert.equal(reply.body.text,catalog.help[locale][1]);
  }
  assert.deepEqual(seen,Array.from({length:3},()=>({intent:'help',locale})));
  const offline=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:permit,getLanguagePreference:async()=>locale});
  assert.equal((await offline(body(label,106))).body.text,catalog.help[locale][0]);
 });
}

const assistantTopicFixtures={
 en:['Job Guidance','CV Guidance','Application Guidance','Employer Guidance','Support','Privacy','Main Menu'],
 km:['ការណែនាំស្វែងរកការងារ','ការណែនាំអំពី CV','ការណែនាំដាក់ពាក្យ','ការណែនាំនិយោជក','ជំនួយពីសេវាកម្ម','ឯកជនភាព','ម៉ឺនុយមេ'],
 zh:['职位指引','简历指引','申请指引','雇主指引','客服支持','隐私','主菜单']
};
for(const [locale,labels] of Object.entries(assistantTopicFixtures)){
 test('Assistant topic navigation reuses localized public guidance: '+locale,async()=>{
  const seen=[];
  const intents=['jobs','cv','applications','employer','support','privacy'];
  const bot=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:permit,getLanguagePreference:async()=>locale,presentGuidance:async request=>{
   seen.push(request);return {source:'model-selection',text:catalog[request.intent][locale][1]};
  }});
  const start=await bot(body('/assistant',201));
  const buttons=result=>result.body.reply_markup.keyboard.flat().map(button=>button.text);
  assert.deepEqual(buttons(start),labels);
  for(const [index,intent] of intents.entries()){
   const result=await bot(body(labels[index],202+index));
   assert.equal(result.body.text,catalog[intent][locale][1]);
   assert.deepEqual(buttons(result),labels);
  }
  const menu=await bot(body(labels[6],208));
  assert.notDeepEqual(buttons(menu),labels);
  assert.deepEqual(seen,['help',...intents].map(intent=>({intent,locale})));
  const offline=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:permit,getLanguagePreference:async()=>locale});
  const fallback=await offline(body(labels[2],209));
  assert.equal(fallback.body.text,catalog.applications[locale][0]);
  assert.deepEqual(buttons(fallback),labels);
 });
}
