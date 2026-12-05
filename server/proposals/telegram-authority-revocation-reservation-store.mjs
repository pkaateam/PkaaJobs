// REVIEW ONLY. Dedicated immutable delivery reservation adapter.
// No runtime grants, hosted route, participant claims or cancellation write.
// Only trusted server composition may call this after signature verification.
import {guardTelegramAuthorityReservationConnection} from './telegram-account-connection-guard.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const fields=['eventId','challengeId','deliveryDigest'];
const status=s=>Object.freeze({status:s});
const sql='select private.telegram_admit_authority_delivery($1::uuid,$2::uuid,$3::text) as receipt';
export function createTelegramAuthorityRevocationReservationStore({enabled=false,connect,expectedLogin}={}){
 const ready=enabled===true&&typeof connect==='function'&&typeof expectedLogin==='string'&&expectedLogin.length>0&&expectedLogin.length<=63;
 const checkout=guardTelegramAuthorityReservationConnection({enabled:ready,connect,expectedLogin});
 async function reserveDelivery(input){
  if(!ready)return status('unavailable');
  let client,started=false,closed=false,commitAttempted=false,answer=status('unavailable');
  try{
   if(!exact(input,fields))return answer;
   const v=Object.freeze({...input});
   if(!exact(v,fields)||!uuid(v.eventId)||!uuid(v.challengeId)||typeof v.deliveryDigest!=='string'||!/^[0-9a-f]{64}$/.test(v.deliveryDigest))return answer;
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   // Do not authorize a dispatch following asynchronous WAL commit.
   await client.query("set local synchronous_commit = 'on'");
   const r=await client.query(sql,[v.eventId,v.challengeId,v.deliveryDigest]);
   if(r?.rows?.length!==1||!exact(r.rows[0],['receipt']))throw Error('Reservation unavailable');
   const raw=r.rows[0].receipt,receipt=raw&&Object.freeze({...raw});
   if(exact(raw,['status'])&&['conflict','unavailable'].includes(receipt.status)){
    answer=status(receipt.status);
   }else{
    if(!exact(raw,['status',...fields])||!exact(receipt,['status',...fields])||
     !['reserved','existing'].includes(receipt.status)||!fields.every(k=>receipt[k]===v[k]))throw Error('Invalid reservation receipt');
    answer=Object.freeze({status:receipt.status,...v});
   }
   if(answer.status==='reserved'){
    // Only this acknowledged commit permits the initial cancellation.
    commitAttempted=true;
    if((await client.query('commit'))?.command!=='COMMIT')throw Error('Reservation commit unconfirmed');
   }else{
    // Existing/conflict/unavailable responses never permit a mutation.
    if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Reservation closure unconfirmed');
   }
   started=false;closed=true;
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'unavailable');
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=status(commitAttempted?'uncertain':'unavailable');}}
  }
  return answer;
 }
 return Object.freeze({reserveDelivery});
}
// Uncertain commit or release must never return reserved. A later delivery
// encountering an existing reservation is eligible for receipt lookup only.
// No reset, automatic retry, raw event payload, SQL role switch or JWT context.
