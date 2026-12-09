// REVIEW ONLY. No hosted route or runtime activation.
// Submission resolves existing independent approval; this endpoint does not
// create evidence, issue reauthentication proofs or mutate Telegram accounts.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const valid=s=>s?.verified===true&&s.active===true&&uuid(s.userId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(code,body)=>new Response(JSON.stringify(body),{status:code,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
function parse(v){
 if(!v||!uuid(v.challengeId)||!['link','unlink','preferences'].includes(v.operation))return null;
 const keys=['challengeId','operation',...(v.operation==='link'?['initData']:v.operation==='preferences'?['enabled','locale']:[])];
 if(!exact(v,keys))return null;
 if(v.operation==='link'&&(typeof v.initData!=='string'||!v.initData||v.initData.length>8192))return null;
 if(v.operation==='preferences'&&(typeof v.enabled!=='boolean'||!['en','km','zh'].includes(v.locale)))return null;
 return Object.freeze({...v});
}
export function createTelegramTrustedApprovalHandler({enabled=false,origin,verifySession,admit,submitApproval,now=Date.now}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,submitApproval,now].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/telegram/confirm-challenge')return reply(404,{status:'not_found'});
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
    input=parse(JSON.parse(raw));if(!input)throw Error('Invalid confirmation');
   }catch{return reply(400,{status:'invalid_request'});}
   if(!await current())return reply(403,{status:'denied'});
   // Required durable, authenticated admission dependency; no in-memory fallback.
   if(await admit(Object.freeze({...scope,operation:'telegram-confirmation-challenge-write'}))!==true)return reply(429,{status:'rate_limited'});
   if(!await current())return reply(403,{status:'denied'});
   const start=now();if(!clock(start)||!clock(start+300000)||request.signal.aborted)return reply(503,{status:'unavailable'});
   dispatched=true;
   const result=await submitApproval(Object.freeze({...input,credential})),r=result&&Object.freeze({...result});
   if(!await current()||request.signal.aborted)return reply(503,{status:'uncertain'});
   const end=now();
   // All non-success results after dispatch are uncertain for recovery.
   // Even a denial does not prove an earlier submission failed to commit.
   if(!exact(r,['status','confirmationId','expiresAt'])||r.status!=='confirmed'||r.confirmationId!==input.challengeId||
    !clock(end)||end<start||!clock(r.expiresAt)||r.expiresAt<=end||r.expiresAt>start+300000)return reply(503,{status:'uncertain'});
   return reply(200,{status:'confirmed',confirmationId:input.challengeId,expiresAt:r.expiresAt});
  }catch{return reply(503,{status:dispatched?'uncertain':'unavailable'});}
 };
}
// No browser-supplied approval reference, consent boolean, digest, actor,
// cookie fallback, retry, raw error or credential in response.
