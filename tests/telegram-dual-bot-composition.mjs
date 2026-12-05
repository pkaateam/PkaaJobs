import assert from 'node:assert/strict';
import {createTelegramDualBotReview as create} from '../server/proposals/telegram-dual-bot-composition.mjs';
const userSecret='u'.repeat(32),founderSecret='f'.repeat(32),branch='develop/build-006-authentication',revision='a'.repeat(40);
const now=()=>1796256000000;
let reads=0,github=0,models=0;
const seen=new Set();
const admitUpdate=async ({namespace,updateId})=>{const key=namespace+':'+updateId;if(seen.has(key))return false;seen.add(key);return true;};
const request=(secret,id,chat,text)=>({method:'POST',secretHeader:secret,body:JSON.stringify({update_id:id,message:{chat:{id:chat,type:'private'},from:{id:chat,is_bot:false,language_code:'en'},text}})});
const row={id:'00000000-0000-4000-8000-000000000001',title:'Site Engineer',location:'Phnom Penh',employment_type:'Full-time',status:'approved',expires_at:null,companies:{name:'Fixture',verification_status:'verified'}};
const config={reviewEnabled:true,gates:{userWebhook:true,founderWebhook:true,publicVacancies:true,githubSummary:true},user:{webhookSecret:userSecret,publishableKey:'sb_publishable_fixture',now,admitUpdate,fetchImpl:async()=>{reads++;return new Response(JSON.stringify([row]));}},founder:{id:42,webhookSecret:founderSecret,githubToken:'synthetic_github_token_fixture',admitUpdate,fetchImpl:async url=>{github++;const names=['Authentication verification','Exact layout acceptance','Isolated Supabase runtime smoke'];return new Response(JSON.stringify(url.includes('/branches/')?{name:branch,commit:{sha:revision}}:{total_count:3,workflow_runs:names.map((name,i)=>({name,head_sha:revision,head_branch:branch,event:'push',run_number:i+1,run_attempt:1,status:'completed',conclusion:'success'}))}));}},ai:{user:{enabled:true,provider:async()=>{models++;return {index:1};},admitRequest:async()=>true}}};
for(const variant of [{...config,reviewEnabled:false},{...config,founder:{...config.founder,webhookSecret:userSecret}}]){
 const service=create(variant);
 assert.equal((await service.userWebhook(request(userSecret,1,7,'/jobs'))).status,503);
 assert.equal((await service.founderWebhook(request(founderSecret,1,42,'/development'))).status,503);
 assert.equal((await service.accountLink({})).status,'unavailable');
}
assert.equal(reads+github+models,0);
const service=create(config);
assert.equal((await service.userWebhook(request(founderSecret,1,7,'/jobs'))).status,403);
assert.equal((await service.founderWebhook(request(userSecret,1,42,'/development'))).status,403);
assert.equal((await service.founderWebhook(request(founderSecret,1,7,'/development'))).body,null);
assert.equal(reads+github,0);
assert.match((await service.userWebhook(request(userSecret,1,7,'/search Engineer'))).body.text,/Site Engineer/);
assert.match((await service.founderWebhook(request(founderSecret,1,42,'next development'))).body.text,/Production release is not authorized/);
assert.equal(reads,1);assert.equal(github,3);
assert.equal((await service.userWebhook(request(userSecret,1,7,'/jobs'))).body,null);
assert.equal((await service.founderWebhook(request(founderSecret,1,42,'/development'))).body,null);
assert.equal((await service.userNotification({})).status,'unavailable');
assert.equal((await service.founderNotification({})).status,'unavailable');
assert.equal((await service.accountLink({})).status,'unavailable');
assert.equal((await service.userPresentation({intent:'help',locale:'en'})).source,'offline');
assert.equal(models,0);
assert.equal((await create({...config,gates:{...config.gates,ai:true}}).userPresentation({intent:'help',locale:'en'})).source,'model-selection');
assert.equal(models,1);
assert.equal((await service.userPresentation({intent:'deploy',role:'founder'})).source,'unavailable');
console.log('PASS dual Telegram bot synthetic composition and independent release gates');

import {summarizeBusinessPerformance} from '../server/proposals/business-performance-report.mjs';
const businessId=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const businessReport=summarizeBusinessPerformance({complete:true,quotes:[{requestId:businessId(1),companyId:businessId(2),planId:'featured-weekly',status:'quote_review'}],reviewHeads:[]});
let businessReads=0,businessMode='normal';
const businessConfig={...config,founder:{...config.founder,readBusinessSnapshot:async(...args)=>{assert.equal(args.length,0);businessReads++;if(businessMode==='error')throw Error('PRIVATE');return {complete:businessMode!=='incomplete',report:{...businessReport,privateNote:'PRIVATE',paymentActionsEnabled:businessMode==='unsafe'}};}}};
const beforeGithub=github,beforeModels=models;
assert.equal((await create(businessConfig).founderWebhook(request(founderSecret,100,42,'/business'))).body.text,'Summary unavailable.');
assert.equal((await create({...businessConfig,gates:Object.assign(Object.create({businessSummary:true}),businessConfig.gates)}).founderWebhook(request(founderSecret,101,42,'/business'))).body.text,'Summary unavailable.');
assert.equal(businessReads,0);
const businessService=create({...businessConfig,gates:{...businessConfig.gates,businessSummary:true}});
assert.equal((await businessService.founderWebhook(request(founderSecret,102,7,'/business'))).body,null);
assert.equal((await businessService.founderWebhook(request(userSecret,103,42,'/business'))).status,403);
await businessService.userWebhook(request(userSecret,104,7,'/business'));
assert.equal(businessReads,0);
const businessResponse=await businessService.founderWebhook(request(founderSecret,105,42,'/business'));
assert.equal(businessResponse.status,200);assert.equal(businessResponse.body.chat_id,42);
assert.match(businessResponse.body.text,/Quotation requests: 1/);assert.doesNotMatch(businessResponse.body.text,/PRIVATE/);assert.ok(!businessResponse.body.text.includes(businessId(2)));
assert.equal((await businessService.founderWebhook(request(founderSecret,105,42,'/business'))).body,null);
assert.equal(businessReads,1);
for(const [i,mode] of ['incomplete','unsafe','error'].entries()){businessMode=mode;assert.equal((await businessService.founderWebhook(request(founderSecret,110+i,42,'/business'))).body.text,'Summary unavailable.');}
assert.equal(businessReads,4);assert.equal(github,beforeGithub);assert.equal(models,beforeModels);
assert.equal((await businessService.founderNotification({})).status,'unavailable');
console.log('PASS founder business adapter composition, independent gate, replay isolation and aggregate-only reports');

