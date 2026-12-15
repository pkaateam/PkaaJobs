// Independently gated explicit scheduled recovery endpoint.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createScheduledRecovery,validateScheduledRecovery} from './vacancy-scheduled-recovery.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return validateScheduledRecovery(JSON.parse(raw));
}
export function createScheduledRecoveryHandler({enabled=false,origin,authorizeRequest,recover}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,recover].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/scheduled-recovery')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const r=await recover(token,a.actorId,input);
   if(r?.batchId!==input.batchId||r.sourceId!==input.sourceId||r.scheduleRevision!==input.scheduleRevision||r.slotDate!==input.slotDate||r.executionAuthorized!==false||r.dailySlotConsumed!==(r.status==='not-observed'?null:true)||r.retryAuthorized!==false||r.publicationEnabled!==false||!['recorded','empty','not-observed','unresolved'].includes(r.status)||r.reservationResolved!==['recorded','empty'].includes(r.status))throw Error('Unconfirmed recovery');
   const safe={batchId:r.batchId,sourceId:r.sourceId,scheduleRevision:r.scheduleRevision,slotDate:r.slotDate,dailySlotConsumed:r.dailySlotConsumed,executionAuthorized:false,status:r.status,reservationResolved:r.reservationResolved,retryAuthorized:false,publicationEnabled:false};
   if(r.status==='recorded'){
    const keys=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
    safe.counts=Object.fromEntries(keys.map(k=>{const n=r.counts?.[k];if(!Number.isSafeInteger(n)||n<0||n>200)throw Error('Invalid count');return [k,n];}));
    const n=Object.values(safe.counts).reduce((a,b)=>a+b,0);if(n<1||n>200)throw Error('Invalid total');
   }
   return reply(200,safe);
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedScheduledRecovery({enabled=false,origin,schedulerActorId=null,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,schedulerActorId,connect,verifyCredential,now};
 return createScheduledRecoveryHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),recover:createScheduledRecovery(deps)});
}
