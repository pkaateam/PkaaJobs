// Disabled administrator durable scheduler invocation history API.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createSchedulerHistory,validateSchedulerHistoryFilter,projectSchedulerHistory} from './vacancy-scheduler-history.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return validateSchedulerHistoryFilter(JSON.parse(raw));
}
export function createSchedulerHistoryHandler({enabled=false,origin,authorizeRequest,history}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,history].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/scheduler-history')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let f;try{f=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const p=await history(token,a.actorId,f);
   if(p?.scope!=='private-durable-scheduler-invocations'||['executionAuthorized','recoveryAuthorized','publicationEnabled','retryAuthorized'].some(k=>p[k]!==false)||['from','through','state'].some(k=>p[k]!==f[k])||!Array.isArray(p.records)||p.records.length>f.limit||typeof p.globalAdmissionHeld!=='boolean'||p.globalAdmissionHeld!==(p.blocker!==null))throw Error('Unconfirmed invocation page');
   const safe=projectSchedulerHistory(p.records,p.blocker===null?[]:[p.blocker],f);
   if(p.records.some((r,i)=>r.admissionHeld!==safe.records[i].admissionHeld)||p.blocker!==null&&p.blocker.admissionHeld!==true||Object.keys(safe.pageCounts).some(k=>p.pageCounts?.[k]!==safe.pageCounts[k]))throw Error('Invalid invocation projection');
   const last=safe.records.at(-1);
   if(p.nextCursor!==null&&(!last||safe.records.length!==f.limit||p.nextCursor?.startedAt!==last.startedAt||p.nextCursor?.invocationId!==last.invocationId))throw Error('Invalid cursor');
   return reply(200,{status:'ok',page:{...safe,nextCursor:p.nextCursor===null?null:{startedAt:last.startedAt,invocationId:last.invocationId}}});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedSchedulerHistory({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createSchedulerHistoryHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),history:createSchedulerHistory(deps)});
}
