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

import {prepareFounderExecutiveAlerts} from '../server/proposals/telegram-founder-executive-alerts.mjs';
{
 const input={enabled:true,reportDate:'2026-12-05',business:{complete:true,report:businessReport},financial:{complete:true,report:finance},development:{status:'pending',revision:'a'.repeat(40),passed:1,failed:1,pending:1}};
 const prepared=prepareFounderExecutiveAlerts(input);
 assert.equal(prepared.status,'prepared');
 assert.deepEqual(prepared.alerts.map(a=>[a.code,a.priority,a.count]),[
  ['development_failure','P0',1],['development_pending','P1',1],
  ['financial_records_review','P1',1],['financial_statements_review','P1',2],['recurring_review_backlog','P2',1]
 ]);
 assert.equal(prepared.securityIncidentEvidence,'not_evaluated');
 for(const k of ['deliveryEnabled','automatedActionsEnabled','productionReleaseAuthorized'])assert.equal(prepared[k],false);
 assert.ok(Object.isFrozen(prepared.alerts)&&prepared.alerts.every(Object.isFrozen));
 assert.doesNotMatch(JSON.stringify(prepared),/PRIVATE/);
 assert.deepEqual(prepareFounderExecutiveAlerts({...input,enabled:false}),{status:'unavailable',deliveryEnabled:false});
 for(const reportDate of ['2026-02-30','2026-12-05T00:00:00Z','invalid'])assert.throws(()=>prepareFounderExecutiveAlerts({...input,reportDate}));
 for(const [field,invalid,code] of [
  ['business',{complete:false,report:businessReport},'business_evidence_unavailable'],
  ['financial',{complete:true,report:{...finance,paymentActionsEnabled:true}},'financial_evidence_unavailable'],
  ['development',{...input.development,status:'verified'},'development_evidence_unavailable']
 ]){
  const partial=prepareFounderExecutiveAlerts({...input,[field]:invalid});
  assert.equal(partial.status,'partial');assert.equal(partial.sources[field],'unavailable');assert.equal(partial[field],null);
  assert.ok(partial.alerts.some(a=>a.code===code&&a.count===null));
  for(const other of ['business','financial','development'].filter(k=>k!==field))assert.equal(partial.sources[other],'available');
 }
 const clean=prepareFounderExecutiveAlerts({...input,business:{complete:true,report:summarizeBusinessPerformance({quotes:[],reviewHeads:[],complete:true})},financial:{complete:true,report:emptyFinance},development:{status:'verified',revision:'b'.repeat(40),passed:3,failed:0,pending:0}});
 assert.equal(clean.status,'prepared');assert.deepEqual(clean.alerts,[]);assert.equal(clean.securityIncidentEvidence,'not_evaluated');assert.equal(clean.productionReleaseAuthorized,false);
}
console.log('PASS offline founder executive alerts: evidence isolation, explicit UTC date, severity ordering, privacy and no delivery');

