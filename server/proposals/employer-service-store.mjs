// Review-only employer service persistence. The transaction runner is a trusted
// server dependency: it must independently verify credentials and current session,
// establish auth.uid(), verify employer role, serialize the company and account
// authorization state, and commit or roll back before returning. Never expose raw SQL.
import {prepareEmployerServiceQuote} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
export function createEmployerServiceStore({enabled=false,runEmployerTransaction,loadConfiguration}={}){
 if(typeof runEmployerTransaction!=='function'||typeof loadConfiguration!=='function')throw Error('Trusted service storage dependencies required');
 return async function requestService(credential,actorId,request){
  if(enabled!==true)throw Error('Service persistence unavailable');
  if(typeof credential!=='string'||!credential||credential.length>16384||!id(actorId)||!id(request?.companyId)||!id(request?.requestId)||!plans.has(request?.planId))throw Error('Invalid service request');
  if(request.planId==='free-employer'?request.expectedRevision!==null:typeof request.expectedRevision!=='string'||!/^[a-zA-Z0-9._-]{1,64}$/.test(request.expectedRevision))throw Error('Invalid price revision');
  return runEmployerTransaction(credential,actorId,request.companyId,async db=>{
   const ownership=await db.query("select c.id,c.owner_id,c.verification_status from public.companies c where c.id=$1::uuid and c.owner_id=$2::uuid and c.verification_status='verified' and auth.uid()=$2::uuid and private.account_access_allowed() and exists(select 1 from public.user_roles r where r.user_id=$2::uuid and r.role='employer') for update of c",[request.companyId,actorId]);
   const company=ownership?.rows?.[0];
   if(ownership?.rows?.length!==1||company.id!==request.companyId||company.owner_id!==actorId||company.verification_status!=='verified')throw Error('Verified company ownership required');
   const configuration=await loadConfiguration(db);
   const quote=prepareEmployerServiceQuote({actorId,companyId:request.companyId,planId:request.planId,verifiedEmployer:true,verifiedCompany:{id:company.id,ownerId:company.owner_id,approved:true},configuration});
   if(quote.price.revision!==request.expectedRevision)throw Error('Price revision changed; refresh before retry');
   if(quote.price.revision!==null){
    const price=await db.query('select amount::text,currency from private.business_service_prices where plan_id=$1 and revision=$2 for share',[quote.planId,quote.price.revision]);
    if(price?.rows?.length!==1||price.rows[0].amount!==quote.price.amount||price.rows[0].currency!==quote.price.currency)throw Error('Approved price unconfirmed');
   }
   const stored=await db.query("insert into private.business_service_requests(id,company_id,requested_by,plan_id,price_revision,status) values($1::uuid,$2::uuid,$3::uuid,$4,$5,'quote_review') returning id,company_id,requested_by,plan_id,price_revision,status",[request.requestId,request.companyId,actorId,quote.planId,quote.price.revision]);
   const row=stored?.rows?.[0];
   if(stored?.rows?.length!==1||row.id!==request.requestId||row.company_id!==request.companyId||row.requested_by!==actorId||row.plan_id!==quote.planId||row.price_revision!==quote.price.revision||row.status!=='quote_review')throw Error('Service request not confirmed');
   return {requestId:row.id,companyId:row.company_id,planId:row.plan_id,price:quote.price,status:'quote_review',paymentCollected:false,entitlementGranted:false};
  });
 };
}
