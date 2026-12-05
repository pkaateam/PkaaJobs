// Review-only confirmation challenge boundary. No browser route, database
// grants or live store. A client boolean alone never establishes consent.
import {randomUUID} from 'node:crypto';
import {telegramOperationDigest} from './telegram-operation-digest.mjs';
import {validateTelegramInitData} from './telegram-mini-app-auth.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const status=s=>Object.freeze({status:s});
export function createTelegramConfirmationChallenge({enabled=false,userBotToken,verifySession,verifyApproval,store,now=Date.now}={}){
 const available=()=>enabled===true&&[verifySession,verifyApproval,store?.createAtomic,store?.confirmAtomic,now].every(f=>typeof f==='function');
 const valid=a=>a?.verified===true&&a.active===true&&uuid(a.userId)&&uuid(a.sessionId)&&['candidate','employer'].includes(a.role);
 const matches=(a,b)=>valid(a)&&a.userId===b.userId&&a.sessionId===b.sessionId&&a.role===b.role;
 const clock=t=>Number.isSafeInteger(t)&&t>=0;
 async function parse(request,confirm,attempt=false){
  if(!request||typeof request!=='object'||Array.isArray(request))return null;
  const {credential,operation}=request;
  const keys=['credential','operation',...(confirm?['challengeId','approvalReference']:attempt?['attemptId']:[]),...(operation==='link'?['initData']:operation==='preferences'?['enabled','locale']:[])];
  if(typeof credential!=='string'||credential.length<20||credential.length>8192||!['link','unlink','preferences'].includes(operation)||Reflect.ownKeys(request).length!==keys.length||keys.some(k=>!Object.hasOwn(request,k)))return null;
  if(confirm&&(!uuid(request.challengeId)||!uuid(request.approvalReference)))return null;
  if(attempt&&!uuid(request.attemptId))return null;
  // Snapshot operation inputs before asynchronous verification.
  const input={...request};
  const actor=await verifySession(credential),stamp=now();
  if(!valid(actor)||!clock(stamp))return null;
  const scope={userId:actor.userId,sessionId:actor.sessionId,role:actor.role,operation};
  let args={...scope},details={operation};
  if(operation==='link'){
   const identity=validateTelegramInitData(input.initData,{botToken:userBotToken,now:stamp});
   if(!identity)return null;
   args={...args,telegramUserId:identity.telegramUserId,replayKey:identity.replayKey,authDate:identity.authDate};
   details={operation,telegramUserId:identity.telegramUserId};
  }else if(operation==='preferences'){
   args={...args,enabled:input.enabled,locale:input.locale};
   details={operation,enabled:input.enabled,locale:input.locale};
  }
  return {credential,scope:Object.freeze({...scope,operationDigest:telegramOperationDigest(args)}),details:Object.freeze(details),stamp,challengeId:input.challengeId,approvalReference:input.approvalReference,attemptId:input.attemptId};
 }
 async function prepare(request){
  if(!available())return status('unavailable');
  try{
   const v=await parse(request,false);if(!v)return status('denied');
   const challengeId=randomUUID(),issuedAt=now(),expiresAt=issuedAt+300000;
   if(!clock(issuedAt)||!clock(expiresAt)||issuedAt<v.stamp||!matches(await verifySession(v.credential),v.scope))return status('denied');
   const r=await store.createAtomic(Object.freeze({...v.scope,challengeId,issuedAt,expiresAt}),v.credential);
   // Unknown commit outcome is not a denial and must not authorize a retry.
   if(r?.status==='uncertain')return status('uncertain');
   const end=now();
   if(r?.status!=='created'||r.challengeId!==challengeId||!clock(r.expiresAt)||!clock(end)||end<issuedAt||r.expiresAt<=end||r.expiresAt>expiresAt)return status('denied');
   return Object.freeze({status:'challenge',challengeId,expiresAt:r.expiresAt,details:v.details});
  }catch{return status('denied');}
 }
 async function prepareAttempt(request){
  // This path cannot fall back to the legacy unbound preparation routine.
  if(enabled!==true||![verifySession,verifyApproval,store?.createAttemptAtomic,store?.confirmAtomic,now].every(f=>typeof f==='function'))return status('unavailable');
  let dispatched=false;
  try{
   const v=await parse(request,false,true);if(!v)return status('denied');
   const challengeId=randomUUID(),issuedAt=now(),expiresAt=issuedAt+300000;
   if(challengeId===v.attemptId||!clock(issuedAt)||!clock(expiresAt)||issuedAt<v.stamp||!matches(await verifySession(v.credential),v.scope))return status('denied');
   const start=now();if(!clock(start)||start<issuedAt||start>=expiresAt)return status('denied');
   dispatched=true;
   const result=await store.createAttemptAtomic(Object.freeze({...v.scope,attemptId:v.attemptId,challengeId,issuedAt,expiresAt}),v.credential);
   const r=result&&Object.freeze({...result});
   if(r?.status==='denied'&&Reflect.ownKeys(r).length===1)return status('denied');
   // After dispatch only definitive, exact durable evidence is success.
   if(!r||Reflect.ownKeys(r).length!==4||!['status','attemptId','challengeId','expiresAt'].every(k=>Object.hasOwn(r,k))||
    r.status!=='created'||r.attemptId!==v.attemptId||r.challengeId!==challengeId||!clock(r.expiresAt)||r.expiresAt>expiresAt)return status('uncertain');
   if(!matches(await verifySession(v.credential),v.scope))return status('uncertain');
   const end=now();if(!clock(end)||end<start||r.expiresAt<=end)return status('uncertain');
   return Object.freeze({status:'challenge',attemptId:v.attemptId,challengeId,expiresAt:r.expiresAt,details:v.details});
  }catch{return status(dispatched?'uncertain':'denied');}
 }
 async function confirm(request){
  if(!available())return status('unavailable');
  try{
   const v=await parse(request,true);if(!v)return status('denied');
   const bound=Object.freeze({...v.scope,challengeId:v.challengeId,approvalReference:v.approvalReference});
   // Copy the trusted approval result before another asynchronous dependency runs.
   const result=await verifyApproval(bound,v.credential),a=result&&Object.freeze({...result}),stamp=now();
   if(!a||!Object.keys(bound).every(k=>a[k]===bound[k])||a.verified!==true||a.approved!==true||a.revoked!==false||a.source!=='explicit-operation-confirmation'||!clock(a.approvedAt)||!clock(stamp)||a.approvedAt>stamp||stamp-a.approvedAt>=300000||stamp<v.stamp)return status('denied');
   if(!matches(await verifySession(v.credential),v.scope))return status('denied');
   const finish=now();if(!clock(finish)||finish<stamp||finish<a.approvedAt||finish-a.approvedAt>=300000)return status('denied');
   // Store MUST lock and consume the exact durable challenge and approval
   // reference once, check its expiry and live actor, then insert the durable
   // confirmation atomically. Never treat a duplicate as fresh approval.
   const r=await store.confirmAtomic(Object.freeze({...bound,approvedAt:a.approvedAt}),v.credential);
   if(r?.status==='uncertain')return status('uncertain');
   const end=now();
   if(r?.status!=='confirmed'||r.challengeId!==v.challengeId||!uuid(r.confirmationId)||!clock(r.expiresAt)||!clock(end)||end<finish||r.expiresAt<=end||r.expiresAt>a.approvedAt+300000)return status('denied');
   return Object.freeze({status:'confirmed',confirmationId:r.confirmationId,expiresAt:r.expiresAt});
  }catch{return status('denied');}
 }
 return Object.freeze({prepare,prepareAttempt,confirm});
}
// The approval verifier and durable challenge store are independent trusted
// dependencies, not client-supplied callbacks. No credentials returned or stored.