import {formatFounderExecutiveReport} from '../server/proposals/telegram-founder-executive-alerts.mjs';
businessMode='normal';financialMode='normal';
const reportConfig={...financialConfig,founder:{...financialConfig.founder,now:()=>Date.parse('2026-12-05T08:00:00Z')},gates:{...financialConfig.gates,businessSummary:true,financialSummary:true}};
const readsBefore=[businessReads,financialReads,github];
assert.equal((await create(reportConfig).founderWebhook(request(founderSecret,200,42,'/report'))).body.text,'Summary unavailable.');
assert.deepEqual([businessReads,financialReads,github],readsBefore);
const reportService=create({...reportConfig,gates:{...reportConfig.gates,executiveReport:true}});
assert.equal((await reportService.founderWebhook(request(founderSecret,201,7,'/report'))).body,null);
assert.equal((await reportService.founderWebhook(request(userSecret,202,42,'/report'))).status,403);
await reportService.userWebhook(request(userSecret,203,7,'/report'));
assert.deepEqual([businessReads,financialReads,github],readsBefore);
const executive=await reportService.founderWebhook(request(founderSecret,204,42,'/report'));
assert.equal(executive.status,200);assert.equal(executive.body.chat_id,42);
assert.match(executive.body.text,/Executive report.*2026-12-05 UTC/);
assert.match(executive.body.text,/All three reporting sources available/);
assert.match(executive.body.text,/Financial records requiring review: 1/);
assert.match(executive.body.text,/Security incidents not evaluated/);
assert.doesNotMatch(executive.body.text,/PRIVATE/);
assert.equal((await reportService.founderWebhook(request(founderSecret,204,42,'/report'))).body,null);
assert.deepEqual([businessReads,financialReads,github],[readsBefore[0]+1,readsBefore[1]+1,readsBefore[2]+3]);
businessMode='error';
const reportRequest=request(founderSecret,205,42,'创始人报告');
const payload=JSON.parse(reportRequest.body);payload.message.from.language_code='zh-CN';reportRequest.body=JSON.stringify(payload);
const partialReport=await reportService.founderWebhook(reportRequest);
assert.match(partialReport.body.text,/部分证据/);assert.match(partialReport.body.text,/业务证据不可用/);assert.match(partialReport.body.text,/尚未评估安全事件/);
const localized=formatFounderExecutiveReport({enabled:true,reportDate:'2026-12-05',alerts:[{code:'PRIVATE'}]},{locale:'km'});
assert.match(localized,/របាយការណ៍ស្ថាបនិក/);assert.doesNotMatch(localized,/PRIVATE/);
assert.equal((await reportService.founderNotification({})).status,'unavailable');
console.log('PASS founder executive report composition, independent gate, locale, partial evidence and replay protection');

