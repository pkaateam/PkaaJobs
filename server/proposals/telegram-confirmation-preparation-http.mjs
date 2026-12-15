// REVIEW ONLY. No live route, runtime grant or account mutation.
// The attempt-bound service is the only permitted preparation dependency.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const valid=s=>s?.verified===true&&s.active===true&&uuid(s.userId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const clock=t=>Number.isSafeInteger(t)&&t>=0;
function parse(v){
 if(!v||!uuid(v.attemptId)||!['link','unlink','preferences'].includes(v.operation))return null;
 const keys=['attemptId','operation',...(v.operation==='link'?['initData']:v.operation==='preferences'?['enabled','locale']:[])];
 if(!exact(v,keys))return null;
 if(v.operation==='link'&&(typeof v.initData!=='string'||!v.initData||v.initData.length>8192))return null;
 if(v.operation==='preferences'&&(typeof v.enabled!=='boolean'||!['en','km','zh'].includes(v.locale)))return null;
 return Object.freeze({...v});
}
function details(d,v){
 if(d?.operation!==v.operation)return null;
 if(v.operation==='link'){
  if(!exact(d,['operation','telegramUserId'])||typeof d.telegramUserId!=='string'||!/^[1-9][0-9]{0,15}$/.test(d.telegramUserId)||BigInt(d.telegramUserId)>9007199254740991n)return null;
  return {operation:v.operation,telegramUserId:d.telegramUserId};
 }
 if(v.operation==='preferences'){
  if(!exact(d,['operation','enabled','locale'])||d.enabled!==v.enabled||d.locale!==v.locale)return null;
  return {operation:v.operation,enabled:v.enabled,locale:v.locale};
 }
 return exact(d,['operation'])?{operation:v.operation}:null;
}
export function createTelegramPreparationHandler({enabled=false,origin,verifySession,admit,prepareAttempt,now=Date.now}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,prepareAttempt,now].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/telegram/prepare-attempt')return reply(404,{status:'not_found'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length<20||credential.length>8192)return reply(401,{status:'unauthorized'});
  let dispatched=false;
  try{
   const s=await verifySession(credential);if(!valid(s))return reply(403,{status:'denied'});
   const scope=Object.freeze({userId:s.userId,sessionId:s.sessionId,role:s.role});
   const current=async()=>{const v=await verifySession(credential);return valid(v)&&Object.keys(scope).every(k=>v[k]===scope[k]);};
   let input;
   try{
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
    catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
    input=parse(JSON.parse(raw));if(!input)throw Error('Invalid preparation');
   }catch{return reply(400,{status:'invalid_request'});}
   if(!await current())return reply(403,{status:'denied'});
   if(await admit(Object.freeze({...scope,operation:'telegram-preparation-attempt-write'}))!==true)return reply(429,{status:'rate_limited'});
   if(!await current())return reply(403,{status:'denied'});
   const start=now();if(!clock(start)||!clock(start+300000)||request.signal.aborted)return reply(503,{status:'unavailable'});
   dispatched=true;
   const result=await prepareAttempt(Object.freeze({...input,credential})),r=result&&Object.freeze({...result, ...(result.details?{details:Object.freeze({...result.details})}:{})});
   if(!await current()||request.signal.aborted)return reply(503,{status:'uncertain'});
   const end=now();
   if(!clock(end)||end<start)return reply(503,{status:'uncertain'});
   // Even an exact denial does not release a browser attempt reservation.
   if(exact(r,['status'])&&r.status==='denied')return reply(409,{status:'denied'});
   if(!exact(r,['status','attemptId','challengeId','expiresAt','details'])||r.status!=='challenge'||r.attemptId!==input.attemptId||!uuid(r.challengeId)||r.challengeId===input.attemptId||!clock(r.expiresAt)||r.expiresAt<=end||r.expiresAt>start+300000)return reply(503,{status:'uncertain'});
   const d=details(r.details,input);if(!d)return reply(503,{status:'uncertain'});
   return reply(200,{status:'challenge',attemptId:input.attemptId,challengeId:r.challengeId,expiresAt:r.expiresAt,details:d});
  }catch{return reply(503,{status:dispatched?'uncertain':'unavailable'});}
 };
}
// No legacy preparation fallback, client actor fields, approval flags,
// raw errors, tokens in responses, automatic retries or live registration.
