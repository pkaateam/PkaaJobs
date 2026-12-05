// Employer-owned historical entitlement review status, not current eligibility.
import {createVerifiedEmployerTransaction} from './verified-employer-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const rev=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const plans=Object.freeze({'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'});
const decisions=Object.freeze({eligible_for_further_review:'further_review_required',defer:'review_deferred',reject:'review_rejected'});
const one=r=>{if(r?.rows?.length!==1)throw Error('Review evidence unavailable');return r.rows[0];};
export function createEmployerEntitlementReview({enabled=false,connect,verifyCredential,now=Date.now}={}){
 const run=createVerifiedEmployerTransaction({enabled,connect,verifyCredential,now});
 return async function read(credential,actorId,input){
  const keys=['companyId','requestId','targetKind','targetId'];
  if(enabled!==true||!id(actorId)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||!keys.every(k=>Object.hasOwn(input,k))||![input.companyId,input.requestId,input.targetId].every(id)||!['job','advertisement'].includes(input.targetKind))throw Error('Entitlement review unavailable');
  const {companyId,requestId,targetKind,targetId}=input;
  return run(credential,actorId,companyId,async db=>{
   const q=one(await db.query('select r.id,r.company_id,r.requested_by,r.plan_id,r.price_revision,r.status,p.amount::text,p.currency from private.business_service_requests r join private.business_service_prices p on p.plan_id=r.plan_id and p.revision=r.price_revision where r.id=$1::uuid and r.company_id=$2::uuid and r.requested_by=$3::uuid and auth.uid()=$3::uuid and private.account_access_allowed() for share of r,p',[requestId,companyId,actorId]));
   if(q.id!==requestId||q.company_id!==companyId||q.requested_by!==actorId||!Object.hasOwn(plans,q.plan_id)||plans[q.plan_id]!==targetKind||!rev(q.price_revision)||!amount(q.amount)||!['USD','KHR'].includes(q.currency)||!['quote_review','cancelled'].includes(q.status))throw Error('Quote scope unavailable');
   const t=one(await db.query(targetKind==='job'?'select id,company_id from public.jobs where id=$1::uuid and company_id=$2::uuid for share':'select id,company_id from public.advertisements where id=$1::uuid and company_id=$2::uuid for share',[targetId,companyId]));
   if(t.id!==targetId||t.company_id!==companyId)throw Error('Target unavailable');
   // Never expose founder identity, reason, internal evidence or audit fingerprint.
   const response=await db.query("select e.event_id,e.request_id,e.company_id,e.plan_id,e.price_revision,e.target_kind,e.target_id,e.decision,to_char(e.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from private.business_entitlement_review_events e where e.request_id=$1::uuid and e.company_id=$2::uuid and e.target_kind=$3 and e.target_id=$4::uuid and not exists(select 1 from private.business_entitlement_review_events n where n.request_id=e.request_id and n.target_kind=e.target_kind and n.target_id=e.target_id and n.previous_event_id=e.event_id)",[requestId,companyId,targetKind,targetId]);
   if(!Array.isArray(response?.rows)||response.rows.length>1)throw Error('Review status unconfirmed');
   const e=response.rows[0]??null;
   if(e&&(!id(e.event_id)||e.request_id!==requestId||e.company_id!==companyId||e.plan_id!==q.plan_id||e.price_revision!==q.price_revision||e.target_kind!==targetKind||e.target_id!==targetId||!Object.hasOwn(decisions,e.decision)||!stamp(e.created_at)))throw Error('Review status unconfirmed');
   return Object.freeze({companyId,requestId,targetKind,targetId,planId:q.plan_id,quotedPrice:Object.freeze({revision:q.price_revision,amount:q.amount,currency:q.currency}),quoteStatus:q.status,reviewStatus:q.status==='cancelled'?'quotation_cancelled':e?decisions[e.decision]:'not_reviewed',lastReviewedAt:e?.created_at??null,historicalReviewOnly:true,currentEligibilityVerified:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,startsAt:null,expiresAt:null});
  });
 };
}