const {founderQuotationFilters,formatFounderQuotationSummary}=await import('../server/proposals/telegram-founder-quotation-summary.mjs');
const {summarizeQuotationTrends}=await import('../server/proposals/business-quotation-trends.mjs');
const trendClock=()=>Date.parse('2026-12-05T08:00:00Z');
const expectedRanges={day:['2026-12-04','2026-12-05'],week:['2026-11-23','2026-11-30'],month:['2026-11-01','2026-12-01'],year:['2025-01-01','2026-01-01']};
for(const [period,range] of Object.entries(expectedRanges)){
 const filters=founderQuotationFilters(period,trendClock());
 assert.deepEqual([filters.current.startDate,filters.current.endDate],range);
 assert.equal(filters.previous.endDate,filters.current.startDate);
 assert.equal(Date.parse(filters.current.endDate)-Date.parse(filters.current.startDate),Date.parse(filters.previous.endDate)-Date.parse(filters.previous.startDate));
}
assert.equal(founderQuotationFilters('day',Date.parse('2026-12-04T17:00:00Z')).current.endDate,'2026-12-05');
assert.throws(()=>founderQuotationFilters('hour',trendClock()));
let trendReads=0,trendMode='normal';
const trendConfig={...config,founder:{...config.founder,now:trendClock,readQuotationTrendsSnapshot:async filters=>{
 trendReads++;assert.ok(Object.isFrozen(filters)&&Object.isFrozen(filters.current));
 const current=summarizeQuotationTrends({...filters.current,quotes:[],complete:true}),previous=summarizeQuotationTrends({...filters.previous,quotes:[],complete:true});
 if(trendMode==='throw')throw Error('PRIVATE');
 return {complete:trendMode!=='incomplete',current:{...current,privateNote:'PRIVATE',revenueVerified:trendMode==='unsafe'},previous:trendMode==='partial'?null:trendMode==='wrongRange'?current:previous};
}}};
const trendBefore=[github,models];
assert.equal((await create(trendConfig).founderWebhook(request(founderSecret,310,42,'/trends_day'))).body.text,'Summary unavailable.');
assert.equal((await create({...trendConfig,gates:Object.assign(Object.create({quotationTrendsSummary:true}),trendConfig.gates)}).founderWebhook(request(founderSecret,311,42,'/trends_day'))).body.text,'Summary unavailable.');
const trendService=create({...trendConfig,gates:{...trendConfig.gates,quotationTrendsSummary:true}});
assert.equal((await trendService.founderWebhook(request(founderSecret,312,7,'/trends_day'))).body,null);
assert.equal((await trendService.founderWebhook(request(userSecret,313,42,'/trends_day'))).status,403);
await trendService.userWebhook(request(userSecret,314,7,'/trends_day'));assert.equal(trendReads,0);
for(const [i,[period,range]] of Object.entries(expectedRanges).entries()){
 const res=await trendService.founderWebhook(request(founderSecret,320+i,42,'/trends_'+period));
 assert.equal(res.body.chat_id,42);assert.ok(res.body.text.includes(range.join(' – ')));assert.match(res.body.text,/zero baseline/);assert.match(res.body.text,/not sales or revenue/);assert.doesNotMatch(res.body.text,/PRIVATE/);
}
assert.equal((await trendService.founderWebhook(request(founderSecret,320,42,'/trends_day'))).body,null);assert.equal(trendReads,4);
for(const [i,bad] of ['throw','incomplete','unsafe','wrongRange'].entries()){trendMode=bad;assert.equal((await trendService.founderWebhook(request(founderSecret,330+i,42,'/trends_day'))).body.text,'Summary unavailable.');}
trendMode='partial';assert.match((await trendService.founderWebhook(request(founderSecret,340,42,'/trends_day'))).body.text,/Comparison unavailable/);
trendMode='normal';const chinese=request(founderSecret,341,42,'/trends_month');const chineseBody=JSON.parse(chinese.body);chineseBody.message.from.language_code='zh-CN';chinese.body=JSON.stringify(chineseBody);
assert.match((await trendService.founderWebhook(chinese)).body.text,/历史报价分析/);
assert.deepEqual([github,models],trendBefore);assert.equal((await trendService.founderNotification({})).status,'unavailable');
console.log('PASS founder historical quotation command integration: completed calendar periods, independent gate, replay, privacy and no automated delivery');

