// Inactive privacy request intake proposal. Does not delete, modify or export account data.
// The adapter must atomically enforce owner/session binding, rate limits and idempotency.
// No hosted route or storage adapter is registered.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const types=new Set(['account-erasure-review','data-access-review','data-correction-review']);
async function readRequest(request){
 if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')||!request.body)throw Error('Invalid body');
 const reader=request.body.getReader(),chunks=[];let total=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>1024){await reader.cancel();throw Error('Too large');}chunks.push(value);}
 }finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).sort().join(',')!=='confirmation,requestId,type'||!uuid(data.requestId)||!types.has(data.type)||data.confirmation!==true)throw Error('Invalid request');
 return data;
}
export function createPrivacyRequestHandler({enabled=false,origin,verifySession,submitReview}={}){
 return async request=>{
  if(enabled!==true||typeof verifySession!=='function'||typeof submitReview!=='function'||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/privacy/requests')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId);
  try{
   const session=await verifySession(credential);
   if(!valid(session))return reply(403,{status:'denied'});
   let input;try{input=await readRequest(request);}catch{return reply(400,{status:'invalid_request'});}
   const current=await verifySession(credential);
   if(!valid(current)||current.ownerId!==session.ownerId||current.sessionId!==session.sessionId)return reply(403,{status:'denied'});
   // submitReview must transactionally revalidate session and enforce an owner-bound request ID,
   // and must return only an intake outcome. No deletion capability belongs in this adapter.
   const result=await submitReview({credential,ownerId:session.ownerId,sessionId:session.sessionId,requestId:input.requestId,type:input.type});
   if(result?.outcome==='rate_limited')return reply(429,{status:'rate_limited'});
   if(result?.outcome==='denied')return reply(403,{status:'denied'});
   if(result?.outcome==='conflict')return reply(409,{status:'conflict'});
   if(!['created','existing'].includes(result?.outcome)||result.ownerId!==session.ownerId||result.requestId!==input.requestId||result.type!==input.type||result.state!=='pending_review')return reply(503,{status:'unavailable'});
   return reply(result.outcome==='created'?202:200,{status:'pending_review',requestId:input.requestId,type:input.type,accountDeleted:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
