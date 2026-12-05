// Inactive same-origin schedule directory, no execution authority.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancyScheduleDirectory,validateScheduleFilter,projectSchedulePage} from './vacancy-schedule-directory.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return validateScheduleFilter(JSON.parse(raw));
}
export function createVacancyScheduleDirectoryHandler({enabled=false,origin,authorizeRequest,directory}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,directory].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/schedules')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const p=await directory(token,a.actorId,input);
   if(p?.scope!=='private-schedule-configuration'||p.executionAuthorized!==false||p.retryAuthorized!==false||p.publicationEnabled!==false||!Array.isArray(p.records)||p.records.length>input.limit)throw Error('Unconfirmed schedule page');
   const safe=projectSchedulePage(p.records.map(r=>({source_id:r.sourceId,permission_through:r.permissionThrough,import_allowed:r.importAllowed,retrieval_allowed:r.retrievalConfigured,revision:r.revision,enabled:r.enabled,utc_minute:r.utcMinute,reservation_held:r.reservationHeld})),input,p.asOf);
   if(safe.records.some((r,i)=>r.status!==p.records[i].status||p.records[i].executionAuthorized!==false||p.records[i].permissionIndependentlyVerified!==false))throw Error('Unconfirmed configuration');
   if(p.nextCursor!==null&&(safe.records.length!==input.limit||p.nextCursor!==safe.records.at(-1)?.sourceId))throw Error('Invalid cursor');
   return reply(200,{status:'ok',page:{...safe,nextCursor:p.nextCursor}});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyScheduleDirectory({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancyScheduleDirectoryHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),directory:createVacancyScheduleDirectory(deps)});
}
