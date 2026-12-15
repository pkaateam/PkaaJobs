// REVIEW ONLY. Server-side bridge from an independently verified approval
// record to the confirmation service. No approval issuance or live endpoint.
// The resolver must look up existing trusted approval evidence, not create
// approval from this request, a browser click, or an ordinary session check.
import {telegramOperationDigest} from './telegram-operation-digest.mjs';
import {validateTelegramInitData} from './telegram-mini-app-auth.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const status=s=>Object.freeze({status:s});
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const valid=a=>a?.verified===true&&a.active===true&&uuid(a.userId)&&uuid(a.sessionId)&&['candidate','employer'].includes(a.role);
export function createTelegramTrustedApprovalSubmission({enabled=false,userBotToken,verifySession,resolveApproval,confirm,now=Date.now}={}){
 return async request=>{
  if(enabled!==true||[verifySession,resolveApproval,confirm,now].some(f=>typeof f!=='function'))return status('unavailable');
  let dispatched=false;
  try{
   if(!request||typeof request!=='object'||Array.isArray(request))return status('denied');
   const op=request.operation,keys=['credential','operation','challengeId',...(op==='link'?['initData']:op==='preferences'?['enabled','locale']:[])];
   if(!['link','unlink','preferences'].includes(op)||!exact(request,keys))return status('denied');
   const v=Object.freeze({...request});
   if(typeof v.credential!=='string'||v.credential.length<20||v.credential.length>8192||!uuid(v.challengeId))return status('denied');
   if(op==='link'&&(typeof v.initData!=='string'||!v.initData||v.initData.length>8192))return status('denied');
   if(op==='preferences'&&(typeof v.enabled!=='boolean'||!['en','km','zh'].includes(v.locale)))return status('denied');
   const actor=await verifySession(v.credential),start=now();
   if(!valid(actor)||!clock(start))return status('denied');
   const scope=Object.freeze({userId:actor.userId,sessionId:actor.sessionId,role:actor.role,operation:op});
   const same=a=>valid(a)&&a.userId===scope.userId&&a.sessionId===scope.sessionId&&a.role===scope.role;
   let args={...scope};
   if(op==='link'){
    const t=validateTelegramInitData(v.initData,{botToken:userBotToken,now:start});
    if(!t)return status('denied');
    args={...args,telegramUserId:t.telegramUserId,replayKey:t.replayKey,authDate:t.authDate};
   }else if(op==='preferences')args={...args,enabled:v.enabled,locale:v.locale};
   const bound=Object.freeze({...scope,challengeId:v.challengeId,operationDigest:telegramOperationDigest(args)});
   const evidence=await resolveApproval(bound,v.credential),a=evidence&&Object.freeze({...evidence}),stamp=now();
   const expected=[...Object.keys(bound),'approvalReference','verified','approved','revoked','source','approvedAt'];
   if(!exact(a,expected)||!Object.keys(bound).every(k=>a[k]===bound[k])||
    a.verified!==true||a.approved!==true||a.revoked!==false||a.source!=='explicit-operation-confirmation'||
    !uuid(a.approvalReference)||!clock(a.approvedAt)||!clock(stamp)||stamp<start||a.approvedAt>stamp||stamp-a.approvedAt>=300000)return status('denied');
   if(!same(await verifySession(v.credential)))return status('denied');
   const before=now();if(!clock(before)||before<stamp||before-a.approvedAt>=300000)return status('denied');
   // The confirmation service independently verifies the reference again and
   // atomically consumes the durable challenge. Resolver is not a bypass.
   dispatched=true;
   const result=await confirm(Object.freeze({...v,approvalReference:a.approvalReference})),r=result&&Object.freeze({...result});
   if(!same(await verifySession(v.credential)))return status('uncertain');
   const end=now();
   // Even denial after dispatch may describe a previously consumed challenge.
   // Do not let it release a persistent browser reservation.
   if(!exact(r,['status','confirmationId','expiresAt'])||r.status!=='confirmed'||r.confirmationId!==v.challengeId||
    !clock(end)||end<before||!clock(r.expiresAt)||r.expiresAt<=end||r.expiresAt>a.approvedAt+300000)return status('uncertain');
   return Object.freeze({status:'confirmed',confirmationId:v.challengeId,expiresAt:r.expiresAt});
  }catch{return status(dispatched?'uncertain':'denied');}
 };
}
// No client-supplied approval reference, digest, actor or consent boolean.
// Actual independent approval provenance and resolver integration remain gates.
