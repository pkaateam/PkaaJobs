// Disabled-by-default administrator privacy review routes. No account deletion.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createPrivacyReviewDirectory} from './privacy-review-directory.mjs';
import {createPrivacyReviewStore} from './privacy-review-store.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const states=['pending_review','under_review','closed_without_action'];
const types=['account-erasure-review','data-access-review','data-correction-review'];
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const cursor=v=>exact(v,['owner_id','request_id','created_at'])&&id(v.owner_id)&&id(v.request_id)&&stamp(v.created_at);
const allowed=(prior,next,reason)=>prior==='pending_review'&&next==='under_review'&&reason==='review_started'||['pending_review','under_review'].includes(prior)&&next==='closed_without_action'&&['withdrawn','not_eligible','duplicate_request'].includes(reason);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function readBody(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();throw Error('Too large');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 return JSON.parse(raw);
}
function filter(v){
 if(!object(v)||Object.keys(v).some(k=>!['state','type','ownerId','cursor','limit'].includes(k)))throw Error('Invalid filter');
 if(v.state!=null&&!states.includes(v.state)||v.type!=null&&!types.includes(v.type)||v.ownerId!=null&&!id(v.ownerId)||v.cursor!=null&&!cursor(v.cursor)||Object.hasOwn(v,'limit')&&(!Number.isInteger(v.limit)||v.limit<1||v.limit>50))throw Error('Invalid filter');
 return v;
}
function decision(v){
 if(!exact(v,['ownerId','requestId','eventId','priorState','nextState','reasonCode','confirmation'])||![v.ownerId,v.requestId,v.eventId].every(id)||v.confirmation!==true||!allowed(v.priorState,v.nextState,v.reasonCode))throw Error('Invalid decision');
 const {confirmation,...input}=v;return input;
}
export function createPrivacyAdminHandler({enabled=false,origin,authorizeRequest,list,review}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,list,review].some(f=>typeof f!=='function'))throw Error('Trusted privacy administration dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const path=url.pathname;
  if(!['/privacy-admin/requests','/privacy-admin/decisions'].includes(path))return reply(404,{status:'not_found'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let input;try{const data=await readBody(request);input=path.endsWith('/requests')?filter(data):decision(data);}catch{return reply(400,{status:'invalid_request'});}
  try{
   if(path.endsWith('/requests')){
    const page=await list(token,admission.actorId,input);
    if(page?.deletionEnabled!==false||!Array.isArray(page.records)||page.records.length>(input.limit??25)||page.nextCursor!==null&&!cursor(page.nextCursor))throw Error('Invalid page');
    const records=page.records.map(r=>{
     if(!id(r?.ownerId)||r.ownerId===admission.actorId||!id(r.requestId)||!types.includes(r.type)||!states.includes(r.reviewState)||!stamp(r.createdAt))throw Error('Invalid record');
     return {ownerId:r.ownerId,requestId:r.requestId,type:r.type,reviewState:r.reviewState,createdAt:r.createdAt};
    });
    return reply(200,{status:'ok',page:{records,nextCursor:page.nextCursor,deletionEnabled:false}});
   }
   if(input.ownerId===admission.actorId)return reply(403,{status:'denied'});
   const result=await review(token,admission.actorId,input);
   if(!['created','existing'].includes(result?.outcome)||result.eventId!==input.eventId||result.requestId!==input.requestId||result.reviewState!==input.nextState||result.accountDeleted!==false)throw Error('Unconfirmed review');
   return reply(result.outcome==='created'?201:200,{status:'recorded',eventId:result.eventId,requestId:result.requestId,reviewState:result.reviewState,accountDeleted:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedPrivacyAdmin({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const base={enabled,connect,verifyCredential,now};
 return createPrivacyAdminHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(base),list:createPrivacyReviewDirectory(base),review:createPrivacyReviewStore(base)});
}
