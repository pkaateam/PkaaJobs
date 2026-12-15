// REVIEW ONLY. Closed server composition, no hosted route registration,
// runtime grants, credential provisioning, approval issuance or account mutation.
// Independent authority status and durable admission must be real trusted
// dependencies; neither can be supplied by an HTTP request.
import {createPublicKey} from 'node:crypto';
import {createTelegramApprovalEvidenceStore} from './telegram-approval-evidence-store.mjs';
import {createTelegramApprovalEvidenceResolver} from './telegram-approval-evidence-resolver.mjs';
import {createTelegramApprovalConsumptionStore} from './telegram-approval-consumption-store.mjs';
import {createTelegramConfirmationChallengeStore} from './telegram-confirmation-challenge-store.mjs';
import {createTelegramConfirmationChallenge} from './telegram-confirmation-challenge.mjs';
import {createTelegramTrustedApprovalSubmission} from './telegram-trusted-approval-submission.mjs';
import {createTelegramPreparationHandler} from './telegram-confirmation-preparation-http.mjs';
import {createTelegramTrustedApprovalHandler} from './telegram-trusted-approval-http.mjs';
const unavailable=()=>new Response(JSON.stringify({status:'unavailable'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const disabled=()=>Object.freeze({prepare:async()=>unavailable(),confirm:async()=>unavailable()});
export function createTelegramEvidenceBoundConfirmation({enabled=false,origin,issuer,publicKey,userBotToken,verifySession,admit,checkAuthorityActive,
 connectPreparation,preparationLogin,connectRead,readLogin,connectConsume,consumeLogin,now=Date.now}={}){
 const logins=[preparationLogin,readLogin,consumeLogin];
 if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||
 typeof issuer!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(issuer)||typeof publicKey!=='string'||publicKey.length>4096||
 ![verifySession,admit,checkAuthorityActive,connectPreparation,connectRead,connectConsume,now].every(f=>typeof f==='function')||
 !logins.every(l=>typeof l==='string'&&l.length>0&&l.length<=63)||new Set(logins).size!==3)return disabled();
 try{if(createPublicKey(publicKey).asymmetricKeyType!=='ed25519')return disabled();}catch{return disabled();}
 const common={enabled:true,verifySession,now};
 const reader=createTelegramApprovalEvidenceStore({...common,connect:connectRead,expectedLogin:readLogin});
 const resolver=createTelegramApprovalEvidenceResolver({...common,issuer,publicKey,readEvidence:reader.readEvidence,
  checkActive:async(v,c)=>await reader.checkActive(v,c)===true&&await checkAuthorityActive(v)===true});
 const consumer=createTelegramApprovalConsumptionStore({...common,connect:connectConsume,expectedLogin:consumeLogin,verifyApproval:resolver.verifyApproval});
 const preparation=createTelegramConfirmationChallengeStore({...common,connect:connectPreparation,expectedLogin:preparationLogin});
 // The challenge service's legacy availability check expects createAtomic.
 // Supply a permanently closed function rather than a legacy SQL adapter.
 // Expose only attempt-bound preparation and evidence-bound submission.
 const challenge=createTelegramConfirmationChallenge({...common,userBotToken,verifyApproval:resolver.verifyApproval,
  store:Object.freeze({createAtomic:async()=>Object.freeze({status:'unavailable'}),createAttemptAtomic:preparation.createAttemptAtomic,confirmAtomic:consumer.confirmAtomic})});
 const submitApproval=createTelegramTrustedApprovalSubmission({...common,userBotToken,resolveApproval:resolver.resolveApproval,confirm:challenge.confirm});
 return Object.freeze({
  prepare:createTelegramPreparationHandler({...common,origin,admit,prepareAttempt:challenge.prepareAttempt}),
  confirm:createTelegramTrustedApprovalHandler({...common,origin,admit,submitApproval})
 });
}
// Both fixed handlers are unmounted. No arbitrary routing, raw evidence
// responses, legacy confirmation or automatic retries. A live authority
// check cannot substitute for atomic durable revocation feed integration.
