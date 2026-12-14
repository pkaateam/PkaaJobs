// REVIEW ONLY. Dedicated role-bound transaction store; no grants, pool or transport.
// A lost commit acknowledgment is never success and must not trigger retry.
import {guardTelegramUserNoticeConnection,guardTelegramFounderNoticeConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const kinds={user:['recruitment_submission','candidate_submission','recruitment_status','vacancy_review','vacancy_expiry'],founder:['ci_result','security_alert','infrastructure_alert','daily_report']};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const chat=v=>Number.isSafeInteger(v)&&v>0;
const unknown=()=>({status:'uncertain'});
export function createTelegramNotificationTransactionStore({enabled=false,role,connect,expectedLogin,founderId}={}){
 const valid=enabled===true&&typeof role==='string'&&Object.hasOwn(kinds,role)&&(role!=='founder'||chat(founderId));
 const checkout=(role==='founder'?guardTelegramFounderNoticeConnection:guardTelegramUserNoticeConnection)({enabled:valid,connect,expectedLogin});
 const sql=role==='founder'?{
  claim:'select private.telegram_founder_notice_claim($1::uuid,$2::bigint) as result',
  authorize:'select private.telegram_founder_notice_decide($1::uuid,$2::uuid,$3::bigint,$4::text,$5::text,$6::bigint) as result',
  complete:'select private.telegram_founder_notice_complete($1::uuid,$2::text) as result'
 }:{
  claim:'select private.telegram_user_notice_claim($1::uuid) as result',
  authorize:'select private.telegram_user_notice_decide($1::uuid,$2::uuid,$3::bigint,$4::text,$5::text) as result',
  complete:'select private.telegram_user_notice_complete($1::uuid,$2::text) as result'
 };
 const deliveryFields=['receiptId','eventId','role','chatId','kind','locale'];
 const bound=v=>uuid(v.receiptId)&&uuid(v.eventId)&&v.role===role&&chat(v.chatId)&&kinds[role].includes(v.kind)&&['en','km','zh'].includes(v.locale)&&(role!=='founder'||(v.chatId===founderId&&v.locale==='en'));
 async function transaction(statement,params,validate){
  let client,started=false,commitAttempted=false,committed=false,result=unknown();
  try{
   client=await checkout();
   started=true;await client.query('begin');
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   const response=await client.query(statement,params);
   if(response?.rows?.length!==1||!Object.hasOwn(response.rows[0]??{},'result'))throw Error('Invalid notification result');
   const answer=validate(response.rows[0].result);
   commitAttempted=true;
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   committed=true;started=false;result=answer;
  }catch{
   if(started&&!commitAttempted){try{await client.query('rollback');}catch{}}
  }finally{
   if(client){try{await client.release(!committed);}catch{result=unknown();}}
  }
  return result;
 }
 return Object.freeze({
  async claimAtomic(input){
   if(!valid||!exact(input,['eventId','role'])||input.role!==role||!uuid(input.eventId))return unknown();
   const eventId=input.eventId;
   return transaction(sql.claim,[eventId,...(role==='founder'?[founderId]:[])],v=>{
    if(exact(v,['status'])&&v.status==='skipped')return {status:'skipped'};
    if(!exact(v,['status','authorized',...deliveryFields])||v.status!=='claimed'||v.authorized!==true||v.eventId!==eventId||!bound(v))throw Error('Invalid claim');
    return Object.freeze({...v});
   });
  },
  async authorizeDeliveryAtomic(input){
   if(!valid||!exact(input,deliveryFields)||!bound(input))return unknown();
   const scope=Object.freeze({...input});
   return transaction(sql.authorize,[scope.receiptId,scope.eventId,scope.chatId,scope.kind,scope.locale,...(role==='founder'?[founderId]:[])],v=>{
    if(!v||v.receiptId!==scope.receiptId||v.eventId!==scope.eventId||v.role!==role)throw Error('Invalid decision');
    if(exact(v,['status','receiptId','eventId','role'])&&['not_sent','uncertain'].includes(v.status))return Object.freeze({...v});
    if(!exact(v,['status','authorized',...deliveryFields])||v.status!=='authorized'||v.authorized!==true||deliveryFields.some(k=>v[k]!==scope[k]))throw Error('Invalid authorization');
    return Object.freeze({...v});
   });
  },
  async completeAtomic(input){
   if(!valid||!exact(input,['receiptId','role','outcome'])||input.role!==role||!uuid(input.receiptId)||!['delivered','not_sent','uncertain'].includes(input.outcome))return false;
   return (await transaction(sql.complete,[input.receiptId,input.outcome],v=>{if(typeof v!=='boolean')throw Error('Invalid completion');return v;}))===true;
  }
 });
}
// Runtime grants, trusted event provenance, founder configuration and real
// restricted connection acceptance remain independent release gates.
