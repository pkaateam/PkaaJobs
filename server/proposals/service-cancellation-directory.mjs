// Read-only administrator cancellation directory. Reasons and actor identity
// are deliberately excluded from the ordinary directory projection.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const plans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
const after=(a,b)=>b.created_at<a.created_at||(b.created_at===a.created_at&&b.event_id<a.event_id);
export function createServiceCancellationDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(fn=>typeof fn!=='function'))throw Error('Trusted cancellation directory dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function list(credential,actorId,filter={}){
  if(enabled!==true)throw Error('Cancellation directory unavailable');
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['companyId','requestId','cursor','limit'].includes(k)))throw Error('Invalid cancellation filter');
  const {companyId=null,requestId=null,cursor=null,limit=25}=filter;
  if(!id(actorId)||companyId!==null&&!id(companyId)||requestId!==null&&!id(requestId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!id(cursor?.event_id)||!stamp(cursor?.created_at))||requestId!==null&&cursor!==null)throw Error('Invalid cancellation filter');
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    const response=await db.query("select e.event_id,e.request_id,r.company_id,r.plan_id,r.status,to_char(e.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from private.business_service_cancellations e join private.business_service_requests r on r.id=e.request_id where ($1::uuid is null or r.company_id=$1) and ($2::uuid is null or e.request_id=$2) and ($3::timestamptz is null or (e.created_at,e.event_id)<($3,$4::uuid)) order by e.created_at desc,e.event_id desc limit $5",[companyId,requestId,cursor?.created_at??null,cursor?.event_id??null,limit+1]);
    const rows=response?.rows;
    if(!Array.isArray(rows)||rows.length>limit+1||requestId!==null&&rows.length>1)throw Error('Cancellation directory unconfirmed');
    const events=new Set(),requests=new Set();
    for(let i=0;i<rows.length;i++){
     const r=rows[i];
     if(!id(r?.event_id)||events.has(r.event_id)||!id(r.request_id)||requests.has(r.request_id)||!id(r.company_id)||!plans.has(r.plan_id)||r.status!=='cancelled'||!stamp(r.created_at)||companyId!==null&&r.company_id!==companyId||requestId!==null&&r.request_id!==requestId||i>0&&!after(rows[i-1],r)||cursor&&!after(cursor,r))throw Error('Invalid cancellation audit row');
     events.add(r.event_id);requests.add(r.request_id);
    }
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    const page=rows.slice(0,limit),last=page.at(-1);
    return {records:page.map(r=>({eventId:r.event_id,requestId:r.request_id,companyId:r.company_id,planId:r.plan_id,status:'cancelled',createdAt:r.created_at})),nextCursor:rows.length>limit?{event_id:last.event_id,created_at:last.created_at}:null,paymentActionsEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
