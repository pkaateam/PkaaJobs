// Founder-only recurring quotation review. Never creates a subscription or entitlement.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-weekly','sponsorship-monthly']);
const decisions=new Set(['eligible_for_review','defer','reject']);
export function createFounderSubscriptionReviewStore({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function decide(credential,actorId,input){
  if(enabled!==true||actorId!==founderId)throw Error('Subscription review unavailable');
  const keys=['eventId','requestId','companyId','planId','priceRevision','expectedAmount','expectedCurrency','expectedStatus','expectedPreviousEventId','decision','reason','confirmed'];
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||!keys.every(k=>Object.hasOwn(input,k))||input.confirmed!==true||!id(input.eventId)||!id(input.requestId)||!id(input.companyId)||!plans.has(input.planId)||!['quote_review','cancelled'].includes(input.expectedStatus)||input.expectedPreviousEventId!==null&&!id(input.expectedPreviousEventId)||input.eventId===input.expectedPreviousEventId||!decisions.has(input.decision)||typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.trim().length>500||/[\x00-\x1f\x7f]/.test(input.reason))throw Error('Invalid subscription review decision');
  const {eventId,requestId,companyId,planId,priceRevision,expectedAmount,expectedCurrency,expectedStatus,expectedPreviousEventId,decision}=input,reason=input.reason.trim();
  buildEmployerServiceCatalog({approvedPrices:[{planId,revision:priceRevision,amount:expectedAmount,currency:expectedCurrency}]});
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    // Lock company before plan, consistent with the employer quotation path.
    const company=await db.query('select id,owner_id,verification_status from public.companies where id=$1::uuid for update',[companyId]);
    const c=company?.rows?.[0];
    if(company?.rows?.length!==1||c.id!==companyId||!id(c.owner_id))throw Error('Company unconfirmed');
    const quote=await db.query('select id,company_id,requested_by,plan_id,price_revision,status from private.business_service_requests where id=$1::uuid and company_id=$2::uuid for update',[requestId,companyId]);
    const q=quote?.rows?.[0];
    if(quote?.rows?.length!==1||q.id!==requestId||q.company_id!==companyId||q.plan_id!==planId||q.price_revision!==priceRevision||q.status!==expectedStatus)throw Error('Quotation changed');
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['pkaajobs:business-price:'+planId]);
    const price=await db.query('select plan_id,revision,amount::text,currency from private.business_service_prices where plan_id=$1 and revision=$2 for share',[planId,priceRevision]);
    const p=price?.rows?.[0];
    if(price?.rows?.length!==1||p.plan_id!==planId||p.revision!==priceRevision||p.amount!==expectedAmount||p.currency!==expectedCurrency)throw Error('Quotation price changed');
    if(decision==='eligible_for_review'){
     if(q.status!=='quote_review'||c.verification_status!=='verified'||q.requested_by!==c.owner_id)throw Error('Quotation not eligible');
     const role=await db.query("select user_id from public.user_roles where user_id=$1::uuid and role='employer' for share",[c.owner_id]);
     if(role?.rows?.length!==1||role.rows[0].user_id!==c.owner_id)throw Error('Employer role unavailable');
     const head=await db.query('select e.revision,e.decision from private.business_price_publication_heads h join private.business_price_publication_events e on e.plan_id=h.plan_id and e.event_id=h.event_id where h.plan_id=$1',[planId]);
     if(head?.rows?.length!==1||head.rows[0].revision!==priceRevision||head.rows[0].decision!=='publish')throw Error('Quotation price no longer selected');
    }
    const heads=await db.query('select e.event_id,e.decision from private.business_subscription_review_events e where e.request_id=$1::uuid and not exists(select 1 from private.business_subscription_review_events n where n.request_id=e.request_id and n.previous_event_id=e.event_id)',[requestId]);
    if(!Array.isArray(heads?.rows)||heads.rows.length>1)throw Error('Review history unconfirmed');
    const previous=heads.rows[0]??null;
    if(previous&&(!id(previous.event_id)||!decisions.has(previous.decision))||(previous?.event_id??null)!==expectedPreviousEventId)throw Error('Review decision changed');
    const stored=await db.query('insert into private.business_subscription_review_events(event_id,request_id,company_id,plan_id,price_revision,actor_id,previous_event_id,decision,reason) values($1::uuid,$2::uuid,$3::uuid,$4,$5,$6::uuid,$7::uuid,$8,$9) returning event_id,request_id,company_id,plan_id,price_revision,actor_id,previous_event_id,decision,reason',[eventId,requestId,companyId,planId,priceRevision,actorId,expectedPreviousEventId,decision,reason]);
    const e=stored?.rows?.[0];
    if(stored?.rows?.length!==1||e.event_id!==eventId||e.request_id!==requestId||e.company_id!==companyId||e.plan_id!==planId||e.price_revision!==priceRevision||e.actor_id!==actorId||e.previous_event_id!==expectedPreviousEventId||e.decision!==decision||e.reason!==reason)throw Error('Subscription review unconfirmed');
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==founderId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Founder authorization changed');
    return {eventId,requestId,companyId,planId,priceRevision,previousEventId:expectedPreviousEventId,decision,recorded:true,subscriptionCreated:false,paymentCollected:false,entitlementGranted:false,autoRenewalEnabled:false,activationEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
