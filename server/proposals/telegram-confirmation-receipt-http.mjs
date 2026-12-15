// REVIEW ONLY. No live route registration or runtime database grant.
// Historical receipt reads never authorize retry or account changes.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const valid=s=>s?.verified===true&&s.active===true&&uuid(s.userId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
function createReceiptHandler(preparation,{enabled=false,origin,verifySession,admit,lookupReceipt}={}){
 const referenceKey=preparation?'attemptId':'challengeId';
 const recorded=preparation?'preparation-recorded':'confirmation-recorded';
 const path=preparation?'/telegram/preparation-receipt':'/telegram/confirmation-receipt';
 const operation=preparation?'telegram-preparation-receipt-read':'telegram-confirmation-receipt-read';
 const fields=['status',referenceKey,'historicalOnly','retryAuthorized','accountChangeConfirmed'];
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,lookupReceipt].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!==path)return reply(404,{status:'not_found'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length<20||credential.length>8192)return reply(401,{status:'unauthorized'});
  try{
   const s=await verifySession(credential);if(!valid(s))return reply(403,{status:'denied'});
   const scope=Object.freeze({userId:s.userId,sessionId:s.sessionId,role:s.role});
   const current=async()=>{const v=await verifySession(credential);return valid(v)&&Object.keys(scope).every(k=>v[k]===scope[k]);};
   let input;
   try{
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
    catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).length!==1||!Object.hasOwn(input,referenceKey)||!uuid(input[referenceKey]))throw Error('Invalid receipt reference');
   }catch{return reply(400,{status:'invalid_request'});}
   const reference=input[referenceKey];
   if(!await current())return reply(403,{status:'denied'});
   // Admission must be a durable, authenticated, rate-limited server dependency.
   if(await admit(Object.freeze({...scope,operation}))!==true)return reply(429,{status:'rate_limited'});
   if(!await current())return reply(403,{status:'denied'});
   const result=await lookupReceipt(Object.freeze({[referenceKey]:reference}),credential),r=result&&Object.freeze({...result});
   if(!await current())return reply(403,{status:'denied'});
   if(!r||Reflect.ownKeys(r).length!==fields.length||fields.some(k=>!Object.hasOwn(r,k))||
    ![recorded,'unconfirmed'].includes(r.status)||r[referenceKey]!==reference||
    r.historicalOnly!==true||r.retryAuthorized!==false||r.accountChangeConfirmed!==false)return reply(503,{status:'unavailable'});
   return reply(200,{status:r.status,[referenceKey]:reference,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
// Fixed handler factories. No request-controlled lookup mode or fallback.
export const createTelegramConfirmationReceiptHandler=options=>createReceiptHandler(false,options);
export const createTelegramPreparationReceiptHandler=options=>createReceiptHandler(true,options);
// No CORS wildcard, cookies, raw error disclosure, or write endpoints.
// Durable admission and actual runtime credentials remain separate gates.
