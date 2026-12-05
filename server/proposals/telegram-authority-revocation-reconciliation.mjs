// REVIEW ONLY. Composed cancellation delivery and exact historical recovery.
// The trusted host must provide a durable atomic delivery reservation.
// No hosted route, signing key, participant claims, runtime grants or retry.
import {createHash,createPublicKey} from 'node:crypto';
import {createTelegramAuthorityRevocationReservationStore} from './telegram-authority-revocation-reservation-store.mjs';
import {createTelegramAuthorityRevocationVerifier} from './telegram-authority-revocation-verifier.mjs';
import {createTelegramAuthorityRevocationStore} from './telegram-authority-revocation-store.mjs';
import {createTelegramAuthorityRevocationReceiptStore} from './telegram-authority-revocation-receipt-store.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const unavailable=()=>Object.freeze({status:'unavailable'});
const fields=['status','eventId','challengeId','historicalOnly','retryAuthorized','accountChangeConfirmed'];
const login=v=>typeof v==='string'&&v.length>0&&v.length<=63;
export function createTelegramAuthorityRevocationReconciliation({enabled=false,issuer,publicKey,connectWrite,writeLogin,connectRead,readLogin,reserveDelivery,now=Date.now}={}){
 const disabled=()=>Object.freeze({deliver:async()=>unavailable(),reconcile:async()=>unavailable()});
 if(enabled!==true||typeof issuer!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(issuer)||
 typeof publicKey!=='string'||publicKey.length>4096||!login(writeLogin)||!login(readLogin)||writeLogin===readLogin||
 ![connectWrite,connectRead,reserveDelivery,now].every(f=>typeof f==='function'))return disabled();
 try{if(createPublicKey(publicKey).asymmetricKeyType!=='ed25519')return disabled();}catch{return disabled();}
 const common={enabled:true,issuer,publicKey,now};
 const verify=createTelegramAuthorityRevocationVerifier(common);
 const writer=createTelegramAuthorityRevocationStore({...common,connect:connectWrite,expectedLogin:writeLogin});
 const reader=createTelegramAuthorityRevocationReceiptStore({...common,connect:connectRead,expectedLogin:readLogin});
 async function readSigned(signed){
  try{
   const r=await reader.lookup(signed),v=signed.event;
   if(!exact(r,fields)||!['revocation-recorded','unconfirmed'].includes(r.status)||r.eventId!==v.eventId||
    r.challengeId!==v.challengeId||r.historicalOnly!==true||r.retryAuthorized!==false||r.accountChangeConfirmed!==false)return unavailable();
   return Object.freeze({status:r.status,eventId:v.eventId,challengeId:v.challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
  }catch{return unavailable();}
 }
 async function reconcile(envelope){
  const signed=verify(envelope);return signed?readSigned(signed):unavailable();
 }
 async function deliver(envelope){
  const signed=verify(envelope);if(!signed)return unavailable();
  const v=signed.event;
  // The fingerprint binds the entire already-verified signed event, without
  // passing raw actor fields or signatures into the delivery journal.
  const scope=Object.freeze({eventId:v.eventId,challengeId:v.challengeId,
   deliveryDigest:createHash('sha256').update('pkaajobs.telegram.revocation-delivery.v1\n').update(signed.signature,'ascii').digest('hex')});
  try{
   // Contract: atomically reserve once by eventId AND reject a conflicting
   // digest. Never expire/release a reservation on a lost response.
   const raw=await reserveDelivery(scope),r=raw&&Object.freeze({...raw});
   if(!exact(raw,['status',...Object.keys(scope)])||!exact(r,['status',...Object.keys(scope)])||
    !['reserved','existing'].includes(r.status)||!Object.keys(scope).every(k=>r[k]===scope[k]))return unavailable();
   if(r.status==='reserved'){
    // One initial write only. Even a denied or uncertain response never
    // authorizes a second write. The historical receipt is authoritative.
    try{await writer.apply(signed);}catch{}
   }
   return await readSigned(signed);
  }catch{return unavailable();}
 }
 return Object.freeze({deliver,reconcile});
}
// Reconcile is read-only, even after restart. A reservation without a matching
// receipt remains unconfirmed; no retry, replacement event or account change
// is authorized. Durable reservation storage and independent authority
// delivery infrastructure are mandatory acceptance gates, not supplied here.

// Fixed composition for review. The lower-level injected reservation factory
// remains for isolated fixtures; this path does not accept a substitute.
// All three dedicated pool identities must be distinct.
export function createTelegramDurableAuthorityRevocationReconciliation(options={}){
 const disabled=()=>Object.freeze({deliver:async()=>unavailable(),reconcile:async()=>unavailable()});
 if(!options||typeof options!=='object'||Array.isArray(options)||Object.hasOwn(options,'reserveDelivery'))return disabled();
 const {enabled=false,issuer,publicKey,connectWrite,writeLogin,connectRead,readLogin,connectReserve,reserveLogin,now=Date.now}=options;
 if(enabled!==true||![writeLogin,readLogin,reserveLogin].every(login)||new Set([writeLogin,readLogin,reserveLogin]).size!==3||
 ![connectWrite,connectRead,connectReserve,now].every(f=>typeof f==='function')||
 new Set([connectWrite,connectRead,connectReserve]).size!==3)return disabled();
 const reservation=createTelegramAuthorityRevocationReservationStore({enabled:true,connect:connectReserve,expectedLogin:reserveLogin});
 return createTelegramAuthorityRevocationReconciliation({enabled:true,issuer,publicKey,connectWrite,writeLogin,connectRead,readLogin,now,
  reserveDelivery:reservation.reserveDelivery});
}
// The integrated entry point has no in-memory fallback, reservation release,
// arbitrary writer/reader override or retry. Closed runtime grants, independent
// authority provisioning and isolated database acceptance remain prerequisites.
