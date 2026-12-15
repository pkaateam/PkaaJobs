// REVIEW ONLY. Verify independent authority cancellation events; never sign,
// impersonate a participant, grant runtime access or expose a browser route.
// A separate domain prevents approval signatures from becoming cancellations.
import {createPublicKey,verify} from 'node:crypto';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const audience='pkaajobs.telegram.authority-revocation.v1';
const source='authority-challenge-cancellation';
const fields=['issuer','audience','eventId','challengeId','userId','sessionId','role','operation','operationDigest','source','revokedAt'];
function signedBytes(v){return Buffer.from(JSON.stringify([audience,...fields.map(k=>v[k])]),'utf8');}
export function createTelegramAuthorityRevocationVerifier({enabled=false,issuer,publicKey,now=Date.now}={}){
 let key;
 try{if(typeof publicKey==='string'&&publicKey.length<=4096){key=createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519')key=null;}}catch{}
 const ready=enabled===true&&typeof issuer==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(issuer)&&Boolean(key)&&typeof now==='function';
 return function verifyEvent(envelope){
  if(!ready)return null;
  try{
   if(!exact(envelope,['event','signature'])||!exact(envelope.event,fields))return null;
   const v=Object.freeze({...envelope.event}),signature=envelope.signature,stamp=now();
   if(v.issuer!==issuer||v.audience!==audience||v.source!==source||![v.eventId,v.challengeId,v.userId,v.sessionId].every(uuid)||
    !['candidate','employer'].includes(v.role)||!['link','unlink','preferences'].includes(v.operation)||
    typeof v.operationDigest!=='string'||!/^[0-9a-f]{64}$/.test(v.operationDigest)||!clock(v.revokedAt)||!clock(stamp)||v.revokedAt>stamp||
    typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature))return null;
   const sig=Buffer.from(signature,'base64url');
   if(sig.length!==64||sig.toString('base64url')!==signature||!verify(null,signedBytes(v),key,sig))return null;
   // Delayed cancellation is allowed: unlike approval, revocation does not
   // expire after five minutes. The database binds it to an existing
   // challenge and rejects events predating its creation or after consumption.
   return Object.freeze({event:v,signature});
  }catch{return null;}
 };
}
// The database must persist the exact event and terminal cancellation in a
// single transaction. Duplicate and uncertain delivery require reconciliation,
// not a fresh event or automatic retry. No authority provisioning here.