const {createFounderQuotationSnapshotReader}=await import('../server/proposals/telegram-founder-quotation-adapter.mjs');
const founderActor=businessId(700),founderSession=businessId(701),founderCredential='synthetic.founder.credential';
const dailyFilters=founderQuotationFilters('day',trendClock());
let adapterMode='normal',adapterConnections=0,adapterCredentials=0,adapterQueries=[],adapterReleases=[];
const currentRow={cohort:'current',id:businessId(710),company_id:businessId(711),plan_id:'featured-weekly',status:'quote_review',created_at:'2026-12-04T00:00:00.000000Z',privateNote:'PRIVATE'};
const priorRow={...currentRow,cohort:'previous',id:businessId(712),created_at:'2026-12-03T00:00:00.000000Z'};
const adapterConfig={founderId:founderActor,now:trendClock,getCredential:async()=>{adapterCredentials++;return founderCredential;},verifyCredential:async supplied=>{
 assert.equal(supplied,founderCredential);
 return {sub:adapterMode==='wrongFounder'?businessId(799):founderActor,session_id:founderSession,role:'authenticated',is_anonymous:false,exp:trendClock()/1000+60};
},connect:async()=>{
 const connection=++adapterConnections;let checks=0;
 return {query:async(sql,p=[])=>{
  adapterQueries.push(sql);
  if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
  if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
  if(sql.startsWith('select set_config'))return {rows:[{}]};
  if(sql.startsWith('select id from auth.users'))return {rows:[{id:founderActor}]};
  if(sql.startsWith('select id from auth.sessions'))return {rows:adapterMode==='noSession'||(adapterMode==='sessionLostAfterAdmission'&&connection===2)?[]:[{id:founderSession}]};
  if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founderActor,active:true,administrator:adapterMode!=='denied'&&!(adapterMode==='revoked'&&connection===2&&checks===2)}]};}
  if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:adapterMode!=='limited'}]};
  if(sql.startsWith('select id,company_id,plan_id,status,')){
   const start=Date.parse(p[0]),end=Date.parse(p[1]);
   return {rows:[currentRow,priorRow].filter(r=>Date.parse(r.created_at)>=start&&Date.parse(r.created_at)<end)};
  }
  if(sql.startsWith("select * from (select 'current'")){
   assert.deepEqual(p,['2026-12-03T17:00:00.000Z','2026-12-04T17:00:00.000Z','2026-12-02T17:00:00.000Z','2026-12-03T17:00:00.000Z']);
   assert.equal(sql.split('limit 10001').length,3);
   return {rows:adapterMode==='duplicate'?[currentRow,{...priorRow,id:currentRow.id}]:adapterMode==='outside'?[{...currentRow,created_at:priorRow.created_at}]:adapterMode==='overflow'?Array.from({length:10001},(_,i)=>({...currentRow,id:businessId(10000+i)})):adapterMode==='unknownCohort'?[{...currentRow,cohort:'other'}]:[currentRow,priorRow]};
  }
  throw Error('Unexpected SQL');
 },release:async destroy=>adapterReleases.push(destroy)};
}};
assert.deepEqual(await createFounderQuotationSnapshotReader(adapterConfig)(dailyFilters),{complete:false});assert.equal(adapterCredentials,0);
const adapterReader=createFounderQuotationSnapshotReader({...adapterConfig,enabled:true});
assert.deepEqual(await adapterReader({...dailyFilters,current:{...dailyFilters.current,startDate:'2026-12-01'}}),{complete:false});assert.equal(adapterCredentials,0);
const adapterResult=await adapterReader(dailyFilters);
assert.equal(adapterResult.complete,true);assert.equal(adapterResult.current.requestCount,1);assert.equal(adapterResult.previous.requestCount,1);assert.equal(adapterConnections,2);
assert.doesNotMatch(JSON.stringify(adapterResult),/PRIVATE/);assert.ok(!JSON.stringify(adapterResult).includes(currentRow.company_id));assert.equal(adapterQueries.filter(s=>s.startsWith("select * from (select 'current'")).length,1);
for(const [failure,expected] of [['wrongFounder',0],['denied',1],['limited',1],['noSession',1],['sessionLostAfterAdmission',2],['revoked',2],['duplicate',2],['outside',2],['overflow',2],['unknownCohort',2]]){
 adapterMode=failure;adapterConnections=0;adapterQueries=[];adapterReleases=[];
 assert.deepEqual(await adapterReader(dailyFilters),{complete:false});assert.equal(adapterConnections,expected);
 if(expected===2){assert.equal(adapterQueries.at(-1),'rollback');assert.equal(adapterReleases.at(-1),true);}
}
adapterMode='normal';adapterConnections=0;
const adapterService=create({...trendConfig,gates:{...trendConfig.gates,quotationTrendsSummary:true},founder:{...trendConfig.founder,readQuotationTrendsSnapshot:adapterReader}});
assert.equal((await adapterService.founderWebhook(request(founderSecret,350,7,'/trends_day'))).body,null);assert.equal(adapterConnections,0);
const adapterReply=await adapterService.founderWebhook(request(founderSecret,351,42,'/trends_day'));
assert.match(adapterReply.body.text,/Quotation requests: 1/);assert.match(adapterReply.body.text,/1 → 1/);assert.doesNotMatch(adapterReply.body.text,/PRIVATE/);assert.equal(adapterConnections,2);
assert.equal((await adapterService.founderWebhook(request(founderSecret,351,42,'/trends_day'))).body,null);assert.equal(adapterConnections,2);
console.log('PASS trusted founder quotation database adapter: live session, bounded single snapshot, role recheck and bot composition');

