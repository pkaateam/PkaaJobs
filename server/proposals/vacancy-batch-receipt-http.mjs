// Disabled, exact same-origin lookup of a caller's manual import batch.
import {createVacancyBatchReceipt} from './vacancy-batch-receipt.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 const data=JSON.parse(raw);if(!id(data?.batchId)||Object.keys(data).join(',')!=='batchId')throw Error('Invalid input');return data;
}
export function createVacancyBatchReceiptHandler({enabled=false,origin,authorizeRequest,receipt}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,receipt].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/vacancy-import/batch-receipt')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=await read(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const r=await receipt(token,a.actorId,input);
   if(r?.batchId!==input.batchId||r.retryAuthorized!==false||r.publicationEnabled!==false)throw Error('Unconfirmed receipt');
   const base={batchId:input.batchId,retryAuthorized:false,publicationEnabled:false};
   if(r.status==='not-observed'&&r.persisted===false)return reply(200,{...base,status:'not-observed',persisted:false});
   if(r.status!=='recorded'||r.persisted!==true)throw Error('Unconfirmed receipt');
   const counts=Object.fromEntries(outcomes.map(k=>{const n=r.counts?.[k];if(!Number.isSafeInteger(n)||n<0||n>200)throw Error('Invalid count');return [k,n];}));
   const total=Object.values(counts).reduce((a,b)=>a+b,0);if(total<1||total>200)throw Error('Invalid total');
   return reply(200,{...base,status:'recorded',persisted:true,counts});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyBatchReceipt({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancyBatchReceiptHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),receipt:createVacancyBatchReceipt(deps)});
}