import {formatFounderFinancialSummary} from '../server/proposals/telegram-founder-financial-summary.mjs';
import {summarizeSponsorshipRecords} from '../server/proposals/sponsorship-reporting.mjs';
const finance={paymentActionsEnabled:false,financial:summarizeSponsorshipRecords([{id:businessId(10),currency:'USD',amount:'12.50',status:'paid'},{id:businessId(11),currency:'KHR',amount:'4000.00',status:'pending'}],{complete:true}),reviewWorkload:{matchedRecords:1,recordsWithDiscrepancies:1,unmatchedStatementRows:2,hasDiscrepancies:true},privateNote:'PRIVATE'};
const financialText=formatFounderFinancialSummary({complete:true,report:finance});
assert.match(financialText,/Recorded payments: 2/);assert.match(financialText,/USD.*paid: 1 \/ 12.50/);assert.match(financialText,/KHR.*pending: 1 \/ 4000.00/);assert.match(financialText,/Manual discrepancy review required/);assert.doesNotMatch(financialText,/PRIVATE/);
for(const bad of [{...finance,paymentActionsEnabled:true},{...finance,reviewWorkload:{...finance.reviewWorkload,matchedRecords:2}},{...finance,reviewWorkload:{...finance.reviewWorkload,hasDiscrepancies:false}},{...finance,financial:{...finance.financial,currencies:[finance.financial.currencies[0],finance.financial.currencies[0]]}}])assert.throws(()=>formatFounderFinancialSummary({complete:true,report:bad}));
assert.throws(()=>formatFounderFinancialSummary({complete:false,report:finance}));
 // Reject false totals and malformed financial aggregates without exposing raw records.
 for(const patch of [
  c=>{c.currency='EUR';},
  c=>{c.statuses.paid.count=-1;},
  c=>{c.statuses.paid.recordedAmount='1e3';},
  c=>{c.statuses.paid.recordedAmount='12.5';},
  c=>{c.statuses.failed.recordedAmount='0.01';},
  c=>{delete c.statuses.refunded;},
  c=>{c.statuses.extra={count:0,recordedAmount:'0.00'};}
 ]){
  const invalid=structuredClone(finance);
  patch(invalid.financial.currencies.find(c=>c.currency==='USD'));
  assert.throws(()=>formatFounderFinancialSummary({complete:true,report:invalid}));
 }
 const emptyFinance={paymentActionsEnabled:false,financial:summarizeSponsorshipRecords([],{complete:true}),reviewWorkload:{matchedRecords:0,recordsWithDiscrepancies:0,unmatchedStatementRows:0,hasDiscrepancies:false}};
 const emptyText=formatFounderFinancialSummary({complete:true,report:emptyFinance});
 assert.match(emptyText,/Recorded payments: 0/);
 assert.match(emptyText,/No discrepancies in supplied review snapshot/);
 assert.match(emptyText,/not verified settlement/);

let financialReads=0,financialMode='normal';
const financialConfig={...businessConfig,founder:{...businessConfig.founder,readFinancialSnapshot:async(...args)=>{assert.equal(args.length,0);financialReads++;return {complete:financialMode!=='incomplete',report:financialMode==='unsafe'?{...finance,paymentActionsEnabled:true}:finance};}}};
assert.equal((await create(financialConfig).founderWebhook(request(founderSecret,120,42,'/financial'))).body.text,'Summary unavailable.');
const financialService=create({...financialConfig,gates:{...financialConfig.gates,financialSummary:true}});
assert.equal((await financialService.founderWebhook(request(founderSecret,121,7,'/financial'))).body,null);
assert.equal((await financialService.founderWebhook(request(userSecret,122,42,'/financial'))).status,403);
await financialService.userWebhook(request(userSecret,123,7,'/financial'));assert.equal(financialReads,0);
for(const [i,command] of ['/financial','financial discrepancies','ពិនិត្យហិរញ្ញវត្ថុ','财务审核'].entries())assert.equal((await financialService.founderWebhook(request(founderSecret,124+i,42,command))).body.text,financialText);
assert.equal((await financialService.founderWebhook(request(founderSecret,124,42,'/financial'))).body,null);assert.equal(financialReads,4);
for(const [i,mode] of ['incomplete','unsafe'].entries()){financialMode=mode;assert.equal((await financialService.founderWebhook(request(founderSecret,130+i,42,'/financial'))).body.text,'Summary unavailable.');}
assert.equal(github,beforeGithub);assert.equal(models,beforeModels);
assert.equal((await financialService.founderNotification({})).status,'unavailable');
console.log('PASS founder financial summary composition, independent gate, consistency and privacy');
