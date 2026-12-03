// Founder-only promotion review API. Neither endpoint grants or activates rights.
import {createFounderEntitlementReviewStore} from './founder-entitlement-review-store.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const inactive=v=>v&&['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'].every(k=>v[k]===false);
async function readInput(request,write){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const v=JSON.parse(raw),keys=['companyId','requestId','targetId','targetKind',...(write?['eventId','expectedPreviousEventId','expectedFingerprint','decision','reason','confirmed']:[])];
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||![v.companyId,v.requestId,v.targetId].every(id)||!['job','advertisement'].includes(v.targetKind))throw Error('Invalid scope');
 if(write&&(!id(v.eventId)||v.expectedPreviousEventId!==null&&!id(v.expectedPreviousEventId)||v.eventId===v.expectedPreviousEventId||!digest(v.expectedFingerprint)||!['eligible_for_further_review','defer','reject'].includes(v.decision)||v.confirmed!==true||typeof v.reason!=='string'||v.reason.trim().length<10||v.reason.trim().length>500||/[\x00-\x1f\x7f]/.test(v.reason)))throw Error('Invalid decision');
 return v;
}
export function createFounderEntitlementReviewHandler({enabled=false,allowInspect=false,allowDecision=false,origin,founderId,authorizeRequest,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||typeof authorizeRequest!=='function')throw Error('Trusted founder configuration required');
 const store=createFounderEntitlementReviewStore({enabled,founderId,connect,verifyCredential,now});
 return async request=>{
  const url=new URL(request.url),inspect=url.pathname==='/business-admin/entitlement-review-inspect',write=url.pathname==='/business-admin/entitlement-review-decision';
  if(!inspect&&!write)return reply(404,{status:'not_found'});
  if(enabled!==true||inspect&&allowInspect!==true||write&&allowDecision!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(admission?.actorId!==founderId||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;try{data=await readInput(request,write);}catch{return reply(400,{status:'invalid_request'});}
  try{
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
