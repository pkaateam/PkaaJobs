// Read-only HTTP reconciliation proposal. Not a deployed endpoint.
// Admission shares the credential-bound administrator rate limiter.
import {sanitizeReconciliationSnapshot} from './account-access-reconciliation-service.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&uuid.test(v);
const limit=1024;
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function parse(request){
 const declared=request.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error('size');
 const reader=request.body?.getReader();
 if(!reader)throw Error('body');
 let size=0,body='';
 const decoder=new TextDecoder('utf-8',{fatal:true});
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>limit){await reader.cancel();throw Error('size');}
   body+=decoder.decode(value,{stream:true});
  }
  body+=decoder.decode();
  return JSON.parse(body);
 }finally{reader.releaseLock();}
}
export function createReconciliationHandler({enabled=false,origin,authorizeRequest,readStatus}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function'||typeof readStatus!=='function')throw Error('Incomplete reconciliation configuration');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415,{status:'unsupported_media_type'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!validId(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let input;
  try{input=await parse(request);}catch(e){return reply(e.message==='size'?413:400,{status:'invalid_request'});}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!Object.hasOwn(input,'requestId')||!validId(input.requestId))return reply(400,{status:'invalid_request'});
  const requestId=input.requestId.toLowerCase();
  try{
   const snapshot=sanitizeReconciliationSnapshot(requestId,await readStatus(token,requestId));
   return reply(snapshot.status==='not_found'?404:200,snapshot);
  }catch{return reply(503,{status:'unavailable'});}
 };
}
