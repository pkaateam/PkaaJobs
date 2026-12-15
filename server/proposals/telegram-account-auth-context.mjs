// Inactive review-only account context. No raw JWT decoding or session issuance.
// Provider verification, live role/session checks and reauthentication evidence
// must come from trusted server adapters, never browser-supplied metadata.
import {createCommunicationAuthContext} from './communication-auth-context.mjs';
const maxAgeMs=300000;
const denied=()=>Error('Telegram account authorization unavailable');
export function createTelegramAccountAuthContext({enabled=false,verifyCredential,readRoles,readSessionEvidence,now=Date.now}={}){
 return async credential=>{
  if(enabled!==true||[verifyCredential,readRoles,readSessionEvidence,now].some(f=>typeof f!=='function'))throw denied();
  try{
   const context=createCommunicationAuthContext({enabled:true,verifyCredential,readRoles,now});
   const actor=await context(credential);
   if(!['candidate','employer'].includes(actor.role))throw denied();
   const scope={credential,ownerId:actor.ownerId,sessionId:actor.sessionId,role:actor.role};
   const evidence=await readSessionEvidence(scope);
   const stamp=now();
   if(!Number.isSafeInteger(stamp)||!evidence||evidence.ownerId!==actor.ownerId||evidence.sessionId!==actor.sessionId||evidence.role!==actor.role||evidence.active!==true||evidence.reauthenticationVerified!==true||!Number.isSafeInteger(evidence.reauthenticatedAt)||evidence.reauthenticatedAt>stamp||stamp-evidence.reauthenticatedAt>maxAgeMs)throw denied();
   const current=await context(credential);
   const finish=now();
   if(current.ownerId!==actor.ownerId||current.sessionId!==actor.sessionId||current.role!==actor.role||!Number.isSafeInteger(finish)||finish<stamp||finish-evidence.reauthenticatedAt>maxAgeMs)throw denied();
   return Object.freeze({userId:actor.ownerId,sessionId:actor.sessionId,role:actor.role,verified:true,active:true,reauthenticated:true});
  }catch{throw denied();}
 };
}
// Trusted evidence adapter and atomic database rechecks remain mandatory.
// Token issuance/refresh timestamps alone do not prove recent reauthentication.
