// REVIEW ONLY. Signature-verified authority cancellation persistence.
// No participant JWT, account mutation, live runtime grant or HTTP route.
// An already committed confirmation cannot be undone by this adapter.
import {createTelegramAuthorityRevocationVerifier} from './telegram-authority-revocation-verifier.mjs';
import {guardTelegramAuthorityRevocationConnection} from './telegram-account-connection-guard.mjs';
const status=s=>Object.freeze({status:s});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const sql='select private.telegram_apply_authority_revocation($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text,$7::text,$8::text,$9::text,$10::timestamptz) as recorded';
export function createTelegramAuthorityRevocationStore({enabled=false,issuer,publicKey,connect,expectedLogin,now=Date.now}={}){
 const ready=enabled===true&&typeof connect==='function'&&typeof expectedLogin==='string'&&expectedLogin.length>0&&typeof now==='function';
 const verify=createTelegramAuthorityRevocationVerifier({enabled:ready,issuer,publicKey,now});
 const checkout=guardTelegramAuthorityRevocationConnection({enabled:ready,connect,expectedLogin});
 async function apply(envelope){
  if(!ready)return status('unavailable');
  let client,started=false,commitAttempted=false,closed=false,answer=status('denied');
  try{
   const signed=verify(envelope);
   if(!signed)return answer;
   const v=signed.event;
   let last=v.revokedAt;
   const live=()=>{const t=now();if(!clock(t)||t<last)return false;last=t;return true;};
   if(!live())return answer;
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   // No request.jwt.* settings. The wrapper independently requires an empty
   // participant context and performs the cancellation-only transition.
   if(!live())throw Error('Clock unavailable');
   const r=await client.query(sql,[v.eventId,v.challengeId,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.issuer,signed.signature,new Date(v.revokedAt).toISOString()]);
   if(r?.rows?.length!==1||!exact(r.rows[0],['recorded'])||typeof r.rows[0].recorded!=='boolean')throw Error('Invalid cancellation result');
   if(r.rows[0].recorded===false){
    // This may be duplicate delivery, a missing challenge or a consumed
    // challenge. Do not assert either success or absence of cancellation.
    if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Closure unconfirmed');
    started=false;closed=true;answer=status('unconfirmed');
   }else{
    if(!live())throw Error('Clock unavailable');
    commitAttempted=true;
    if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
    started=false;closed=true;
    answer=live()?Object.freeze({status:'recorded',eventId:v.eventId,challengeId:v.challengeId}):status('uncertain');
   }
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'unavailable');
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=status(commitAttempted?'uncertain':'unavailable');}}
  }
  return answer;
 }
 return Object.freeze({apply});
}
// No automatic retry. Durable exact-event reconciliation remains mandatory
// for unconfirmed or uncertain delivery; do not generate replacement IDs.
