// REVIEW ONLY. Server-only scoped evidence reader; no credentials, hosted
// grant or route. Returned evidence is not authorization until independently
// verified, and atomic consumption must recheck revocation and expiry.
import {guardTelegramApprovalReadConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const scopeKeys=['userId','sessionId','role','operation','operationDigest','challengeId'];
const evidenceKeys=['issuer','audience',...scopeKeys,'approvalReference','source','approvedAt','expiresAt'];
const validScope=v=>[v.userId,v.sessionId,v.challengeId].every(uuid)&&['candidate','employer'].includes(v.role)&&['link','unlink','preferences'].includes(v.operation)&&typeof v.operationDigest==='string'&&/^[0-9a-f]{64}$/.test(v.operationDigest);
const same=(a,v)=>a?.verified===true&&a.active===true&&a.userId===v.userId&&a.sessionId===v.sessionId&&a.role===v.role;
const statement='select private.telegram_read_verified_approval($1::uuid,$2::text,$3::text,$4::text,$5::uuid,$6::uuid) as envelope';
function parse(raw,scope,stamp){
 if(!exact(raw,['evidence','signature'])||!exact(raw.evidence,evidenceKeys)||typeof raw.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(raw.signature))return null;
 const v=Object.freeze({...raw.evidence}),sig=Buffer.from(raw.signature,'base64url');
 if(!Object.keys(scope).every(k=>scope[k]===v[k])||!uuid(v.approvalReference)||typeof v.issuer!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(v.issuer)||
 v.audience!=='pkaajobs.telegram.explicit-approval.v1'||v.source!=='explicit-operation-confirmation'||!clock(v.approvedAt)||!clock(v.expiresAt)||
 v.approvedAt>stamp||v.expiresAt<=stamp||v.expiresAt>v.approvedAt+300000||sig.length!==64||sig.toString('base64url')!==raw.signature)return null;
 return Object.freeze({evidence:v,signature:raw.signature});
}
export function createTelegramApprovalEvidenceStore({enabled=false,connect,expectedLogin,verifySession,now=Date.now}={}){
 const checkout=guardTelegramApprovalReadConnection({enabled,connect,expectedLogin});
 async function readEvidence(input,credential){
  if(enabled!==true||typeof verifySession!=='function'||typeof now!=='function')return null;
  let client,started=false,closed=false,answer=null;
  try{
   if(!input||!exact(input,[...scopeKeys,...(Object.hasOwn(input,'approvalReference')?['approvalReference']:[])])||!validScope(input)||
    Object.hasOwn(input,'approvalReference')&&!uuid(input.approvalReference)||typeof credential!=='string'||credential.length<20||credential.length>8192)return null;
   const scope=Object.freeze({...input}),start=now();
   if(!clock(start)||!same(await verifySession(credential),scope))return null;
   client=await checkout();
   await client.query('begin');started=true;
   // The scoped session lock requires a normal transaction, not READ ONLY.
   // This connection has only the closed lookup capability; always roll back.
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:scope.userId,session_id:scope.sessionId,role:'authenticated',is_anonymous:false}),scope.userId,'authenticated']);
   if(!same(await verifySession(credential),scope))throw Error('Evidence unavailable');
   const r=await client.query(statement,[scope.sessionId,scope.role,scope.operation,scope.operationDigest,scope.challengeId,scope.approvalReference??null]);
   const stamp=now();
   if(r?.rows?.length!==1||!exact(r.rows[0],['envelope'])||!clock(stamp)||stamp<start)throw Error('Evidence unavailable');
   if(r.rows[0].envelope!==null){
    answer=parse(r.rows[0].envelope,scope,stamp);
    if(!answer)throw Error('Invalid envelope');
   }
   if(!same(await verifySession(credential),scope))throw Error('Evidence unavailable');
   if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Closure unavailable');
   started=false;closed=true;
   if(!same(await verifySession(credential),scope))answer=null;
   const end=now();if(!clock(end)||end<stamp||answer&&end>=answer.evidence.expiresAt)answer=null;
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=null;
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=null;}}
  }
  return answer;
 }
 // A fresh exact-reference lookup verifies the same signed fields are
 // still active; no status-only or cached approval can satisfy this check.
 async function checkActive(input,credential){
  if(!exact(input,evidenceKeys))return false;
  const expected=Object.freeze({...input});
  const scope=Object.freeze(Object.fromEntries([...scopeKeys,'approvalReference'].map(k=>[k,expected[k]])));
  const r=await readEvidence(scope,credential);
  return Boolean(r&&evidenceKeys.every(k=>r.evidence[k]===expected[k]));
 }
 return Object.freeze({readEvidence,checkActive});
}
// No signature trust assertion, raw token SQL parameters, commit or retry.
