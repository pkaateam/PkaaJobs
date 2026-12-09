// REVIEW ONLY. Independent approval evidence verification. The signing key
// must belong to a separately trusted approval authority that authenticates
// the participant and verifies explicit intent. This module cannot sign,
// issue, or create approval evidence. No authority is provisioned here.
import {createPublicKey,verify} from 'node:crypto';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const scopeKeys=['userId','sessionId','role','operation','operationDigest','challengeId'];
const evidenceKeys=['issuer','audience',...scopeKeys,'approvalReference','source','approvedAt','expiresAt'];
const audience='pkaajobs.telegram.explicit-approval.v1';
const source='explicit-operation-confirmation';
const validScope=v=>[v.userId,v.sessionId,v.challengeId].every(uuid)&&['candidate','employer'].includes(v.role)&&['link','unlink','preferences'].includes(v.operation)&&typeof v.operationDigest==='string'&&/^[0-9a-f]{64}$/.test(v.operationDigest);
const actorMatches=(a,v)=>a?.verified===true&&a.active===true&&a.userId===v.userId&&a.sessionId===v.sessionId&&a.role===v.role;
// Fixed positional JSON array, UTF-8, no optional fields or caller-controlled
// algorithm. The domain and all authority/operation/expiry fields are signed.
function signedBytes(v){return Buffer.from(JSON.stringify([audience,v.issuer,v.audience,...scopeKeys.map(k=>v[k]),v.approvalReference,v.source,v.approvedAt,v.expiresAt]),'utf8');}
export function createTelegramApprovalEvidenceResolver({enabled=false,issuer,publicKey,verifySession,readEvidence,checkActive,now=Date.now}={}){
 let key;
 try{if(typeof publicKey==='string'&&publicKey.length<=4096){key=createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519')key=null;}}catch{}
 const ready=enabled===true&&typeof issuer==='string'&&/^[a-zA-Z0-9._:-]{1,128}$/.test(issuer)&&Boolean(key)&&[verifySession,readEvidence,checkActive,now].every(f=>typeof f==='function');
 async function resolve(input,credential,byReference){
  if(!ready)return null;
  try{
   if(!exact(input,[...scopeKeys,...(byReference?['approvalReference']:[])])||!validScope(input)||byReference&&!uuid(input.approvalReference)||typeof credential!=='string'||credential.length<20||credential.length>8192)return null;
   const scope=Object.freeze({...input}),start=now();
   if(!clock(start)||!actorMatches(await verifySession(credential),scope))return null;
   const raw=await readEvidence(scope,credential),envelope=raw&&Object.freeze({...raw});
   if(!exact(envelope,['evidence','signature'])||!exact(envelope.evidence,evidenceKeys)||typeof envelope.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(envelope.signature))return null;
   const v=Object.freeze({...envelope.evidence}),stamp=now();
   if(!Object.keys(scope).every(k=>v[k]===scope[k])||v.issuer!==issuer||v.audience!==audience||v.source!==source||!uuid(v.approvalReference)||!clock(stamp)||stamp<start||
    !clock(v.approvedAt)||!clock(v.expiresAt)||v.approvedAt>stamp||v.expiresAt<=stamp||v.expiresAt>v.approvedAt+300000)return null;
   const sig=Buffer.from(envelope.signature,'base64url');
   if(sig.length!==64||sig.toString('base64url')!==envelope.signature||!verify(null,signedBytes(v),key,sig))return null;
   // A signed but revoked/consumed approval is not usable. A trusted live
   // status reader must check the exact signed record, never browser state.
   if(await checkActive(v,credential)!==true||!actorMatches(await verifySession(credential),scope))return null;
   const finish=now();if(!clock(finish)||finish<stamp||finish>=v.expiresAt)return null;
   return Object.freeze({...Object.fromEntries(scopeKeys.map(k=>[k,v[k]])),approvalReference:v.approvalReference,verified:true,approved:true,revoked:false,source,approvedAt:v.approvedAt});
  }catch{return null;}
 }
 return Object.freeze({resolveApproval:(v,c)=>resolve(v,c,false),verifyApproval:(v,c)=>resolve(v,c,true)});
}
// The confirmation transaction must still lock the challenge, enforce
// one-time use and validate live evidence/revocation at consumption.
// This verifier does not establish that atomic revocation gate by itself.
