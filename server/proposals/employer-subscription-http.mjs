// Protected read-only subscription readiness. No subscription creation, billing or activation.
import {createIntegratedEmployerSubscriptionReview} from './integrated-employer-service.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const states=new Set(['manual_review_required','cancelled','service_unavailable','price_changed']);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const data=JSON.parse(raw);
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==2||!Object.hasOwn(data,'companyId')||!Object.hasOwn(data,'requestId')||!id(data.companyId)||!id(data.requestId))throw Error('Invalid review request');
 return {companyId:data.companyId,requestId:data.requestId};
}
export function createEmployerSubscriptionHandler({enabled=false,origin,authorizeRequest,...configuration}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function')throw Error('Trusted employer API configuration required');
 const review=createIntegratedEmployerSubscriptionReview({...configuration,enabled});
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/business/employer/subscription-readiness')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;try{data=await input(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const result=await review(token,admission.actorId,data);
   if(result.companyId!==data.companyId||result.requestId!==data.requestId||!states.has(result.readiness)||result.eligibleForManualReview!==(result.readiness==='manual_review_required')||['subscriptionCreated','entitlementGranted','paymentCollected','autoRenewalEnabled','activationEnabled'].some(k=>result[k]!==false)||result.startsAt!==null||result.expiresAt!==null)throw Error('Review unconfirmed');
   return reply(200,{status:'ok',review:result});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
