// Inactive administrator feed controls. No scheduler, publication or automatic retry.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancyFeedConfigStore} from './vacancy-feed-config-store.mjs';
import {createIntegratedVacancySync} from './vacancy-sync.mjs';
import {createVacancySyncReceipt} from './vacancy-sync-receipt.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const routes=new Map([['/vacancy-import/feed-configuration','config'],['/vacancy-import/synchronize','sync'],['/vacancy-import/sync-receipt','receipt']]);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return JSON.parse(raw);
}
export function validateFeedRequest(kind,v){
 if(!v||typeof v!=='object'||Array.isArray(v)||!source(v.sourceId))throw Error('Invalid source');
 const keys=Object.keys(v).sort().join(',');
 if(kind==='config'){
  if(!id(v.eventId)||v.confirmation!==true||!['register','enable','disable'].includes(v.action))throw Error('Invalid configuration');
  if(keys!==(v.action==='register'?'action,confirmation,eventId,feedUrl,sourceId':'action,confirmation,eventId,sourceId'))throw Error('Invalid fields');
  if(v.action==='register'){
   if(typeof v.feedUrl!=='string'||v.feedUrl.length>2048||/[\s\\]/u.test(v.feedUrl))throw Error('Invalid URL');
   const u=new URL(v.feedUrl);if(u.protocol!=='https:'||u.href!==v.feedUrl||u.username||u.password||u.port||u.search||u.hash)throw Error('Invalid URL');
  }
 }else if(kind==='sync'){
  if(!id(v.batchId)||v.confirmation!==true||keys!=='batchId,confirmation,sourceId')throw Error('Invalid sync');
 }else if(kind==='receipt'){
  if(!id(v.batchId)||keys!=='batchId,sourceId')throw Error('Invalid receipt');
 }else throw Error('Invalid kind');
 return v;
}
function project(kind,input,r){
 if(r?.sourceId!==input.sourceId||r.publicationEnabled!==false)throw Error('Unconfirmed result');
 const base={sourceId:input.sourceId,publicationEnabled:false,retryAuthorized:false};
 if(kind==='config'){
  if(r.eventId!==input.eventId||r.action!==input.action||r.retrievalConfigured!==(input.action==='enable')||r.fetched!==false||r.retryAuthorized!==false)throw Error('Unconfirmed config');
  return {...base,status:'recorded',eventId:r.eventId,action:r.action,retrievalConfigured:r.retrievalConfigured,fetched:false};
 }
 if(r.batchId!==input.batchId||kind==='receipt'&&r.retryAuthorized!==false)throw Error('Unconfirmed batch');
 const b={...base,batchId:input.batchId};
 if(kind==='sync'&&r.status==='empty'&&r.persisted===false&&r.counts&&Object.keys(r.counts).length===0)return {...b,status:'empty',persisted:false,counts:{}};
 if(kind==='receipt'&&r.status==='not-observed'&&r.persisted===false)return {...b,status:'not-observed',persisted:false};
 if(r.status!=='recorded'||r.persisted!==true)throw Error('Invalid receipt');
 const counts=Object.fromEntries(outcomes.map(k=>{const n=r.counts?.[k];if(!Number.isSafeInteger(n)||n<0||n>200)throw Error('Invalid count');return [k,n];}));
 const total=Object.values(counts).reduce((a,b)=>a+b,0);if(total<1||total>200)throw Error('Invalid total');
 return {...b,status:'recorded',persisted:true,counts};
}
export function createVacancyFeedAdminHandler({enabled=false,allowRegister=false,allowEnable=false,allowDisable=false,allowSync=false,allowReceipt=false,origin,authorizeRequest,configure,synchronize,receipt}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function')throw Error('Trusted dependencies required');
 const gates={register:allowRegister===true,enable:allowEnable===true,disable:allowDisable===true,sync:allowSync===true,receipt:allowReceipt===true};
 if((gates.register||gates.enable||gates.disable)&&typeof configure!=='function'||gates.sync&&typeof synchronize!=='function'||gates.receipt&&typeof receipt!=='function')throw Error('Missing enabled operation');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  const kind=routes.get(url.pathname);if(!kind)return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  if(kind==='config'?![gates.register,gates.enable,gates.disable].some(Boolean):!gates[kind])return reply(503,{status:'unavailable'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=validateFeedRequest(kind,await read(request));}catch{return reply(400,{status:'invalid_request'});}
  if(kind==='config'&&!gates[input.action])return reply(503,{status:'unavailable'});
  try{
   const op=kind==='config'?configure:kind==='sync'?synchronize:receipt;
   const r=project(kind,input,await op(token,a.actorId,input));
   return reply(kind==='config'&&input.action==='register'||kind==='sync'&&r.persisted?201:200,r);
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyFeedAdmin({enabled=false,allowRegister=false,allowEnable=false,allowDisable=false,allowSync=false,allowReceipt=false,origin,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 if((allowEnable===true||allowSync===true)&&typeof verifyPermission!=='function')throw Error('Independent feed permission verifier required');
 const deps={enabled,connect,verifyCredential,now};
 const permission=verifyPermission??(async()=>false);
 return createVacancyFeedAdminHandler({enabled,allowRegister,allowEnable,allowDisable,allowSync,allowReceipt,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),configure:allowRegister||allowEnable||allowDisable?createVacancyFeedConfigStore({...deps,verifyPermission:permission}):undefined,synchronize:allowSync?createIntegratedVacancySync({...deps,verifyPermission:permission}):undefined,receipt:allowReceipt?createVacancySyncReceipt(deps):undefined});
}
