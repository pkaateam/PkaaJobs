// Employer-owned quote cancellation, never a payment/refund/activation action.
// The verified transaction holds account, session, role and company locks.
import {createVerifiedEmployerTransaction} from './verified-employer-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
export function createEmployerServiceCancellation({enabled=false,connect,verifyCredential,now=Date.now}={}){
 const transaction=createVerifiedEmployerTransaction({enabled,connect,verifyCredential,now});
 return async function cancel(credential,actorId,input){
  if(enabled!==true)throw Error('Cancellation unavailable');
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==4||!['companyId','requestId','eventId','reason'].every(k=>Object.hasOwn(input,k))||!id(actorId)||!id(input.companyId)||!id(input.requestId)||!id(input.eventId)||typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.length>500||/[\u0000-\u001f\u007f-\u009f]/u.test(input.reason))throw Error('Invalid cancellation request');
  const {companyId,requestId,eventId}=input,reason=input.reason.trim();
  return transaction(credential,actorId,companyId,async db=>{
   const owned=await db.query("select id,company_id,requested_by,status from private.business_service_requests where id=$1::uuid and company_id=$2::uuid and requested_by=$3::uuid and auth.uid()=$3::uuid and private.account_access_allowed() for update",[requestId,companyId,actorId]);
   const row=owned?.rows?.[0];
   if(owned?.rows?.length!==1||row.id!==requestId||row.company_id!==companyId||row.requested_by!==actorId||row.status!=='quote_review')throw Error('Pending request unavailable');
   const updated=await db.query("update private.business_service_requests set status='cancelled' where id=$1::uuid and company_id=$2::uuid and requested_by=$3::uuid and status='quote_review' returning id,company_id,requested_by,status",[requestId,companyId,actorId]);
   const changed=updated?.rows?.[0];
   if(updated?.rows?.length!==1||changed.id!==requestId||changed.company_id!==companyId||changed.requested_by!==actorId||changed.status!=='cancelled')throw Error('Cancellation unconfirmed');
   const audit=await db.query("insert into private.business_service_cancellations(request_id,event_id,actor_id,reason) values($1::uuid,$2::uuid,$3::uuid,$4) returning request_id,event_id,actor_id,to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at",[requestId,eventId,actorId,reason]);
   const event=audit?.rows?.[0];
   if(audit?.rows?.length!==1||event.request_id!==requestId||event.event_id!==eventId||event.actor_id!==actorId||!stamp(event.created_at))throw Error('Cancellation audit unconfirmed');
   return {requestId,companyId,eventId,status:'cancelled',createdAt:event.created_at,paymentChanged:false,entitlementGranted:false};
  });
 };
}
