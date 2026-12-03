// Review-only cancellation API. The trusted admission provider must verify
// identity and consume a durable rate limit; cancellation independently verifies
// session, company ownership and pending status in the database transaction.
import {createEmployerServiceCancellation} from './employer-service-cancellation.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const keys=['companyId','requestId','eventId','reason'];
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,raw='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();
 }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const data=JSON.parse(raw);
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==keys.length||!keys.every(k=>Object.hasOwn(data,k))||!id(data.companyId)||!id(data.requestId)||!id(data.eventId)||typeof data.reason!=='string'||data.reason.trim().length<10||data.reason.length>500||/[\u0000-\u001f\u007f-\u009f]/u.test(data.reason))throw Error('Invalid cancellation');
 return Object.fromEntries(keys.map(k=>[k,data[k]]));
}
export function createEmployerServiceCancellationHandler({enabled=false,origin,authorizeRequest,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function')throw Error('Trusted employer API configuration required');
 const cancel=createEmployerServiceCancellation({enabled,connect,verifyCredential,now});
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/business/employer/service-cancellations')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorizeRequest(credential);}catch{return reply(403,{status:'denied'});}
  if(!id(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;try{data=await input(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const event=await cancel(credential,admission.actorId,data);
   if(event.requestId!==data.requestId||event.companyId!==data.companyId||event.eventId!==data.eventId||event.status!=='cancelled'||!stamp(event.createdAt)||event.paymentChanged!==false||event.entitlementGranted!==false)throw Error('Cancellation unconfirmed');
   return reply(200,{status:'cancelled',requestId:event.requestId,companyId:event.companyId,eventId:event.eventId,createdAt:event.createdAt,paymentChanged:false,entitlementGranted:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