const {createBusinessQuotationTrendsHandler}=await import('../server/proposals/business-quotation-trends-http.mjs');
const {createBusinessQuotationTrendsClient}=await import('../client/proposals/business-quotation-trends-client.mjs');
const {compareQuotationTrends}=await import('../client/proposals/business-quotation-trends-comparison.mjs');
const {exportQuotationComparisonCsv}=await import('../client/proposals/business-quotation-trends-export.mjs');
const {deriveQuotationStrategicInsights}=await import('../client/proposals/business-quotation-trends-intelligence.mjs');
const parityOrigin='https://fixture.invalid';
const parityHandler=createBusinessQuotationTrendsHandler({...adapterConfig,origin:parityOrigin,enabled:true});
const parityClient=createBusinessQuotationTrendsClient({enabled:true,origin:parityOrigin,getSession:()=>({owner:founderActor,generation:1,verifiedAdmin:true,accessToken:founderCredential}),ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 const headers=new Headers(options.headers);headers.set('origin',parityOrigin);
 return parityHandler(new Request(url,{...options,headers}));
}});
adapterMode='normal';adapterConnections=0;
const browserCurrent=await parityClient.load(dailyFilters.current),browserPrior=await parityClient.load(dailyFilters.previous);
const sharedSnapshot=await adapterReader(dailyFilters);
assert.equal(sharedSnapshot.complete,true);
const {projectQuotationTrends}=await import('../client/proposals/business-quotation-trends-client.mjs');
assert.deepEqual(browserCurrent,projectQuotationTrends(sharedSnapshot.current,dailyFilters.current));
assert.deepEqual(browserPrior,projectQuotationTrends(sharedSnapshot.previous,dailyFilters.previous));
assert.deepEqual(compareQuotationTrends(browserCurrent,browserPrior),compareQuotationTrends(sharedSnapshot.current,sharedSnapshot.previous));
assert.deepEqual(deriveQuotationStrategicInsights(browserCurrent,dailyFilters.current,browserPrior),deriveQuotationStrategicInsights(sharedSnapshot.current,dailyFilters.current,sharedSnapshot.previous));
assert.deepEqual(exportQuotationComparisonCsv(browserCurrent,browserPrior,dailyFilters.current),exportQuotationComparisonCsv(sharedSnapshot.current,sharedSnapshot.previous,dailyFilters.current));
assert.match(formatFounderQuotationSummary(sharedSnapshot,{filters:dailyFilters}),/Quotation requests: 1/);
assert.equal(adapterConnections,6);
adapterMode='noSession';await assert.rejects(()=>parityClient.load(dailyFilters.current));assert.deepEqual(await adapterReader(dailyFilters),{complete:false});
console.log('PASS founder browser and Telegram quotation parity: shared records, reports, comparison, CSV, insights and revoked-session denial');

