// Inactive founder-only proposal. No outbound requests, AI execution or administrative writes.
import {timingSafeEqual} from 'node:crypto';
import {adviseFounderDevelopment} from './telegram-founder-development-advice.mjs';
import {recognizeTelegramIntent} from './telegram-intent.mjs';
import {formatFounderBusinessSummary} from './telegram-founder-business-summary.mjs';
import {formatFounderFinancialSummary} from './telegram-founder-financial-summary.mjs';
import {formatFounderExecutiveReport} from './telegram-founder-executive-alerts.mjs';
import {formatFounderQuotationSummary} from './telegram-founder-quotation-summary.mjs';
import {formatFounderIncidentSummary} from './telegram-founder-incident-summary.mjs';
const secretPattern=/^[A-Za-z0-9_-]{32,256}$/;
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&secretPattern.test(a)&&secretPattern.test(b)&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const clean=v=>typeof v==='string'?Array.from(v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,' ')).slice(0,1000).join(''):'';
export function createTelegramFounderBotProposal({enabled=false,webhookSecret,userBotWebhookSecret,founderId,admitUpdate,readSummary,now=Date.now}={}){
 return async function handle({method,secretHeader,body}={}){
  const response=(status,body=null)=>({status,body});
  if(!enabled)return response(503);
  if(!Number.isSafeInteger(founderId)||founderId<=0||!secretPattern.test(typeof userBotWebhookSecret==='string'?userBotWebhookSecret:'')||equal(webhookSecret,userBotWebhookSecret))return response(503);
  if(method!=='POST')return response(405);
  if(!equal(webhookSecret,secretHeader))return response(403);
  if(typeof body!=='string'||Buffer.byteLength(body)>32768)return response(413);
  let u;try{u=JSON.parse(body);}catch{return response(400);}
  if(!Number.isSafeInteger(u?.update_id)||u.update_id<0)return response(400);
  const m=u.message;
  if(m?.chat?.type!=='private'||m.chat.id!==founderId||m.from?.id!==founderId||m.from?.is_bot!==false||typeof m.text!=='string')return response(200);
  if(typeof admitUpdate!=='function')return response(503);
  try{if(await admitUpdate({namespace:'founder',updateId:u.update_id,chatId:founderId})!==true)return response(200);}catch{return response(503);}
  const reply=text=>response(200,{method:'sendMessage',chat_id:founderId,text,link_preview_options:{is_disabled:true}});
  const intent=m.text.length<=128?recognizeTelegramIntent({role:'founder',text:m.text}).intent:'unknown';
  if(intent==='unknown'||intent==='help')return reply('PkaaJobs Founder | /status /development /security /incidents /release /next /business /financial /report /trends_day /trends_week /trends_month /trends_year. Read-only summaries. Changes require the authorized development workflow.');
  if(typeof readSummary!=='function')return reply('Summary unavailable.');
  try{
   const s=await readSummary({intent:intent==='advice'?'development':intent});
   if(intent==='advice'){const a=adviseFounderDevelopment(s);return reply(clean(a.priority+' | '+a.message));}
   if(intent==='business')return reply(formatFounderBusinessSummary(s));
   if(['trends_day','trends_week','trends_month','trends_year'].includes(intent)){
    const locale=typeof m.from.language_code==='string'?m.from.language_code.toLowerCase().split('-')[0]:'en';
    return reply(formatFounderQuotationSummary(s?.snapshot,{filters:s?.filters,locale}));
   }
   if(intent==='incidents'){
    const locale=typeof m.from.language_code==='string'?m.from.language_code.toLowerCase().split('-')[0]:'en';
    return reply(formatFounderIncidentSummary(s,{locale,now}));
   }
   if(intent==='financial')return reply(formatFounderFinancialSummary(s));
   if(intent==='report'){
    const locale=typeof m.from.language_code==='string'?m.from.language_code.toLowerCase().split('-')[0]:'en';
    return reply(formatFounderExecutiveReport(s,{locale,now}));
   }
   // Only explicitly shaped aggregate data, not arbitrary model output or logs.
   if(!s||!['verified','pending','unavailable'].includes(s.status))throw Error('Invalid summary');
   const fields=['passed','failed','pending'].filter(k=>Number.isSafeInteger(s[k])&&s[k]>=0).map(k=>k+': '+s[k]);
   const revision=typeof s.revision==='string'&&/^[0-9a-f]{7,40}$/.test(s.revision)?s.revision:'unverified';
   return reply(clean('PkaaJobs '+intent+' | '+s.status+'\nRevision: '+revision+'\n'+fields.join(' · ')));
  }catch{return reply('Summary unavailable.');}
 };
}
