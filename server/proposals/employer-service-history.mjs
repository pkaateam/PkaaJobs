// Read-only employer history. Access is restricted to the original requester
// AND a currently verified company owned by the authenticated employer.
// No payment, approval, cancellation or entitlement writes.
import {createVerifiedEmployerTransaction} from './verified-employer-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const plans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
const states=new Set(['quote_review','cancelled']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const after=(a,b)=>b.created_at<a.created_at||(b.created_at===a.created_at&&b.id<a.id);
export function createEmployerServiceHistory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 const transaction=createVerifiedEmployerTransaction({enabled,connect,verifyCredential,now});
 return async function list(credential,actorId,filter){
  if(enabled!==true)throw Error('Employer history unavailable');
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['companyId','status','requestId','cursor','limit'].includes(k)))throw Error('Invalid history filter');
  const {companyId,status=null,requestId=null,cursor=null,limit=25}=filter;
  if(!id(actorId)||!id(companyId)||(status!==null&&!states.has(status))||(requestId!==null&&!id(requestId))||!Number.isInteger(limit)||limit<1||limit>50||(cursor!==null&&(!id(cursor?.id)||!stamp(cursor?.created_at)))||(requestId!==null&&cursor!==null))throw Error('Invalid history filter');
  return transaction(credential,actorId,companyId,async db=>{
   const result=await db.query("select r.id,r.company_id,r.plan_id,r.price_revision,r.status,to_char(r.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at,p.amount::text,p.currency from private.business_service_requests r join public.companies c on c.id=r.company_id left join private.business_service_prices p on p.plan_id=r.plan_id and p.revision=r.price_revision where r.requested_by=$1::uuid and r.company_id=$2::uuid and c.owner_id=$1::uuid and c.verification_status='verified' and auth.uid()=$1::uuid and private.account_access_allowed() and ($3::text is null or r.status=$3) and ($4::uuid is null or r.id=$4) and ($5::timestamptz is null or (r.created_at,r.id)<($5,$6::uuid)) order by r.created_at desc,r.id desc limit $7",[actorId,companyId,status,requestId,cursor?.created_at??null,cursor?.id??null,limit+1]);
   const rows=result?.rows;
   if(!Array.isArray(rows)||rows.length>limit+1||(requestId!==null&&rows.length>1))throw Error('History result unconfirmed');
   const seen=new Set();
   for(let i=0;i<rows.length;i++){
    const r=rows[i];
    if(!id(r?.id)||seen.has(r.id)||r.company_id!==companyId||!plans.has(r.plan_id)||!states.has(r.status)||!stamp(r.created_at)||(status!==null&&r.status!==status)||(requestId!==null&&r.id!==requestId)||(i>0&&!after(rows[i-1],r))||(cursor&&!after(cursor,r)))throw Error('Invalid history row');
    if(r.plan_id==='free-employer'?r.price_revision!==null||r.amount!==null||r.currency!==null:!revision(r.price_revision)||!amount(r.amount)||!['USD','KHR'].includes(r.currency))throw Error('Historical price unconfirmed');
    seen.add(r.id);
   }
   const page=rows.slice(0,limit),last=page.at(-1);
   return {records:page.map(r=>({requestId:r.id,companyId:r.company_id,planId:r.plan_id,priceRevision:r.price_revision,status:r.status,createdAt:r.created_at,amount:r.amount,currency:r.currency})),nextCursor:rows.length>limit?{id:last.id,created_at:last.created_at}:null,paymentActionsEnabled:false};
  });
 };
}
