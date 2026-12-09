// REVIEW ONLY. Exact signed cancellation receipt; no mutation, retry,
// participant JWT, runtime grants, hosted route or account authorization.
import {createTelegramAuthorityRevocationVerifier} from './telegram-authority-revocation-verifier.mjs';
import {guardTelegramAuthorityReceiptConnection} from './telegram-account-connection-guard.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const unavailable=()=>Object.freeze({status:'unavailable'});
const fields=['status','eventId','challengeId','historicalOnly','retryAuthorized','accountChangeConfirmed'];
const sql='select private.telegram_read_authority_revocation($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text,$7::text,$8::text,$9::text,$10::timestamptz) as receipt';
export function createTelegramAuthorityRevocationReceiptStore({enabled=false,issuer,publicKey,connect,expectedLogin,now=Date.now}={}){
 const ready=enabled===true&&typeof connect==='function'&&typeof expectedLogin==='string'&&expectedLogin.length>0&&typeof now==='function';
 const verify=createTelegramAuthorityRevocationVerifier({enabled:ready,issuer,publicKey,now});
 const checkout=guardTelegramAuthorityReceiptConnection({enabled:ready,connect,expectedLogin});
 async function lookup(envelope){
  if(!ready)return unavailable();
  let client,started=false,closed=false,answer=unavailable();
  try{
   const signed=verify(envelope);if(!signed)return answer;
   const v=signed.event;
   let last=v.revokedAt;
   const live=()=>{const t=now();if(!clock(t)||t<last)return false;last=t;return true;};
   if(!live())return answer;
   client=await checkout();
   await client.query('begin');started=true;
   // Receipt lookup takes no row lock and must remain read-only.
   await client.query('set transaction isolation level read committed read only');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   if(!live())throw Error('Clock unavailable');
   const r=await client.query(sql,[v.eventId,v.challengeId,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.issuer,signed.signature,new Date(v.revokedAt).toISOString()]);
   if(r?.rows?.length!==1||!exact(r.rows[0],['receipt']))throw Error('Receipt unavailable');
   const raw=r.rows[0].receipt,receipt=raw&&Object.freeze({...raw});
   if(exact(receipt,['status'])&&receipt.status==='unavailable')answer=unavailable();
   else{
    if(!exact(raw,fields)||!exact(receipt,fields)||!['revocation-recorded','unconfirmed'].includes(receipt.status)||
     receipt.eventId!==v.eventId||receipt.challengeId!==v.challengeId||receipt.historicalOnly!==true||
     receipt.retryAuthorized!==false||receipt.accountChangeConfirmed!==false||!live())throw Error('Invalid receipt');
    answer=Object.freeze({status:receipt.status,eventId:v.eventId,challengeId:v.challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
   }
   if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Closure unconfirmed');
   started=false;closed=true;
   if(!live())answer=unavailable();
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=unavailable();
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=unavailable();}}
  }
  return answer;
 }
 return Object.freeze({lookup});
}
// The original signed envelope is required even after uncertain delivery.
// No raw signature or actor fields in receipts, commit, automatic retry,
// alternate lookup or participant impersonation.
