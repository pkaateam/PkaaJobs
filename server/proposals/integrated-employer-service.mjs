// Composition root for employer service requests. No payment or activation.
// Configuration is an explicitly selected server-side price revision set,
// never inferred from the newest historical row or the browser's input.
import {createVerifiedEmployerTransaction} from './verified-employer-transaction.mjs';
import {createEmployerServiceStore} from './employer-service-store.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
import {reviewEmployerSubscription} from './employer-subscription-review.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
function employerPricingContext({enabled=false,connect,verifyCredential,now=Date.now,commercialEnabled=false,approvedRevisions=[],usePublicationDecisions=false}={}){
 if(!Array.isArray(approvedRevisions)||approvedRevisions.length>3)throw Error('Invalid price selection');
 if(typeof usePublicationDecisions!=='boolean'||usePublicationDecisions&&approvedRevisions.length)throw Error('Choose one trusted price source');
 const seen=new Set(),selection=approvedRevisions.map(row=>{
  if(!plans.has(row?.planId)||seen.has(row.planId)||typeof row.revision!=='string'||!/^[a-zA-Z0-9._-]{1,64}$/.test(row.revision))throw Error('Invalid price selection');
  seen.add(row.planId);return Object.freeze({planId:row.planId,revision:row.revision});
 });
 const runEmployerTransaction=createVerifiedEmployerTransaction({enabled,connect,verifyCredential,now});
 const loadConfiguration=async db=>{
  const approvedPrices=[];
  if(commercialEnabled===true&&usePublicationDecisions===true){
   // Acquire all locks in a stable order and retain them until quote commit.
   // A withdrawal cannot race a quote that uses the withdrawn revision.
   for(const planId of plans)await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['pkaajobs:business-price:'+planId]);
   for(const planId of plans){
    const result=await db.query('select h.plan_id,e.revision,e.decision,p.amount::text,p.currency from private.business_price_publication_heads h join private.business_price_publication_events e on e.plan_id=h.plan_id and e.event_id=h.event_id join private.business_service_prices p on p.plan_id=e.plan_id and p.revision=e.revision where h.plan_id=$1',[planId]);
    const rows=result?.rows;
    if(!Array.isArray(rows)||rows.length>1)throw Error('Publication selection unavailable');
    if(!rows.length)continue;
    const row=rows[0];
    if(row.plan_id!==planId||!['publish','withdraw'].includes(row.decision))throw Error('Publication selection invalid');
    const selected={planId,revision:row.revision,amount:row.amount,currency:row.currency};
    buildEmployerServiceCatalog({approvedPrices:[selected]});
    if(row.decision==='publish')approvedPrices.push(selected);
   }
  }else if(commercialEnabled===true){
   for(const selected of selection){
    const response=await db.query('select plan_id,revision,amount::text,currency from private.business_service_prices where plan_id=$1 and revision=$2 for share',[selected.planId,selected.revision]);
    const row=response?.rows?.[0];
    if(response?.rows?.length!==1||row.plan_id!==selected.planId||row.revision!==selected.revision)throw Error('Selected price unavailable');
    approvedPrices.push({planId:row.plan_id,revision:row.revision,amount:row.amount,currency:row.currency});
   }
  }
  const configuration={approvedPrices,commercialEnabled:commercialEnabled===true};
  buildEmployerServiceCatalog(configuration);return configuration;
 };
 return {enabled,runEmployerTransaction,loadConfiguration};
}
export function createIntegratedEmployerService(options={}){
 return createEmployerServiceStore(employerPricingContext(options));
}
// Read-only company-scoped catalog shares the exact approved revisions and
// authorization transaction with the quotation writer. No payment actions.
export function createIntegratedEmployerCatalog(options={}){
 const {enabled,runEmployerTransaction,loadConfiguration}=employerPricingContext(options);
 return async function readCatalog(credential,actorId,companyId){
  if(enabled!==true)throw Error('Employer catalog unavailable');
  return runEmployerTransaction(credential,actorId,companyId,async db=>{
   const configuration=await loadConfiguration(db);
   return {companyId,plans:buildEmployerServiceCatalog(configuration).map(plan=>({
    id:plan.id,kind:plan.kind,label:plan.label,days:plan.days,status:plan.status,
    price:plan.status==='unavailable'?null:plan.price,
    checkoutEnabled:false,automaticActivation:false
   })),paymentActionsEnabled:false};
  });
 };
}

// Read a recurring quote and current trusted catalog in one verified transaction.
// This is a readiness snapshot only, not a subscription or entitlement operation.
export function createIntegratedEmployerSubscriptionReview(options={}){
 const {enabled,runEmployerTransaction,loadConfiguration}=employerPricingContext(options);
 return async function review(credential,actorId,input){
  if(enabled!==true||!uuid(actorId)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==2||!Object.hasOwn(input,'companyId')||!Object.hasOwn(input,'requestId')||!uuid(input.companyId)||!uuid(input.requestId))throw Error('Subscription review unavailable');
  const {companyId,requestId}=input;
  return runEmployerTransaction(credential,actorId,companyId,async db=>{
   const result=await db.query("select r.id,r.company_id,r.requested_by,r.plan_id,r.price_revision,r.status,p.amount::text,p.currency from private.business_service_requests r join private.business_service_prices p on p.plan_id=r.plan_id and p.revision=r.price_revision where r.id=$1::uuid and r.company_id=$2::uuid and r.requested_by=$3::uuid and auth.uid()=$3::uuid and private.account_access_allowed() for share of r,p",[requestId,companyId,actorId]);
   const row=result?.rows?.[0];
   if(result?.rows?.length!==1||row.id!==requestId||row.company_id!==companyId||row.requested_by!==actorId)throw Error('Recurring quote unavailable');
   const configuration=await loadConfiguration(db);
   const catalog={companyId,paymentActionsEnabled:false,plans:buildEmployerServiceCatalog(configuration).map(plan=>({...plan,price:plan.status==='unavailable'?null:plan.price}))};
   return reviewEmployerSubscription({verifiedEmployer:true,actorId,company:{id:companyId,ownerId:actorId,approved:true},quote:{requestId,companyId,planId:row.plan_id,priceRevision:row.price_revision,status:row.status,amount:row.amount,currency:row.currency},catalog});
  });
 };
}
