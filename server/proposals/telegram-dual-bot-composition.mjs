// Review-only composition. No HTTP mounting, live credentials, scheduler or production release.
import {createTelegramBotProposal} from './telegram-bot.mjs';
import {createTelegramFounderBotProposal} from './telegram-founder-bot.mjs';
import {createTelegramPublicVacancyReader} from './telegram-public-vacancies.mjs';
import {createFounderGithubSummary} from './telegram-founder-github-summary.mjs';
import {createTelegramAIOrchestrator} from './telegram-ai-orchestrator.mjs';
import {createPublicTelegramGuidance} from './telegram-public-ai-guidance.mjs';
import {createTelegramAccountTransactionStore} from './telegram-account-transaction-store.mjs';
import {createTelegramAccountAuthContext} from './telegram-account-auth-context.mjs';
import {createTelegramNotificationDispatch} from './telegram-notification-dispatch.mjs';
import {founderQuotationFilters} from './telegram-founder-quotation-summary.mjs';
const secret=/^[A-Za-z0-9_-]{32,256}$/;
const closed=async()=>({status:503,body:null});
const unavailable=async()=>({status:'unavailable'});
export function createTelegramDualBotReview({reviewEnabled=false,gates={},user={},founder={},ai={},account={}}={}){
 const off=Object.freeze({userWebhook:closed,founderWebhook:closed,accountLink:unavailable,userNotification:unavailable,founderNotification:unavailable});
 if(reviewEnabled!==true||!secret.test(typeof user.webhookSecret==='string'?user.webhookSecret:'')||!secret.test(typeof founder.webhookSecret==='string'?founder.webhookSecret:'')||user.webhookSecret===founder.webhookSecret||!Number.isSafeInteger(founder.id)||founder.id<=0)return off;
 const userOn=gates.userWebhook===true,founderOn=gates.founderWebhook===true;
 const readPublicJobs=createTelegramPublicVacancyReader({enabled:userOn&&gates.publicVacancies===true,publishableKey:user.publishableKey,fetchImpl:user.fetchImpl,now:user.now});
 const readGithubSummary=createFounderGithubSummary({enabled:founderOn&&gates.githubSummary===true,token:founder.githubToken,fetchImpl:founder.fetchImpl});
 // Business evidence comes only from a trusted server adapter configured for the
 // founder. Never forward chat text, accept an actor override or reuse a user bot credential.
 const readSummary=async({intent}={})=>{
  if(['trends_day','trends_week','trends_month','trends_year'].includes(intent)){
   if(!founderOn||!Object.hasOwn(gates,'quotationTrendsSummary')||gates.quotationTrendsSummary!==true||typeof founder.readQuotationTrendsSnapshot!=='function')return {snapshot:{complete:false}};
   const clock=typeof founder.now==='function'?founder.now:Date.now;
   const filters=founderQuotationFilters(intent.slice(7),clock());
   const snapshot=await founder.readQuotationTrendsSnapshot(filters);
   return {filters,snapshot};
  }
  if(intent==='report'){
   if(!founderOn||!Object.hasOwn(gates,'executiveReport')||gates.executiveReport!==true)return {enabled:false};
   const clock=typeof founder.now==='function'?founder.now:Date.now;
   const time=clock();if(!Number.isFinite(time))return {enabled:false};
   const reportDate=new Date(time).toISOString().slice(0,10);
   const safe=async fn=>{try{return await fn();}catch{return null;}};
   const securityEvaluation=Object.hasOwn(gates,'securityIncidentSummary')&&gates.securityIncidentSummary===true;
   const [business,financial,development,security]=await Promise.all([
    safe(()=>readSummary({intent:'business'})),
    safe(()=>readSummary({intent:'financial'})),
    safe(()=>readGithubSummary({intent:'development'})),
    securityEvaluation?safe(()=>readSummary({intent:'incidents'})):null
   ]);
   return {enabled:true,reportDate,business,financial,development,securityEvaluation,security};
  }
  if(intent==='incidents'){
   if(!founderOn||!Object.hasOwn(gates,'securityIncidentSummary')||gates.securityIncidentSummary!==true||typeof founder.readIncidentSnapshot!=='function')return {complete:false};
   // Trusted founder-bound adapter only; never forward chat text or actor overrides.
   return founder.readIncidentSnapshot();
  }
  if(intent==='financial'){
   if(!founderOn||!Object.hasOwn(gates,'financialSummary')||gates.financialSummary!==true||typeof founder.readFinancialSnapshot!=='function')return {complete:false};
   return founder.readFinancialSnapshot();
  }
  if(intent!=='business')return readGithubSummary({intent});
  if(!founderOn||!Object.hasOwn(gates,'businessSummary')||gates.businessSummary!==true||typeof founder.readBusinessSnapshot!=='function')return {complete:false};
  return founder.readBusinessSnapshot();
 };
 const admit=(role,fn)=>typeof fn==='function'?({updateId,chatId})=>fn({namespace:role,updateId,chatId}):undefined;
 const makePresentation=(role,config)=>{const present=createTelegramAIOrchestrator({enabled:gates.ai===true&&config.enabled===true,provider:config.provider,admitRequest:config.admitRequest});return ({intent,locale})=>present({role,intent,locale});};
 const publicAI=ai.user||{};
 const publicDeadline=publicAI.timeoutMs??1000;
 const validDeadline=Number.isSafeInteger(publicDeadline)&&publicDeadline>=1&&publicDeadline<=5000;
 const userPresentation=createPublicTelegramGuidance({enabled:userOn&&gates.ai===true&&publicAI.enabled===true&&validDeadline,provider:publicAI.provider,admitRequest:publicAI.admitRequest,timeoutMs:validDeadline?publicDeadline:1000});
 // The public-side association may only use the existing proof-bound
 // transaction store. A legacy caller-provided confirmation boolean is not
 // an account capability. No Founder credential or connection is reused.
 const accountEnabled=Object.hasOwn(gates,'accountLink')&&gates.accountLink===true&&
  [account.connect,account.verifyCredential,account.readRoles,account.readSessionEvidence].every(f=>typeof f==='function')&&
  typeof account.expectedLogin==='string'&&account.expectedLogin.length>0&&
  typeof account.userBotToken==='string'&&account.userBotToken.length>=20;
 const accountTransaction=createTelegramAccountTransactionStore({
  enabled:accountEnabled,connect:account.connect,expectedLogin:account.expectedLogin,userBotToken:account.userBotToken,now:account.now,
  verifySession:createTelegramAccountAuthContext({enabled:accountEnabled,verifyCredential:account.verifyCredential,readRoles:account.readRoles,readSessionEvidence:account.readSessionEvidence,now:account.now})
 });
 // Presentation is an internal review capability, not a webhook or arbitrary AI endpoint.
 return Object.freeze({
  userWebhook:createTelegramBotProposal({enabled:userOn,webhookSecret:user.webhookSecret,readPublicJobs,presentGuidance:userPresentation,admitUpdate:admit('user',user.admitUpdate),getLanguagePreference:user.getLanguagePreference,saveLanguagePreference:user.saveLanguagePreference,now:user.now}),
  founderWebhook:createTelegramFounderBotProposal({enabled:founderOn,webhookSecret:founder.webhookSecret,userBotWebhookSecret:user.webhookSecret,founderId:founder.id,admitUpdate:admit('founder',founder.admitUpdate),readSummary,now:founder.now}),
  accountLink:accountEnabled?accountTransaction:unavailable,
  userNotification:createTelegramNotificationDispatch({enabled:gates.userNotification===true,role:'user',store:user.notificationStore,deliver:user.deliver}),
  founderNotification:createTelegramNotificationDispatch({enabled:gates.founderNotification===true,role:'founder',founderId:founder.id,store:founder.notificationStore,deliver:founder.deliver}),
  userPresentation,
  founderPresentation:makePresentation('founder',ai.founder||{})
 });
}
