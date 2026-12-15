// Founder-only promotion review API. Neither endpoint grants or activates rights.
import {createFounderEntitlementReviewStore} from './founder-entitlement-review-store.mjs';
import {createFounderEntitlementReviewDirectory} from './founder-entitlement-review-directory.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const inactive=v=>v&&['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'].every(k=>v[k]===false);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
async function readInput(request,write,history,lifecycle){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const v=JSON.parse(raw);
 if(history){
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['companyId','requestId','targetId','targetKind','eventId','cursor','limit'].includes(k))||![v.companyId,v.requestId,v.targetId].every(id)||!['job','advertisement'].includes(v.targetKind))throw Error('Invalid history scope');
  const {companyId,requestId,targetId,targetKind,eventId=null,cursor=null,limit=25}=v;
  if(eventId!==null&&!id(eventId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!Object.hasOwn(cursor,'event_id')||!Object.hasOwn(cursor,'created_at')||!id(cursor.event_id)||!stamp(cursor.created_at))||eventId!==null&&cursor!==null)throw Error('Invalid history filter');
  return {companyId,requestId,targetId,targetKind,eventId,cursor,limit};
 }
 const keys=['companyId','requestId','targetId','targetKind',...(write?['eventId','expectedPreviousEventId','expectedFingerprint','decision','reason','confirmed']:lifecycle?['noticeDays']:[])];
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||![v.companyId,v.requestId,v.targetId].every(id)||!['job','advertisement'].includes(v.targetKind))throw Error('Invalid scope');
 if(lifecycle&&(!Number.isInteger(v.noticeDays)||v.noticeDays<1||v.noticeDays>30))throw Error('Invalid review horizon');
 if(write&&(!id(v.eventId)||v.expectedPreviousEventId!==null&&!id(v.expectedPreviousEventId)||v.eventId===v.expectedPreviousEventId||!digest(v.expectedFingerprint)||!['eligible_for_further_review','defer','reject'].includes(v.decision)||v.confirmed!==true||typeof v.reason!=='string'||v.reason.trim().length<10||v.reason.trim().length>500||/[\x00-\x1f\x7f]/.test(v.reason)))throw Error('Invalid decision');
 return v;
}
export function createFounderEntitlementReviewHandler({enabled=false,allowInspect=false,allowDecision=false,allowHistory=false,allowLifecycle=false,origin,founderId,authorizeRequest,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||typeof authorizeRequest!=='function')throw Error('Trusted founder configuration required');
 const store=createFounderEntitlementReviewStore({enabled,founderId,connect,verifyCredential,now});
 const list=createFounderEntitlementReviewDirectory({enabled,founderId,connect,verifyCredential,now});
 return async request=>{
  const url=new URL(request.url),inspect=url.pathname==='/business-admin/entitlement-review-inspect',write=url.pathname==='/business-admin/entitlement-review-decision',history=url.pathname==='/business-admin/entitlement-review-history',lifecycle=url.pathname==='/business-admin/service-lifecycle-review';
  if(!inspect&&!write&&!history&&!lifecycle)return reply(404,{status:'not_found'});
  if(enabled!==true||inspect&&allowInspect!==true||write&&allowDecision!==true||history&&allowHistory!==true||lifecycle&&allowLifecycle!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(admission?.actorId!==founderId||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;try{data=await readInput(request,write,history,lifecycle);}catch{return reply(400,{status:'invalid_request'});}
  try{
   if(history){
    const page=await list(token,founderId,data);
    const matchesScope=v=>v&&['companyId','requestId','targetId','targetKind'].every(k=>v[k]===data[k]);
    if(!inactive(page)||!matchesScope(page)||!Array.isArray(page.records)||page.records.length>data.limit||page.records.some(r=>!matchesScope(r))||page.current!==null&&!matchesScope(page.current)||data.eventId!==null&&(page.records.length>1||page.nextCursor!==null||page.records.some(e=>e.eventId!==data.eventId)))throw Error('History unconfirmed');
    return reply(200,{status:'ok',page});
   }
   if(lifecycle){
    const r=await store.lifecycle(token,founderId,data);
    const plans={'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'};
    const blockers=['company_not_eligible','quotation_cancelled','price_not_current','target_not_approved','existing_promotion_requires_review','target_expired','subscription_review_required'];
    const date=v=>v===null||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
    if(!inactive(r)||['companyId','requestId','targetId','targetKind','noticeDays'].some(k=>r[k]!==data[k])||!Object.hasOwn(plans,r.planId)||plans[r.planId]!==data.targetKind||typeof r.priceRevision!=='string'||!/^[a-zA-Z0-9._-]{1,64}$/.test(r.priceRevision)||!['ended','scheduled','no_expiry_recorded','expiring_within_horizon','not_due'].includes(r.targetWindow)||!date(r.targetStartsAt)||!date(r.targetExpiresAt)||data.targetKind==='job'&&r.targetStartsAt!==null||r.targetStartsAt!==null&&r.targetExpiresAt!==null&&Date.parse(r.targetStartsAt)>=Date.parse(r.targetExpiresAt)||typeof r.targetExpiryReviewNeeded!=='boolean'||!['not_recurring','quotation_cancelled','current_review_blocked','founder_review_required','historical_review_rejected','historical_review_deferred','verified_service_period_required'].includes(r.renewalReview)||(r.planId==='featured-single')!==(r.renewalReview==='not_recurring')||r.latestReviewEventId!==null&&!id(r.latestReviewEventId)||(r.latestReviewEventId===null)!==(r.latestReviewDecision===null)||r.latestReviewDecision!==null&&!['eligible_for_further_review','defer','reject'].includes(r.latestReviewDecision)||!digest(r.currentEvidenceFingerprint)||!Array.isArray(r.currentBlockers)||new Set(r.currentBlockers).size!==r.currentBlockers.length||r.currentBlockers.some(b=>!blockers.includes(b))||['servicePeriodVerified','renewalAuthorized','renewalCreated','notificationSent'].some(k=>r[k]!==false)||r.startsAt!==null||r.expiresAt!==null)throw Error('Lifecycle review unconfirmed');
    return reply(200,{status:'ok',review:{companyId:r.companyId,requestId:r.requestId,planId:r.planId,targetId:r.targetId,targetKind:r.targetKind,priceRevision:r.priceRevision,targetWindow:r.targetWindow,targetStartsAt:r.targetStartsAt,targetExpiresAt:r.targetExpiresAt,noticeDays:r.noticeDays,targetExpiryReviewNeeded:r.targetExpiryReviewNeeded,renewalReview:r.renewalReview,latestReviewEventId:r.latestReviewEventId,latestReviewDecision:r.latestReviewDecision,currentEvidenceFingerprint:r.currentEvidenceFingerprint,currentBlockers:r.currentBlockers,servicePeriodVerified:false,renewalAuthorized:false,renewalCreated:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,notificationSent:false,startsAt:null,expiresAt:null}});
   }
   if(inspect){
    const review=await store.inspect(token,founderId,data);
    if(!inactive(review)||!inactive(review.readiness)||!digest(review.evidenceFingerprint)||review.quote?.requestId!==data.requestId||review.quote?.companyId!==data.companyId||review.target?.id!==data.targetId||review.target?.kind!==data.targetKind||review.target?.companyId!==data.companyId)throw Error('Review unconfirmed');
    return reply(200,{status:'ok',review});
   }
   const event=await store.decide(token,founderId,data);
   if(!inactive(event)||event.recorded!==true||event.previousEventId!==data.expectedPreviousEventId||event.evidenceFingerprint!==data.expectedFingerprint||['eventId','companyId','requestId','targetId','targetKind','decision'].some(k=>event[k]!==data[k]))throw Error('Decision unconfirmed');
   return reply(201,{status:'recorded',event});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
