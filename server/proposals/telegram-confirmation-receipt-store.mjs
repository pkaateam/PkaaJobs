// REVIEW ONLY. No connection credentials, runtime grants, or live route.
// Historical receipt lookup never issues a proof or authorizes a retry.
import {guardTelegramConfirmationReceiptConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const unavailable=()=>Object.freeze({status:'unavailable'});
function createReceiptStore(preparation,{enabled=false,connect,expectedLogin,verifySession}={}){
 const referenceKey=preparation?'attemptId':'challengeId';
 const recorded=preparation?'preparation-recorded':'confirmation-recorded';
 const fields=['status',referenceKey,'historicalOnly','retryAuthorized','accountChangeConfirmed'];
 const statement=preparation?'select private.telegram_read_preparation_attempt($1::uuid,$2::text,$3::uuid) as receipt':'select private.telegram_read_confirmation_receipt($1::uuid,$2::text,$3::uuid) as receipt';
 const checkout=guardTelegramConfirmationReceiptConnection({enabled,connect,expectedLogin});
 return async function lookup(input,credential){
  if(enabled!==true||typeof verifySession!=='function')return unavailable();
  let client,started=false,closed=false,answer=unavailable();
  try{
   if(!input||typeof input!=='object'||Array.isArray(input)||Reflect.ownKeys(input).length!==1||!Object.hasOwn(input,referenceKey)||
    typeof credential!=='string'||credential.length<20||credential.length>8192)return answer;
   const reference=input[referenceKey];
   if(!uuid(reference))return answer;
   const actor=await verifySession(credential);
   if(actor?.verified!==true||actor.active!==true||!uuid(actor.userId)||!uuid(actor.sessionId)||!['candidate','employer'].includes(actor.role))return answer;
   const scope=Object.freeze({userId:actor.userId,sessionId:actor.sessionId,role:actor.role});
   const same=a=>a?.verified===true&&a.active===true&&a.userId===scope.userId&&a.sessionId===scope.sessionId&&a.role===scope.role;
   client=await checkout();
   // The session guard takes a row lock; PostgreSQL READ ONLY transactions
   // prohibit that lock. Use the dedicated read capability and always roll back.
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:scope.userId,session_id:scope.sessionId,role:'authenticated',is_anonymous:false}),scope.userId,'authenticated']);
   if(!same(await verifySession(credential)))throw Error('Session unavailable');
   const r=await client.query(statement,[scope.sessionId,scope.role,reference]);
   const v=r?.rows?.[0]?.receipt;
   if(r?.rows?.length!==1||!v||typeof v!=='object'||Array.isArray(v))throw Error('Receipt unavailable');
   if(v.status==='unavailable'&&Reflect.ownKeys(v).length===1)answer=unavailable();
   else{
    if(Reflect.ownKeys(v).length!==fields.length||fields.some(k=>!Object.hasOwn(v,k))||
     ![recorded,'unconfirmed'].includes(v.status)||v[referenceKey]!==reference||
     v.historicalOnly!==true||v.retryAuthorized!==false||v.accountChangeConfirmed!==false)throw Error('Invalid receipt');
    answer=Object.freeze({status:v.status,[referenceKey]:reference,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
   }
   if(!same(await verifySession(credential)))throw Error('Session unavailable');
   if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Transaction closure unconfirmed');
   started=false;closed=true;
   if(!same(await verifySession(credential)))answer=unavailable();
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=unavailable();
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=unavailable();}}
  }
  return answer;
 };
}
// Fixed server-side factories. Request input cannot select a SQL routine.
export const createTelegramConfirmationReceiptStore=options=>createReceiptStore(false,options);
export const createTelegramPreparationReceiptStore=options=>createReceiptStore(true,options);
// No commit, raw credential SQL parameters, mutable response fields or retries.
// Runtime privilege and provider-issued session acceptance are mandatory gates.
