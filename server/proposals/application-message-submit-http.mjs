// Review only. Do not register or enable until the transactional adapter is accepted.
// submit must atomically verify the live caller/session, participant and application
// status, both blocks, quota and durable (sender, requestId) idempotency.
// Identical replays return the original persisted row; changed payloads conflict.
// No automatic retry, external delivery, or read receipt is represented here.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createApplicationMessageSubmitHandler({enabled=false,origin,verifySession,admit,submit}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,submit].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/communication/application-messages')return reply(404,{status:'not_found'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  let attempted=false;
  try{
   const session=await verifySession(credential);
   if(!valid(session))return reply(403,{status:'denied'});
   const {ownerId,sessionId,role}=session;
   let input;
   try{
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(!input||Object.keys(input).sort().join(',')!=='applicationId,body,requestId'||!uuid(input.applicationId)||!uuid(input.requestId)||typeof input.body!=='string'||!input.body.trim()||[...input.body].length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(input.body))throw Error('Invalid request');
   }catch{return reply(400,{status:'invalid_request'});}
   if(await admit({ownerId,sessionId,operation:'application-message-submit'})!==true)return reply(429,{status:'rate_limited'});
   const current=async()=>{const s=await verifySession(credential);return valid(s)&&s.ownerId===ownerId&&s.sessionId===sessionId&&s.role===role;};
   if(!await current())return reply(403,{status:'denied'});
   attempted=true;
   const result=await submit({credential,ownerId,sessionId,role,applicationId:input.applicationId,requestId:input.requestId,body:input.body});
   if(!await current())return reply(503,{status:'outcome_unconfirmed'});
   if(result?.status==='denied')return reply(403,{status:'denied'});
   if(result?.status==='rate_limited')return reply(429,{status:'rate_limited'});
   if(result?.status==='conflict')return reply(409,{status:'request_conflict'});
   const m=result?.message;
   if(!['recorded','replayed'].includes(result?.status)||result.requestId!==input.requestId||!uuid(m?.id)||m.application_id!==input.applicationId||m.sender_id!==ownerId||m.body!==input.body||!stamp(m.created_at))throw Error('Unconfirmed result');
   return reply(result.status==='recorded'?201:200,{status:'recorded',requestId:input.requestId,message:{id:m.id,application_id:m.application_id,sender_id:m.sender_id,body:m.body,created_at:m.created_at},deliveryConfirmed:false,readConfirmed:false});
  }catch{return reply(503,{status:attempted?'outcome_unconfirmed':'unavailable'});}
 };
}
