// Inactive source registration and permission mutation endpoint. Never publishes or fetches.
import {createVacancySourceStore} from './vacancy-source-store.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return JSON.parse(raw);
}
export function validateSourceMutation(v){
 const keys=['action','sourceId','eventId','confirmation'];
 if(!id(v?.eventId)||!source(v?.sourceId)||v.confirmation!==true)throw Error('Invalid request');
 if(v.action==='register'){
  if(!exact(v,[...keys,'origin','permissionReference','permissionThrough'])||typeof v.origin!=='string'||v.origin.length>253||typeof v.permissionReference!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(v.permissionReference)||!day(v.permissionThrough))throw Error('Invalid registration');
  const u=new URL(v.origin);if(u.protocol!=='https:'||u.origin!==v.origin||u.port||!u.hostname.includes('.')||u.hostname.endsWith('.')||/^\d+(?:\.\d+)*$/.test(u.hostname)||! /^[a-z0-9.-]+$/.test(u.hostname)||/\.(localhost|local|internal|invalid|test)$/.test(u.hostname))throw Error('Invalid origin');
 }else if(!['enable','disable'].includes(v.action)||!exact(v,keys))throw Error('Invalid action');
 return v;
}
export function createVacancySourceMutationHandler({enabled=false,allowRegister=false,allowEnable=false,allowDisable=false,origin,authorizeRequest,mutate}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,mutate].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const permitted={register:allowRegister===true,enable:allowEnable===true,disable:allowDisable===true};
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/source-mutations')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=validateSourceMutation(await read(request));}catch{return reply(400,{status:'invalid_request'});}
  if(!permitted[input.action])return reply(503,{status:'unavailable'});
  try{
   const r=await mutate(token,a.actorId,input);
   if(r?.sourceId!==input.sourceId||r.eventId!==input.eventId||r.action!==input.action||r.importAllowed!==(input.action==='enable')||r.publicationEnabled!==false||r.retrievalEnabled!==false)throw Error('Unconfirmed source mutation');
   return reply(input.action==='register'?201:200,{status:'recorded',sourceId:r.sourceId,eventId:r.eventId,action:r.action,importAllowed:r.importAllowed,publicationEnabled:false,retrievalEnabled:false,retryAuthorized:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancySourceMutation({enabled=false,allowRegister=false,allowEnable=false,allowDisable=false,origin,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 // Enablement cannot be configured without an independent verifier. Other
 // actions never consult permission evidence or enable retrieval.
 if(allowEnable===true&&typeof verifyPermission!=='function')throw Error('Independent permission verifier required');
 const deps={enabled,connect,verifyCredential,now};
 return createVacancySourceMutationHandler({enabled,allowRegister,allowEnable,allowDisable,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),mutate:createVacancySourceStore({...deps,verifyPermission:verifyPermission??(async()=>false)})});
}
