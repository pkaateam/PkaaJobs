// Review-only employer quote endpoint. No payment or entitlement activation.
// authorizeRequest must verify identity and consume a durable employer rate limit.
// The integrated store independently revalidates account, session and ownership.
import {createIntegratedEmployerService} from './integrated-employer-service.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
const keys=['companyId','requestId','planId','expectedRevision'];
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,raw='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2048)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();
 }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const data=JSON.parse(raw);
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==keys.length||!keys.every(k=>Object.hasOwn(data,k))||!id(data.companyId)||!id(data.requestId)||!plans.has(data.planId))throw Error('Invalid quote request');
 if(data.planId==='free-employer'?data.expectedRevision!==null:typeof data.expectedRevision!=='string'||!/^[a-zA-Z0-9._-]{1,64}$/.test(data.expectedRevision))throw Error('Invalid price revision');
 return Object.fromEntries(keys.map(k=>[k,data[k]]));
}
export function createEmployerServiceHandler({enabled=false,origin,authorizeRequest,...configuration}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function')throw Error('Trusted employer API configuration required');
 const store=createIntegratedEmployerService({...configuration,enabled});
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/business/employer/service-requests')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorizeRequest(credential);}catch{return reply(403,{status:'denied'});}
  if(!id(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;try{data=await input(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const quote=await store(credential,admission.actorId,data);
   if(quote.requestId!==data.requestId||quote.companyId!==data.companyId||quote.planId!==data.planId||quote.status!=='quote_review'||quote.paymentCollected!==false||quote.entitlementGranted!==false)throw Error('Quote unconfirmed');
   return reply(201,{status:'recorded',requestId:quote.requestId,companyId:quote.companyId,planId:quote.planId,price:quote.price,reviewStatus:quote.status,paymentCollected:false,entitlementGranted:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
