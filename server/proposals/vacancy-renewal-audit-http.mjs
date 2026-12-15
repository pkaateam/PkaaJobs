// Disabled administrator source renewal audit API.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancyRenewalAudit,validateRenewalAuditFilter,projectRenewalAudit} from './vacancy-renewal-audit.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return validateRenewalAuditFilter(JSON.parse(raw));
}
export function createVacancyRenewalAuditHandler({enabled=false,origin,authorizeRequest,audit}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,audit].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/renewal-audit')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let f;try{f=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const p=await audit(token,a.actorId,f);
   if(p?.scope!=='own-source-renewal-audit'||p.historicalOnly!==true||p.publicationEnabled!==false||p.retryAuthorized!==false||p.activationAuthorized!==false||p.mode!==f.mode||p.sourceId!==f.sourceId||p.from!==f.from||p.through!==f.through)throw Error('Unconfirmed audit');
   if(f.mode==='receipt'){
    if(!['recorded','not-observed'].includes(p.status)||['eventId','expectedThrough','permissionThrough'].some(k=>p[k]!==f[k]))throw Error('Unconfirmed receipt');
    return reply(200,{status:'ok',audit:projectRenewalAudit(p.status==='recorded'?[p]:[],f)});
   }
   if(!Array.isArray(p.records)||p.records.length>f.limit)throw Error('Invalid audit page');
   const safe=projectRenewalAudit(p.records,f),last=safe.records.at(-1);
   if(p.nextCursor!==null&&(!last||safe.records.length!==f.limit||p.nextCursor?.createdAt!==last.createdAt||p.nextCursor?.eventId!==last.eventId))throw Error('Invalid cursor');
   return reply(200,{status:'ok',audit:{...safe,nextCursor:p.nextCursor===null?null:{createdAt:last.createdAt,eventId:last.eventId}}});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyRenewalAudit({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancyRenewalAuditHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),audit:createVacancyRenewalAudit(deps)});
}
