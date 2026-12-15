// Review-only trusted proof issuance boundary. No provider or database adapter
// is activated here. Confirmation and reauthentication readers must independently
// verify server-side evidence; a browser boolean or a refreshed JWT is insufficient.
import {randomUUID} from 'node:crypto';
import {telegramOperationDigest} from './telegram-operation-digest.mjs';
import {validateTelegramInitData} from './telegram-mini-app-auth.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const denied=()=>({status:'denied'});
export function createTelegramProofIssuer({enabled=false,userBotToken,verifySession,readProviderEvidence,readConfirmation,store,now=Date.now}={}){
 return async request=>{
  if(enabled!==true||[verifySession,readProviderEvidence,readConfirmation,now,store?.issueAtomic].some(f=>typeof f!=='function'))return {status:'unavailable'};
  try{
   if(!request||typeof request!=='object'||Array.isArray(request))return denied();
   const {credential,operation,confirmationId}=request;
   if(typeof credential!=='string'||credential.length<20||credential.length>8192||!uuid(confirmationId)||!['link','unlink','preferences'].includes(operation))return denied();
   const fields=['credential','operation','confirmationId',...(operation==='link'?['initData']:operation==='preferences'?['enabled','locale']:[])];
   if(Reflect.ownKeys(request).length!==fields.length||fields.some(k=>!Object.hasOwn(request,k)))return denied();
   const actor=await verifySession(credential);
   const valid=a=>a?.verified===true&&a.active===true&&uuid(a.userId)&&uuid(a.sessionId)&&['candidate','employer'].includes(a.role);
   if(!valid(actor))return denied();
   const scope=Object.freeze({userId:actor.userId,sessionId:actor.sessionId,role:actor.role,operation});
   const stamp=now();if(!Number.isSafeInteger(stamp)||stamp<0)return denied();
   let args={...scope};
   if(operation==='link'){
    const identity=validateTelegramInitData(request.initData,{botToken:userBotToken,now:stamp});
    if(!identity)return denied();
    args={...args,telegramUserId:identity.telegramUserId,replayKey:identity.replayKey,authDate:identity.authDate};
   }else if(operation==='preferences')args={...args,enabled:request.enabled,locale:request.locale};
   const operationDigest=telegramOperationDigest(args);
   const bound=Object.freeze({...scope,operationDigest});
   const matches=x=>x&&Object.keys(bound).every(k=>x[k]===bound[k]);
   const confirmation=await readConfirmation({...bound,confirmationId});
   if(!matches(confirmation)||confirmation.confirmationId!==confirmationId||confirmation.confirmed!==true||confirmation.revoked!==false||confirmation.consumed!==false)return denied();
   const evidence=await readProviderEvidence({...bound,credential});
   if(!matches(evidence)||evidence.verified!==true||evidence.revoked!==false||evidence.consumed!==false||evidence.source!=='provider-reauthentication'||!uuid(evidence.eventId)||!Number.isSafeInteger(evidence.reauthenticatedAt)||evidence.reauthenticatedAt<0||evidence.reauthenticatedAt>stamp||stamp-evidence.reauthenticatedAt>=300000)return denied();
   const current=await verifySession(credential);
   const issuedAt=now(),expiresAt=evidence.reauthenticatedAt+300000;
   if(!valid(current)||current.userId!==scope.userId||current.sessionId!==scope.sessionId||current.role!==scope.role||!Number.isSafeInteger(issuedAt)||!Number.isSafeInteger(expiresAt)||issuedAt<stamp||issuedAt>=expiresAt)return denied();
   const proofId=randomUUID();
   // The trusted atomic store MUST independently lock and verify the live session,
   // revalidate evidence and confirmation, consume both IDs exactly once and
   // insert the proof together. Never issue on an ambiguous persistence outcome.
   const result=await store.issueAtomic(Object.freeze({...bound,proofId,confirmationId,eventId:evidence.eventId,reauthenticatedAt:evidence.reauthenticatedAt,issuedAt,expiresAt}),credential);
   // The database may shorten expiry to the durable confirmation deadline.
   const receivedAt=now(),databaseExpiry=result?.expiresAt;
   if(result?.status!=='issued'||result.proofId!==proofId||!Number.isSafeInteger(receivedAt)||receivedAt<issuedAt||!Number.isSafeInteger(databaseExpiry)||databaseExpiry<=receivedAt||databaseExpiry>expiresAt)return denied();
   return Object.freeze({status:'issued',proofId,expiresAt:databaseExpiry});
  }catch{return denied();}
 };
}
// No live provider, evidence issuer, confirmation UI or durable store supplied.
// Atomic rechecks, replay uniqueness and runtime acceptance remain mandatory.