{
 let reads=0,mode='normal';
 const clock=()=>Date.parse('2026-12-05T08:00:00Z'),summary={as_of:'2026-12-05T07:59:00Z',total:4,open:2,investigating:1,resolved:1,active_critical:1,active_high:1,created_24h:2,privateNote:'PRIVATE'};
 const incidentConfig={...config,founder:{...config.founder,now:clock,readIncidentSnapshot:async(...args)=>{
  assert.equal(args.length,0);reads++;
  if(mode==='throw')throw Error('PRIVATE');
  return {complete:mode!=='incomplete',summary:mode==='stale'?{...summary,as_of:'2026-12-04T00:00:00Z'}:mode==='invalid'?{...summary,total:0}:summary};
 }}};
 const before=[github,models];
 assert.equal((await create(incidentConfig).founderWebhook(request(founderSecret,410,42,'/incidents'))).body.text,'Summary unavailable.');
 assert.equal((await create({...incidentConfig,gates:Object.assign(Object.create({securityIncidentSummary:true}),incidentConfig.gates)}).founderWebhook(request(founderSecret,411,42,'/incidents'))).body.text,'Summary unavailable.');
 const service=create({...incidentConfig,gates:{...incidentConfig.gates,securityIncidentSummary:true}});
 assert.equal((await service.founderWebhook(request(founderSecret,412,7,'/incidents'))).body,null);
 assert.equal((await service.founderWebhook(request(userSecret,413,42,'/incidents'))).status,403);
 await service.userWebhook(request(userSecret,414,7,'/incidents'));assert.equal(reads,0);
 const result=await service.founderWebhook(request(founderSecret,415,42,'/incidents'));
 assert.equal(result.body.chat_id,42);assert.match(result.body.text,/P0 \| Active critical: 1/);assert.match(result.body.text,/not confirmed breaches/);assert.doesNotMatch(result.body.text,/PRIVATE/);
 assert.equal((await service.founderWebhook(request(founderSecret,415,42,'/incidents'))).body,null);assert.equal(reads,1);
 const localized=request(founderSecret,416,42,'安全事件'),payload=JSON.parse(localized.body);payload.message.from.language_code='zh-CN';localized.body=JSON.stringify(payload);
 assert.match((await service.founderWebhook(localized)).body.text,/已记录安全事件/);
 for(const [i,bad] of ['throw','incomplete','stale','invalid'].entries()){mode=bad;assert.equal((await service.founderWebhook(request(founderSecret,420+i,42,'/incidents'))).body.text,'Summary unavailable.');}
 assert.deepEqual([github,models],before);assert.equal((await service.founderNotification({})).status,'unavailable');
}
console.log('PASS founder recorded incident command integration: independent gate, authorized private chat, replay, locale, freshness and no automatic delivery');

{
 businessMode='normal';financialMode='normal';
 let incidentReads=0,mode='fresh';
 const clock=()=>Date.parse('2026-12-05T08:00:00Z');
 const securityConfig={...reportConfig,founder:{...reportConfig.founder,now:clock,readIncidentSnapshot:async(...args)=>{
  assert.equal(args.length,0);incidentReads++;
  if(mode==='error')throw Error('PRIVATE');
  return {complete:true,summary:{as_of:mode==='stale'?'2026-12-04T00:00:00Z':'2026-12-05T07:59:00Z',total:1,open:1,investigating:0,resolved:0,active_critical:1,active_high:0,created_24h:1,privateNote:'PRIVATE'}};
 }}};
 const closed=create({...securityConfig,gates:{...securityConfig.gates,executiveReport:true}});
 assert.match((await closed.founderWebhook(request(founderSecret,600,42,'/report'))).body.text,/Security incidents not evaluated/);assert.equal(incidentReads,0);
 const service=create({...securityConfig,gates:{...securityConfig.gates,executiveReport:true,securityIncidentSummary:true}});
 assert.equal((await service.founderWebhook(request(founderSecret,601,7,'/report'))).body,null);assert.equal(incidentReads,0);
 const response=await service.founderWebhook(request(founderSecret,602,42,'/report'));
 assert.match(response.body.text,/All four reporting sources available/);assert.match(response.body.text,/P0 \| Active critical incidents: 1/);assert.match(response.body.text,/not confirmed breaches/);assert.doesNotMatch(response.body.text,/PRIVATE/);
 assert.equal((await service.founderWebhook(request(founderSecret,602,42,'/report'))).body,null);assert.equal(incidentReads,1);
 for(const [i,bad] of ['stale','error'].entries()){mode=bad;const reply=await service.founderWebhook(request(founderSecret,603+i,42,'/report'));assert.match(reply.body.text,/Partial evidence/);assert.match(reply.body.text,/Security incident evidence unavailable; status unknown/);}
 assert.equal((await service.founderNotification({})).status,'unavailable');
}
console.log('PASS four-source executive report: security gate, freshness, partial evidence and replay protection');
