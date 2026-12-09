// Review only: no route registration, provider access or suspension action.
// applySafety must verify live session and participant ownership transactionally.
// Block/unblock are explicit desired states, never toggles. Reports must be
// scoped to an incoming message and deduplicated by reporter/message.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const categories=new Set(['spam','harassment','fraud','inappropriate','other']);
const reason=v=>typeof v==='string'&&v.trim().length>0&&[...v].length<=1000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createApplicationSafetyHandler({enabled=false,origin,verifySession,admit,applySafety}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,applySafety].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/communication/application-safety')return reply(404,{status:'not_found'});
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
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(!input||!uuid(input.applicationId))throw Error('Invalid request');
    const keys=Object.keys(input).sort().join(',');
    if(input.action==='report'){
     if(keys!=='action,applicationId,category,messageId,reason'||!uuid(input.messageId)||!categories.has(input.category)||!reason(input.reason))throw Error('Invalid report');
    }else if(!['block','unblock','status'].includes(input.action)||keys!=='action,applicationId')throw Error('Invalid block request');
   }catch{return reply(400,{status:'invalid_request'});}
   if(await admit({ownerId,sessionId,operation:'application-safety-'+input.action})!==true)return reply(429,{status:'rate_limited'});
   const current=async()=>{const s=await verifySession(credential);return valid(s)&&s.ownerId===ownerId&&s.sessionId===sessionId&&s.role===role;};
   if(!await current())return reply(403,{status:'denied'});
   attempted=input.action!=='status';
   const result=await applySafety({credential,ownerId,sessionId,role,...input});
   if(!await current())return reply(attempted?503:403,{status:attempted?'outcome_unconfirmed':'denied'});
   if(result?.status==='denied')return reply(403,{status:'denied'});
   if(result?.status==='rate_limited')return reply(429,{status:'rate_limited'});
   if(result?.status==='conflict'&&input.action==='report')return reply(409,{status:'report_exists'});
   if(result?.ownerId!==ownerId||result.applicationId!==input.applicationId)throw Error('Invalid safety result');
   if(input.action==='report'){
    if(result.status!=='recorded'||!uuid(result.reportId)||result.messageId!==input.messageId)throw Error('Unconfirmed report');
    return reply(200,{status:'recorded',applicationId:input.applicationId,reportId:result.reportId,messageId:input.messageId});
   }
   if(result.status!=='ok'||typeof result.ownBlocked!=='boolean'||(input.action==='block'&&!result.ownBlocked)||(input.action==='unblock'&&result.ownBlocked))throw Error('Unconfirmed block state');
   // Never disclose the counterparty's block, report identity, or history.
   return reply(200,{status:'ok',applicationId:input.applicationId,ownBlocked:result.ownBlocked});
  }catch{return reply(503,{status:attempted?'outcome_unconfirmed':'unavailable'});}
 };
}
