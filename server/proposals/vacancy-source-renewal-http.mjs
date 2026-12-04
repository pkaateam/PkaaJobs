// Independently gated explicit source permission renewal endpoint.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancySourceRenewal,validateSourceRenewal} from './vacancy-source-renewal.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return validateSourceRenewal(JSON.parse(raw));
}
export function createVacancySourceRenewalHandler({enabled=false,origin,authorizeRequest,renew}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,renew].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/source-renewal')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const r=await renew(token,a.actorId,input);
   if(r?.sourceId!==input.sourceId||r.eventId!==input.eventId||r.permissionThrough!==input.permissionThrough||r.status!=='recorded'||r.importAllowed!==false||r.retrievalConfigured!==false||r.publicationEnabled!==false||r.retryAuthorized!==false)throw Error('Unconfirmed renewal');
   return reply(200,{sourceId:r.sourceId,eventId:r.eventId,permissionThrough:r.permissionThrough,status:'recorded',importAllowed:false,retrievalConfigured:false,publicationEnabled:false,retryAuthorized:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancySourceRenewal({enabled=false,origin,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancySourceRenewalHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),renew:createVacancySourceRenewal({...deps,verifyPermission})});
}
