// Inactive read-only status lookup for a verified owner's privacy review request.
// No mutation, provider access, route registration or disclosure of reviewer notes.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const types=new Set(['account-erasure-review','data-access-review','data-correction-review']);
const states=new Set(['pending_review','under_review','closed']);
const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
// readStatus must enforce exact owner/request and current session in the data layer.
// admit must be durable, rate-limited and bound to the verified owner/session.
export function createPrivacyStatusHandler({enabled=false,origin,verifySession,admit,readStatus}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof verifySession!=='function'||typeof admit!=='function'||typeof readStatus!=='function')return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/privacy/request-status')return reply(404,{status:'not_found'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  try{
   const session=await verifySession(credential);
   if(!valid(session))return reply(403,{status:'denied'});
   const ownerId=session.ownerId,sessionId=session.sessionId;
   let input;
   try{
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256){await reader.cancel();throw Error('Too large');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(!input||Object.keys(input).join(',')!=='requestId'||!uuid(input.requestId))throw Error('Invalid request');
   }catch{return reply(400,{status:'invalid_request'});}
   if(await admit({ownerId,sessionId,operation:'privacy-status'})!==true)return reply(429,{status:'rate_limited'});
   const current=async()=>{const s=await verifySession(credential);return valid(s)&&s.ownerId===ownerId&&s.sessionId===sessionId;};
   if(!await current())return reply(403,{status:'denied'});
   const row=await readStatus({credential,ownerId,sessionId,requestId:input.requestId});
   if(!await current())return reply(403,{status:'denied'});
   // Treat foreign, absent and mismatched IDs identically; never expose record existence.
   if(!row||row.ownerId!==ownerId||row.requestId!==input.requestId)return reply(404,{status:'not_found'});
   if(!types.has(row.type)||!states.has(row.state)||!stamp(row.createdAt)||!stamp(row.updatedAt)||row.updatedAt<row.createdAt)return reply(503,{status:'unavailable'});
   return reply(200,{status:'ok',requestId:row.requestId,type:row.type,reviewState:row.state,createdAt:row.createdAt,updatedAt:row.updatedAt,scope:'review-status-only'});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
