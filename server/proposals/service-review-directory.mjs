// Review-only administrator directory. No payment or subscription mutations.
// The caller must provide a dedicated server-side connection and trusted verifier.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const isId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const states=new Set(['quote_review','cancelled']);
const plans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const after=(a,b)=>b.created_at<a.created_at||(b.created_at===a.created_at&&b.id<a.id);
export function createServiceReviewDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(fn=>typeof fn!=='function'))throw Error('Trusted service directory dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function list(credential,actorId,filter={}){
  if(enabled!==true)throw Error('Service review directory unavailable');
  const {status=null,companyId=null,cursor=null,limit=25}=filter;
  if(!isId(actorId)||status!==null&&!states.has(status)||companyId!==null&&!isId(companyId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!isId(cursor.id)||!stamp(cursor.created_at)))throw Error('Invalid service directory filter');
  const client=await connect();
  let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    const response=await db.query("select r.id,r.company_id,r.plan_id,r.price_revision,r.status,to_char(r.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at,p.amount::text,p.currency from private.business_service_requests r left join private.business_service_prices p on p.plan_id=r.plan_id and p.revision=r.price_revision where ($1::text is null or r.status=$1) and ($2::uuid is null or r.company_id=$2) and ($3::timestamptz is null or (r.created_at,r.id)<($3,$4::uuid)) order by r.created_at desc,r.id desc limit $5",[status,companyId,cursor?.created_at??null,cursor?.id??null,limit+1]);
    const rows=response?.rows;
    if(!Array.isArray(rows)||rows.length>limit+1)throw Error('Directory result unconfirmed');
    const seen=new Set();
    for(let i=0;i<rows.length;i++){
     const r=rows[i];
     if(!isId(r?.id)||seen.has(r.id)||!isId(r.company_id)||!plans.has(r.plan_id)||!states.has(r.status)||!stamp(r.created_at)||status!==null&&r.status!==status||companyId!==null&&r.company_id!==companyId||(i>0&&!after(rows[i-1],r))||(cursor&&!after(cursor,r)))throw Error('Invalid service directory row');
     if(r.plan_id==='free-employer'?r.price_revision!==null||r.amount!==null||r.currency!==null:!revision(r.price_revision)||!amount(r.amount)||!['USD','KHR'].includes(r.currency))throw Error('Unconfirmed quote price');
     seen.add(r.id);
    }
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    const page=rows.slice(0,limit),last=page.at(-1);
    return {records:page.map(r=>({requestId:r.id,companyId:r.company_id,planId:r.plan_id,priceRevision:r.price_revision,status:r.status,createdAt:r.created_at,amount:r.amount,currency:r.currency})),nextCursor:rows.length>limit?{id:last.id,created_at:last.created_at}:null,paymentActionsEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
