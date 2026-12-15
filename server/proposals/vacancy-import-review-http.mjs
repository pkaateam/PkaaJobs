// Disabled-by-default administrator import planning endpoint. No persistence,
// network retrieval, publication or approval capability.
import {planVacancyImport} from './vacancy-import-plan.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
async function body(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();throw Error('body limit');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 const data=JSON.parse(raw);
 if(!exact(data,['rows'])||!Array.isArray(data.rows)||data.rows.length<1||data.rows.length>200)throw Error('invalid batch');
 return data.rows;
}
export function createVacancyImportReviewHandler({enabled=false,origin,authorizeRequest,loadContext}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,loadContext].some(f=>typeof f!=='function'))throw Error('trusted review dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search)return reply(400,{status:'invalid_request'});
  if(url.pathname!=='/vacancy-import/review-plan')return reply(404,{status:'not_found'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!uuid(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let rows;try{rows=await body(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   // The trusted context reader must reverify the credential and actor, and
   // explicitly confirm complete deduplication coverage, never silently truncate.
   const context=await loadContext(token,admission.actorId);
   if(context?.complete!==true||!Array.isArray(context.existing)||context.existing.length>10000||!(context.sources instanceof Map)||context.sources.size>1000)throw Error('incomplete review context');
   const results=planVacancyImport({rows,sources:context.sources,existing:context.existing,asOf:context.asOf});
   const counts={};
   for(const row of results)counts[row.status]=(counts[row.status]??0)+1;
   // Return decisions only, not source credentials, query URLs or existing records.
   return reply(200,{status:'review_planned',results:results.map(({index,status,reason})=>({index,status,reason})),counts,publicationEnabled:false,persisted:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyImportReview({enabled=false,origin,connect,verifyCredential,loadContext,now=Date.now}={}){
 return createVacancyImportReviewHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer({connect,verifyCredential,now}),loadContext});
}
