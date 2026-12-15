// Review-only financial history. No payment writes, raw evidence, or bank details.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const decisions=new Set(['acknowledged','investigate','request_evidence']);
const dispositions=new Set(['duplicate_reference','missing_statement','amount_or_currency_mismatch','refund_review','failure_review','settlement_pending','recorded_paid_match','settled_pending_review']);
const after=(a,b)=>b.created_at<a.created_at||(b.created_at===a.created_at&&b.request_id<a.request_id);
export function createFinancialAuditDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(fn=>typeof fn!=='function'))throw Error('Trusted audit directory dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function list(credential,actorId,filter={}){
  if(enabled!==true)throw Error('Financial audit directory unavailable');
  const {paymentId=null,decision=null,cursor=null,limit=25}=filter;
  if(!id(actorId)||paymentId!==null&&!id(paymentId)||decision!==null&&!decisions.has(decision)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!id(cursor.request_id)||!stamp(cursor.created_at)))throw Error('Invalid financial audit filter');
  const client=await connect();
  let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    const response=await db.query("select request_id,payment_id,decision,disposition,to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from private.business_financial_review_events where ($1::uuid is null or payment_id=$1) and ($2::text is null or decision=$2) and ($3::timestamptz is null or (created_at,request_id)<($3,$4::uuid)) order by created_at desc,request_id desc limit $5",[paymentId,decision,cursor?.created_at??null,cursor?.request_id??null,limit+1]);
    const rows=response?.rows;
    if(!Array.isArray(rows)||rows.length>limit+1)throw Error('Audit history unconfirmed');
    const seen=new Set();
    for(let i=0;i<rows.length;i++){
     const r=rows[i];
     if(!id(r?.request_id)||seen.has(r.request_id)||!id(r.payment_id)||!decisions.has(r.decision)||!dispositions.has(r.disposition)||r.decision==='acknowledged'&&r.disposition!=='recorded_paid_match'||!stamp(r.created_at)||paymentId!==null&&r.payment_id!==paymentId||decision!==null&&r.decision!==decision||i>0&&!after(rows[i-1],r)||cursor&&!after(cursor,r))throw Error('Invalid financial audit record');
     seen.add(r.request_id);
    }
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    const page=rows.slice(0,limit),last=page.at(-1);
    return {records:page.map(r=>({requestId:r.request_id,paymentId:r.payment_id,decision:r.decision,disposition:r.disposition,createdAt:r.created_at})),nextCursor:rows.length>limit?{request_id:last.request_id,created_at:last.created_at}:null,paymentActionsEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
