// Disabled administrator committed feed report API.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancySourceHealth,validateSourceHealthFilter,projectSourceHealth} from './vacancy-source-health.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return validateSourceHealthFilter(JSON.parse(raw));
}
export function createVacancySourceHealthHandler({enabled=false,origin,authorizeRequest,report}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,report].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/source-health')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let f;try{f=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const p=await report(token,a.actorId,f);
   if(p?.scope!=='own-sync-attempts-and-committed-feed-rows'||p.publicationEnabled!==false||p.retryAuthorized!==false||p.mutated!==false||p.permissionIndependentlyVerified!==false||p.sourceId!==f.sourceId||p.from!==f.from||p.through!==f.through||p.closingSoonDays!==7)throw Error('Unconfirmed report');
   const row={source_id:p.sourceId,permission_through:p.permissionThrough,import_allowed:p.importAllowed,feed_configured:p.feedConfigured,retrieval_allowed:p.retrievalConfigured,batch_total:p.batchTotal,expected_rows:p.rowTotal,invalid_batches:0};
   for(const k of ['reserved','uncertain','recorded','empty'])row['attempt_'+k]=p.attempts?.[k];
   for(const k of ['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'])row['row_'+k]=p.rows?.[k];
   for(const k of ['expired','closing-soon','open-date'])row['fresh_'+k]=p.freshness?.[k];
   const safe=projectSourceHealth(row,f,p.asOf);
   if(safe.attemptTotal!==p.attemptTotal||safe.terminalAttempts!==p.terminalAttempts||safe.permissionStatus!==p.permissionStatus)throw Error('Invalid totals');
   return reply(200,{status:'ok',report:safe});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancySourceHealth({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancySourceHealthHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),report:createVacancySourceHealth(deps)});
}
