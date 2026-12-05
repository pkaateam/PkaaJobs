import assert from 'node:assert/strict';
import {createTelegramFounderBotProposal} from '../server/proposals/telegram-founder-bot.mjs';
const secret='a'.repeat(32), userSecret='b'.repeat(32);
let reads=0, admissions=0;
const seen=new Set();
const config={enabled:true,webhookSecret:secret,userBotWebhookSecret:userSecret,founderId:42,
 admitUpdate:async ({namespace,updateId,chatId})=>{assert.equal(namespace,'founder');assert.equal(chatId,42);admissions++;if(seen.has(updateId))return false;seen.add(updateId);return true;},
 readSummary:async ({intent})=>{assert.equal(intent,'development');reads++;return {status:'verified',revision:'abcdef0',passed:3,failed:0,pending:0,private:'NEVER_EXPOSE'};}};
const request=(id=1,text='overall development',from=42,chat=42,type='private',isBot=false)=>({method:'POST',secretHeader:secret,body:JSON.stringify({update_id:id,message:{text,from:{id:from,is_bot:isBot},chat:{id:chat,type}}})});
const make=overrides=>createTelegramFounderBotProposal({...config,...overrides});
assert.equal((await make({enabled:false})(request())).status,503);
assert.equal((await make({userBotWebhookSecret:secret})(request())).status,503);
assert.equal((await make({founderId:undefined})(request())).status,503);
const handler=make({});
assert.equal((await handler({...request(),method:'GET'})).status,405);
assert.equal((await handler({...request(),secretHeader:userSecret})).status,403);
assert.equal((await handler({...request(),body:'{'})).status,400);
assert.equal((await handler({...request(),body:'x'.repeat(32769)})).status,413);
for(const req of [request(1,'/development',43,43),request(1,'/development',42,43),request(1,'/development',42,42,'group'),request(1,'/development',42,42,'private',true)])assert.deepEqual(await handler(req),{status:200,body:null});
assert.equal(admissions,0);assert.equal(reads,0);
const result=await handler(request());
assert.equal(result.status,200);assert.equal(result.body.chat_id,42);
assert.match(result.body.text,/abcdef0/);assert.match(result.body.text,/passed: 3/);assert.doesNotMatch(result.body.text,/NEVER_EXPOSE/);
assert.deepEqual(await handler(request()),{status:200,body:null});assert.equal(reads,1);
assert.match((await handler(request(2,'deploy production'))).body.text,/Read-only/);assert.equal(reads,1);
assert.equal((await make({admitUpdate:undefined})(request(3))).status,503);
assert.equal((await make({admitUpdate:async()=>{throw Error('private');}})(request(3))).status,503);
assert.equal((await make({readSummary:async()=>{throw Error('private');}})(request(4))).body.text,'Summary unavailable.');
assert.equal((await make({readSummary:async()=>({status:'invalid'})})(request(5))).body.text,'Summary unavailable.');
console.log('Founder Telegram bot synthetic security acceptance passed');

const fullRevision='a'.repeat(40);
for(const [summary,expected] of [
 [{status:'pending',revision:fullRevision,passed:1,failed:1,pending:1},/repair confirmed defects/],
 [{status:'pending',revision:fullRevision,passed:2,failed:0,pending:1},/pending CI checks/],
 [{status:'verified',revision:fullRevision,passed:3,failed:0,pending:0},/Production release is not authorized/],
 [{status:'verified',revision:fullRevision,passed:2,failed:0,pending:1},/evidence unavailable/],
 [{status:'unavailable'},/evidence unavailable/]
]){
 const bot=make({admitUpdate:async()=>true,readSummary:async({intent})=>{assert.equal(intent,'development');return summary;}});
 assert.match((await bot(request(10,'next development'))).body.text,expected);
}

import {formatFounderBusinessSummary} from '../server/proposals/telegram-founder-business-summary.mjs';
import {summarizeBusinessPerformance} from '../server/proposals/business-performance-report.mjs';
const businessId=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const businessQuotes=[{requestId:businessId(1),companyId:businessId(2),planId:'featured-weekly',status:'quote_review'},{requestId:businessId(3),companyId:businessId(2),planId:'sponsorship-monthly',status:'cancelled'}];
const businessReport=summarizeBusinessPerformance({quotes:businessQuotes,reviewHeads:[],complete:true});
const summaryText=formatFounderBusinessSummary({complete:true,report:{...businessReport,privateNote:'NEVER_EXPOSE'}});
assert.match(summaryText,/Quotation requests: 2/);assert.match(summaryText,/Requesting companies: 1/);
assert.match(summaryText,/Unreviewed recurring: 1 \/ 1/);assert.match(summaryText,/Weekly featured/);
assert.match(summaryText,/Not sales, active subscriptions or recognized revenue/);
assert.doesNotMatch(summaryText,/NEVER_EXPOSE/);assert.ok(!summaryText.includes(businessId(2)));
assert.throws(()=>formatFounderBusinessSummary({complete:false,report:businessReport}));
assert.throws(()=>formatFounderBusinessSummary({complete:true,report:{...businessReport,paymentActionsEnabled:true}}));
assert.throws(()=>formatFounderBusinessSummary({complete:true,report:{...businessReport,requestCount:99}}));
assert.match(formatFounderBusinessSummary({complete:true,report:summarizeBusinessPerformance({quotes:[],reviewHeads:[],complete:true})}),/No quotation records/);
console.log('PASS founder business summary formatter, aggregate integrity and nonactivation');

import {recognizeTelegramIntent} from '../server/proposals/telegram-intent.mjs';
{
 let reportReads=0;
 const businessCommandBot=make({admitUpdate:async()=>true,readSummary:async({intent})=>{
  assert.equal(intent,'business');reportReads++;return {complete:true,report:{...businessReport,privateNote:'NEVER_EXPOSE'}};
 }});
 for(const command of ['/business','business performance','business review','លទ្ធផលអាជីវកម្ម','业务表现']){
  const result=await businessCommandBot(request(100,command));assert.equal(result.status,200);assert.equal(result.body.chat_id,42);assert.equal(result.body.text,summaryText);assert.doesNotMatch(result.body.text,/NEVER_EXPOSE/);
  assert.equal(recognizeTelegramIntent({role:'user',text:command}).intent,'unknown');
 }
 assert.equal(reportReads,5);
 assert.deepEqual(await businessCommandBot(request(101,'/business',43,43)),{status:200,body:null});assert.equal(reportReads,5);
 for(const snapshot of [{complete:false,report:businessReport},{complete:true,report:{...businessReport,entitlementActivationEnabled:true}}]){
  const bot=make({admitUpdate:async()=>true,readSummary:async()=>snapshot});assert.equal((await bot(request(102,'/business'))).body.text,'Summary unavailable.');
 }
}
console.log('PASS founder-only business command routing, multilingual intent and closed aggregate evidence');
