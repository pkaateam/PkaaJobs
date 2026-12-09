// Independently gated historical schedule history endpoint.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancyScheduleHistory,validateScheduleHistoryFilter,projectScheduleHistory} from './vacancy-schedule-history.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return validateScheduleHistoryFilter(JSON.parse(raw));
}
export function createVacancyScheduleHistoryHandler({enabled=false,origin,authorizeRequest,history}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,history].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/schedule-history')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const r=await history(token,a.actorId,input);
   if(r?.scope!=='own-schedule-configuration-history'||r.historicalOnly!==true||r.executionAuthorized!==false||r.retryAuthorized!==false||r.publicationEnabled!==false||r.sourceId!==input.sourceId||!Array.isArray(r.records)||r.records.length>input.limit)throw Error('Unconfirmed history');
   const safe=projectScheduleHistory(r.records,input),last=safe.records.at(-1);
   if(r.nextCursor!==null&&(!last||safe.records.length!==input.limit||r.nextCursor?.createdAt!==last.createdAt||r.nextCursor?.eventId!==last.eventId))throw Error('Invalid cursor');
   return reply(200,{status:'ok',page:{...safe,nextCursor:r.nextCursor===null?null:{createdAt:last.createdAt,eventId:last.eventId}}});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyScheduleHistory({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancyScheduleHistoryHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),history:createVacancyScheduleHistory(deps)});
}
