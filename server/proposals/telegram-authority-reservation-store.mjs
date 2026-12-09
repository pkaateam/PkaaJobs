// REVIEW ONLY. Durable one-shot admission, no production grants or endpoints.
import {createHash} from 'node:crypto';
import {createTelegramAuthorityRevocationVerifier} from './telegram-authority-revocation-verifier.mjs';
import {guardTelegramAuthorityReservationConnection} from './telegram-account-connection-guard.mjs';
const status=s=>Object.freeze({status:s});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const validTime=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const fields=['issuer','audience','eventId','challengeId','userId','sessionId','role','operation','operationDigest','source','revokedAt'];
const query='select private.telegram_admit_authority_delivery($1::uuid,$2::uuid,$3::text) as reservation';
export function createTelegramAuthorityReservationStore({enabled=false,issuer,publicKey,connect,expectedLogin,now=Date.now}={}){
 const ready=enabled===true&&typeof connect==='function'&&typeof expectedLogin==='string'&&expectedLogin.length>0&&typeof now==='function';
 const verify=createTelegramAuthorityRevocationVerifier({enabled:ready,issuer,publicKey,now});
 const checkout=guardTelegramAuthorityReservationConnection({enabled:ready,connect,expectedLogin});
 async function reserve(envelope){
  if(!ready)return status('unavailable');
  let client,started=false,closed=false,commitAttempted=false,answer=status('unavailable');
  try{
   const signed=verify(envelope);if(!signed)return status('denied');
   const event=signed.event;
   const digest=createHash('sha256').update(JSON.stringify(['pkaajobs.telegram.authority-delivery.v1',...fields.map(k=>event[k]),signed.signature]),'utf8').digest('hex');
   let last=event.revokedAt;
   const live=()=>{const t=now();if(!validTime(t)||t<last)return false;last=t;return true;};
   if(!live())return answer;
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   if(!live())throw Error('Clock unavailable');
   const r=await client.query(query,[event.eventId,event.challengeId,digest]);
   if(r?.rows?.length!==1||!exact(r.rows[0],['reservation']))throw Error('Invalid admission result');
   const v=r.rows[0].reservation;
   if(exact(v,['status'])&&['conflict','unavailable'].includes(v.status))answer=status(v.status);
   else if(exact(v,['status','eventId','challengeId','deliveryDigest'])&&['reserved','existing'].includes(v.status)&&v.eventId===event.eventId&&v.challengeId===event.challengeId&&v.deliveryDigest===digest){
    answer=status(v.status);
   }else throw Error('Invalid reservation scope');
   if(answer.status==='reserved'){
    if(!live())throw Error('Clock unavailable');
    commitAttempted=true;
    if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
    started=false;closed=true;
    if(!live())answer=status('uncertain');
   }else{
    if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Closure unconfirmed');
    started=false;closed=true;
    if(!live())answer=status('unavailable');
   }
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'unavailable');
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=status(commitAttempted?'uncertain':'unavailable');}}
  }
  return answer;
 }
 return Object.freeze({reserve});
}
// Only an acknowledged new reservation may be considered for dispatch.
// Existing, conflict, uncertain and unavailable never authorize execution.
