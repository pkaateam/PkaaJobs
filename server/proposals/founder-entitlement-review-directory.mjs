// Founder-only historical audit. Targets may have been removed since review.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const rev=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const plans=Object.freeze({'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'});
const decisions=new Set(['eligible_for_further_review','defer','reject']);
const after=(a,b)=>b.created_at<a.created_at||b.created_at===a.created_at&&b.event_id<a.event_id;
const nullableId=v=>v===null||id(v);
export function createFounderEntitlementReviewDirectory({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function list(credential,actorId,filter){
  if(enabled!==true||actorId!==founderId)throw Error('Entitlement history unavailable');
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['companyId','requestId','targetKind','targetId','eventId','cursor','limit'].includes(k)))throw Error('Invalid history filter');
  const {companyId,requestId,targetKind,targetId,eventId=null,cursor=null,limit=25}=filter;
  if(![companyId,requestId,targetId].every(id)||!['job','advertisement'].includes(targetKind)||!nullableId(eventId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!Object.hasOwn(cursor,'event_id')||!Object.hasOwn(cursor,'created_at')||!id(cursor.event_id)||!stamp(cursor.created_at))||eventId!==null&&cursor!==null)throw Error('Invalid history filter');
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    // Share locks serialize the historical snapshot with founder review writes.
    const c=await db.query('select id from public.companies where id=$1::uuid for share',[companyId]);
    if(c?.rows?.length!==1||c.rows[0].id!==companyId)throw Error('Company unavailable');
    const q=await db.query('select id,company_id,plan_id,price_revision from private.business_service_requests where id=$1::uuid and company_id=$2::uuid for share',[requestId,companyId]);
    const quote=q?.rows?.[0];
    if(q?.rows?.length!==1||quote.id!==requestId||quote.company_id!==companyId||!Object.hasOwn(plans,quote.plan_id)||plans[quote.plan_id]!==targetKind||!rev(quote.price_revision))throw Error('Quotation scope unavailable');
    const projection="e.event_id,e.request_id,e.company_id,e.plan_id,e.price_revision,e.target_kind,e.target_id,e.publication_event_id,e.subscription_review_event_id,e.previous_event_id,e.decision,e.reason,e.evidence_fingerprint,to_char(e.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at";
    const scope=[requestId,companyId,targetKind,targetId];
    const where=' from private.business_entitlement_review_events e where e.request_id=$1::uuid and e.company_id=$2::uuid and e.target_kind=$3 and e.target_id=$4::uuid';
    const head=await db.query('select '+projection+where+' and not exists(select 1 from private.business_entitlement_review_events n where n.request_id=e.request_id and n.target_kind=e.target_kind and n.target_id=e.target_id and n.previous_event_id=e.event_id)',scope);
    const history=await db.query('select '+projection+where+' and ($5::uuid is null or e.event_id=$5) and ($6::timestamptz is null or (e.created_at,e.event_id)<($6,$7::uuid)) order by e.created_at desc,e.event_id desc limit $8',[...scope,eventId,cursor?.created_at??null,cursor?.event_id??null,limit+1]);
    const rows=history?.rows;
    if(!Array.isArray(head?.rows)||head.rows.length>1||!Array.isArray(rows)||rows.length>limit+1||eventId!==null&&rows.length>1||!head.rows.length&&rows.length)throw Error('History snapshot unavailable');
    const validate=r=>{
     if(!r||r.request_id!==requestId||r.company_id!==companyId||r.plan_id!==quote.plan_id||r.price_revision!==quote.price_revision||r.target_kind!==targetKind||r.target_id!==targetId||!id(r.event_id)||!nullableId(r.previous_event_id)||r.previous_event_id===r.event_id||!nullableId(r.publication_event_id)||!nullableId(r.subscription_review_event_id)||!decisions.has(r.decision)||typeof r.reason!=='string'||r.reason.trim().length<10||r.reason.trim().length>500||/[\x00-\x1f\x7f]/.test(r.reason)||!hash(r.evidence_fingerprint)||!stamp(r.created_at)||r.plan_id==='featured-single'&&r.subscription_review_event_id!==null||r.decision==='eligible_for_further_review'&&(r.publication_event_id===null||r.plan_id!=='featured-single'&&r.subscription_review_event_id===null))throw Error('Invalid audit event');
    };
    const current=head.rows[0]??null;if(current)validate(current);
    const seen=new Set();for(let i=0;i<rows.length;i++){const r=rows[i];validate(r);if(seen.has(r.event_id)||eventId!==null&&r.event_id!==eventId||i>0&&!after(rows[i-1],r)||cursor&&!after(cursor,r))throw Error('Invalid audit order');seen.add(r.event_id);}
    const project=r=>({eventId:r.event_id,requestId:r.request_id,companyId:r.company_id,planId:r.plan_id,priceRevision:r.price_revision,targetKind:r.target_kind,targetId:r.target_id,publicationEventId:r.publication_event_id,subscriptionReviewEventId:r.subscription_review_event_id,previousEventId:r.previous_event_id,decision:r.decision,reason:r.reason,evidenceFingerprint:r.evidence_fingerprint,createdAt:r.created_at});
    if(current){const match=rows.find(r=>r.event_id===current.event_id);if(match&&JSON.stringify(project(match))!==JSON.stringify(project(current))||eventId===current.event_id&&!match||eventId===null&&cursor===null&&!rows.length)throw Error('Inconsistent audit snapshot');}
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==founderId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Founder authorization changed');
    const page=rows.slice(0,limit),last=page.at(-1);
    return {companyId,requestId,targetKind,targetId,current:current?project(current):null,records:page.map(project),nextCursor:rows.length>limit?{event_id:last.event_id,created_at:last.created_at}:null,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false};
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
