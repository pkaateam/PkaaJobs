// Server-only HTTP contract prototype. No deployed route or real dependencies.
// Disabled by default; activation requires a separate approved release gate.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&uuid.test(v);
const fields=['requestId','targetId','action','expectedRevision','reason'];
const limit=16384;
function response(status,body){
 return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
async function readBody(request){
 const declared=request.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error('size');
 const reader=request.body?.getReader();
 if(!reader)throw Error('body');
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,text='';
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>limit){await reader.cancel();throw Error('size');}
   text+=decoder.decode(value,{stream:true});
  }
  text+=decoder.decode();
  return JSON.parse(text);
 }finally{reader.releaseLock();}
}
export function createAccountAccessHandler({enabled=false,origin,execute,authorize,consumeRateLimit}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof execute!=='function'||typeof authorize!=='function'||typeof consumeRateLimit!=='function')throw Error('Incomplete server configuration');
 return async request=>{
  if(!enabled)return response(503,{status:'unavailable'});
  if(request.method!=='POST')return response(405,{status:'method_not_allowed'});
  if(request.headers.get('origin')!==origin)return response(403,{status:'denied'});
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return response(415,{status:'unsupported_media_type'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return response(401,{status:'unauthorized'});
  let actor;
  try{actor=await authorize(token);}catch{return response(403,{status:'denied'});}
  if(!validId(actor))return response(403,{status:'denied'});
  try{if(await consumeRateLimit(actor)!==true)return response(429,{status:'rate_limited'});}catch{return response(503,{status:'unavailable'});}
  let input;
  try{input=await readBody(request);}catch(e){return response(e.message==='size'?413:400,{status:'invalid_request'});}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||fields.some(k=>!Object.hasOwn(input,k))||!validId(input.requestId)||!validId(input.targetId)||actor.toLowerCase()===input.targetId.toLowerCase()||!['suspend','restore'].includes(input.action)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||typeof input.reason!=='string'||!input.reason.trim()||input.reason.trim().length>2000)return response(400,{status:'invalid_request'});
  const clean={requestId:input.requestId.toLowerCase(),targetId:input.targetId.toLowerCase(),action:input.action,expectedRevision:input.expectedRevision,reason:input.reason.trim()};
  try{
   const result=await execute(token,clean);
   if(result?.requestId!==clean.requestId||!['complete','unconfirmed'].includes(result.status))throw Error('Unconfirmed result');
   return response(result.status==='complete'?200:409,{requestId:clean.requestId,status:result.status});
  }catch{return response(409,{requestId:clean.requestId,status:'unconfirmed'});}
 };
}
