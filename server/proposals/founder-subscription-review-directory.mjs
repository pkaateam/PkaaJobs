// Founder-only subscription review snapshot. Read-only; no entitlement or billing state.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-weekly','sponsorship-monthly']);
const decisions=new Set(['eligible_for_review','defer','reject']);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const after=(a,b)=>b.created_at<a.created_at||b.created_at===a.created_at&&b.event_id<a.event_id;
export function createFounderSubscriptionReviewDirectory({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function list(credential,actorId,filter){
  if(enabled!==true||actorId!==founderId)throw Error('Subscription review unavailable');
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['requestId','companyId','eventId','cursor','limit'].includes(k)))throw Error('Invalid subscription filter');
  const {requestId,companyId,eventId=null,cursor=null,limit=25}=filter;
  if(!id(requestId)||!id(companyId)||eventId!==null&&!id(eventId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!id(cursor.event_id)||!stamp(cursor.created_at))||eventId!==null&&cursor!==null)throw Error('Invalid subscription filter');
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    const company=await db.query('select id,verification_status from public.companies where id=$1::uuid for share',[companyId]);
    if(company?.rows?.length!==1||company.rows[0].id!==companyId)throw Error('Company unavailable');
    const quote=await db.query('select id,company_id,plan_id,price_revision,status from private.business_service_requests where id=$1::uuid and company_id=$2::uuid for share',[requestId,companyId]);
    const q=quote?.rows?.[0];
    if(quote?.rows?.length!==1||q.id!==requestId||q.company_id!==companyId||!plans.has(q.plan_id)||!['quote_review','cancelled'].includes(q.status))throw Error('Recurring quotation unavailable');
    const price=await db.query('select plan_id,revision,amount::text,currency from private.business_service_prices where plan_id=$1 and revision=$2 for share',[q.plan_id,q.price_revision]);
    const p=price?.rows?.[0];
    if(price?.rows?.length!==1||p.plan_id!==q.plan_id||p.revision!==q.price_revision)throw Error('Quote price unavailable');
    buildEmployerServiceCatalog({approvedPrices:[{planId:p.plan_id,revision:p.revision,amount:p.amount,currency:p.currency}]});
    const projection="e.event_id,e.request_id,e.company_id,e.plan_id,e.price_revision,e.previous_event_id,e.decision,e.reason,to_char(e.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at";
    const head=await db.query('select '+projection+' from private.business_subscription_review_events e where e.request_id=$1::uuid and not exists(select 1 from private.business_subscription_review_events n where n.request_id=e.request_id and n.previous_event_id=e.event_id)',[requestId]);
    const history=await db.query('select '+projection+' from private.business_subscription_review_events e where e.request_id=$1::uuid and ($2::uuid is null or e.event_id=$2) and ($3::timestamptz is null or (e.created_at,e.event_id)<($3,$4::uuid)) order by e.created_at desc,e.event_id desc limit $5',[requestId,eventId,cursor?.created_at??null,cursor?.event_id??null,limit+1]);
    const rows=history?.rows;
    if(!Array.isArray(head?.rows)||head.rows.length>1||!Array.isArray(rows)||rows.length>limit+1||eventId!==null&&rows.length>1||!head.rows.length&&rows.length)throw Error('Review snapshot unavailable');
    const validate=r=>{if(!r||r.request_id!==requestId||r.company_id!==companyId||r.plan_id!==q.plan_id||r.price_revision!==q.price_revision||!id(r.event_id)||r.previous_event_id!==null&&!id(r.previous_event_id)||r.previous_event_id===r.event_id||!decisions.has(r.decision)||typeof r.reason!=='string'||r.reason.trim().length<10||r.reason.trim().length>500||/[\x00-\x1f\x7f]/.test(r.reason)||!stamp(r.created_at))throw Error('Invalid review event');};
    const current=head.rows[0]??null;if(current)validate(current);
    const seen=new Set();
    for(let i=0;i<rows.length;i++){const r=rows[i];validate(r);if(seen.has(r.event_id)||eventId!==null&&r.event_id!==eventId||i>0&&!after(rows[i-1],r)||cursor&&!after(cursor,r))throw Error('Invalid review history');seen.add(r.event_id);}
    if(current){const match=rows.find(r=>r.event_id===current.event_id);if(match&&['request_id','company_id','plan_id','price_revision','previous_event_id','decision','reason','created_at'].some(k=>match[k]!==current[k])||eventId===current.event_id&&!match||eventId===null&&cursor===null&&!rows.length)throw Error('Review history inconsistent');}
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==founderId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Founder authorization changed');
    const project=r=>({eventId:r.event_id,requestId:r.request_id,companyId:r.company_id,planId:r.plan_id,priceRevision:r.price_revision,previousEventId:r.previous_event_id,decision:r.decision,reason:r.reason,createdAt:r.created_at});
    const page=rows.slice(0,limit),last=page.at(-1);
    return {quote:{requestId,companyId,planId:q.plan_id,priceRevision:p.revision,amount:p.amount,currency:p.currency,status:q.status},current:current?project(current):null,records:page.map(project),nextCursor:rows.length>limit?{event_id:last.event_id,created_at:last.created_at}:null,subscriptionCreated:false,paymentCollected:false,entitlementGranted:false,autoRenewalEnabled:false,activationEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
