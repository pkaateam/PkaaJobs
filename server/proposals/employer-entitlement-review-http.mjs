// Protected historical employer review API. No grants or activation.
import {createEmployerEntitlementReview} from './employer-entitlement-review.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const rev=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const keys=['companyId','requestId','targetKind','targetId'];
const plans=Object.freeze({'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'});
const statuses=new Set(['not_reviewed','quotation_cancelled','further_review_required','review_deferred','review_rejected']);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 const v=JSON.parse(raw);
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||![v.companyId,v.requestId,v.targetId].every(id)||!['job','advertisement'].includes(v.targetKind))throw Error('Invalid scope');
 return Object.fromEntries(keys.map(k=>[k,v[k]]));
}
export function createEmployerEntitlementReviewHandler({enabled=false,origin,authorizeRequest,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function')throw Error('Trusted employer API configuration required');
 const review=createEmployerEntitlementReview({enabled,connect,verifyCredential,now});
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/business/employer/entitlement-review-status')return reply(404,{status:'not_found'});
  if(url.search||url.hash)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;try{data=await input(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const r=await review(token,admission.actorId,data),p=r?.quotedPrice;
   if(!r||keys.some(k=>r[k]!==data[k])||!Object.hasOwn(plans,r.planId)||plans[r.planId]!==data.targetKind||!rev(p?.revision)||!amount(p?.amount)||!['USD','KHR'].includes(p.currency)||!['quote_review','cancelled'].includes(r.quoteStatus)||!statuses.has(r.reviewStatus)||(r.quoteStatus==='cancelled')!==(r.reviewStatus==='quotation_cancelled')||r.lastReviewedAt!==null&&!stamp(r.lastReviewedAt)||r.reviewStatus==='not_reviewed'&&r.lastReviewedAt!==null||!['quotation_cancelled','not_reviewed'].includes(r.reviewStatus)&&r.lastReviewedAt===null||r.historicalReviewOnly!==true||r.currentEligibilityVerified!==false||['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'].some(k=>r[k]!==false)||r.startsAt!==null||r.expiresAt!==null)throw Error('Review unconfirmed');
   return reply(200,{status:'ok',review:{...data,planId:r.planId,quotedPrice:{revision:p.revision,amount:p.amount,currency:p.currency},quoteStatus:r.quoteStatus,reviewStatus:r.reviewStatus,lastReviewedAt:r.lastReviewedAt,historicalReviewOnly:true,currentEligibilityVerified:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,startsAt:null,expiresAt:null}});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
