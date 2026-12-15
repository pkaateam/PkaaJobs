// Private price revision directory. No public catalog publication, payment,
// entitlement or price mutation. Current admin role is required; this does
// not establish a separate founder-only authorization policy.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const after=(a,b)=>b.approved_at<a.approved_at||(b.approved_at===a.approved_at&&b.revision<a.revision);
export function createFounderPriceDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted pricing dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function list(credential,actorId,filter){
  if(enabled!==true)throw Error('Price revision directory unavailable');
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['planId','revision','cursor','limit'].includes(k)))throw Error('Invalid price filter');
  const {planId,revision:exact=null,cursor=null,limit=25}=filter;
  if(!id(actorId)||!plans.has(planId)||exact!==null&&!revision(exact)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!revision(cursor.revision)||!stamp(cursor.approved_at))||exact!==null&&cursor!==null)throw Error('Invalid price filter');
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    // ASCII revisions sorted using the C collation, consistent with JS.
    const response=await db.query("select plan_id,revision,currency,amount::text,to_char(approved_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as approved_at from private.business_service_prices where plan_id=$1 and ($2::text is null or revision=$2) and ($3::timestamptz is null or (approved_at,revision collate \"C\")<($3,$4::text collate \"C\")) order by approved_at desc,revision collate \"C\" desc limit $5",[planId,exact,cursor?.approved_at??null,cursor?.revision??null,limit+1]);
    const rows=response?.rows;
    if(!Array.isArray(rows)||rows.length>limit+1||exact!==null&&rows.length>1)throw Error('Price history unconfirmed');
    const seen=new Set();
    for(let i=0;i<rows.length;i++){
     const row=rows[i];
     if(row?.plan_id!==planId||!revision(row.revision)||seen.has(row.revision)||!stamp(row.approved_at)||exact!==null&&row.revision!==exact||i>0&&!after(rows[i-1],row)||cursor&&!after(cursor,row))throw Error('Invalid price history row');
     buildEmployerServiceCatalog({approvedPrices:[{planId,revision:row.revision,amount:row.amount,currency:row.currency}]});
     seen.add(row.revision);
    }
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    const page=rows.slice(0,limit),last=page.at(-1);
    return {records:page.map(r=>({planId:r.plan_id,revision:r.revision,amount:r.amount,currency:r.currency,approvedAt:r.approved_at})),nextCursor:rows.length>limit?{revision:last.revision,approved_at:last.approved_at}:null,paymentActionsEnabled:false,publicationActionsEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
