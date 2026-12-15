// REVIEW ONLY. One-shot dispatch through independently restricted stores.
// No endpoint, production activation, background work or retry scheduling.
import {createTelegramAuthorityRevocationVerifier} from './telegram-authority-revocation-verifier.mjs';
const result=s=>Object.freeze({status:s,retryAuthorized:false});
export function createTelegramAuthorityDeliveryOrchestrator({enabled=false,issuer,publicKey,now=Date.now,reservation,cancellation,receipt}={}){
 const ready=enabled===true&&typeof reservation?.reserve==='function'&&typeof cancellation?.apply==='function'&&typeof receipt?.lookup==='function';
 const verify=createTelegramAuthorityRevocationVerifier({enabled:ready,issuer,publicKey,now});
 async function reconcile(signed){
  try{
   const v=await receipt.lookup(signed),e=signed.event;
   if(v&&Reflect.ownKeys(v).length===6&&v.eventId===e.eventId&&v.challengeId===e.challengeId&&v.historicalOnly===true&&v.retryAuthorized===false&&v.accountChangeConfirmed===false&&v.status==='revocation-recorded')return result('revocation-recorded');
   return result('unconfirmed');
  }catch{return result('unconfirmed');}
 }
 async function deliver(envelope){
  if(!ready)return result('unavailable');
  const signed=verify(envelope);if(!signed)return result('denied');
  let admission;
  try{admission=await reservation.reserve(signed);}catch{return result('unavailable');}
  // No dispatch on duplicate, unknown commit, conflict or invalid result.
  if(!admission||Reflect.ownKeys(admission).length!==1)return result('unavailable');
  if(admission.status==='existing'||admission.status==='uncertain')return reconcile(signed);
  if(admission.status!=='reserved')return result(admission.status==='conflict'?'conflict':'unavailable');
  // The acknowledged new reservation is single-use. Even a thrown or
  // unavailable cancellation result is reconciled, never dispatched again.
  try{await cancellation.apply(signed);}catch{}
  return reconcile(signed);
 }
 return Object.freeze({deliver});
}
