// REVIEW ONLY. The caller must persist the exact attempt reservation before
// dispatch. This client never generates an attempt or retries a submission.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identity=s=>s?.verified===true&&uuid(s.owner)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role)&&Number.isSafeInteger(s.generation)&&s.generation>=0?[s.owner,s.sessionId,s.role,s.generation].join(':'):null;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0;
const status=s=>Object.freeze({status:s});
function parse(v){
 if(!v||!uuid(v.attemptId)||!['link','unlink','preferences'].includes(v.operation))return null;
 if(!exact(v,['attemptId','operation',...(v.operation==='link'?['initData']:v.operation==='preferences'?['enabled','locale']:[])]))return null;
 if(v.operation==='link'&&(typeof v.initData!=='string'||!v.initData||v.initData.length>8192))return null;
 if(v.operation==='preferences'&&(typeof v.enabled!=='boolean'||!['en','km','zh'].includes(v.locale)))return null;
 return Object.freeze({...v});
}
function details(d,v){
 if(d?.operation!==v.operation)return null;
 if(v.operation==='link'){
  if(!exact(d,['operation','telegramUserId'])||typeof d.telegramUserId!=='string'||!/^[1-9][0-9]{0,15}$/.test(d.telegramUserId)||BigInt(d.telegramUserId)>9007199254740991n)return null;
  return Object.freeze({operation:v.operation,telegramUserId:d.telegramUserId});
 }
 if(v.operation==='preferences'){
  if(!exact(d,['operation','enabled','locale'])||d.enabled!==v.enabled||d.locale!==v.locale)return null;
  return Object.freeze({operation:v.operation,enabled:v.enabled,locale:v.locale});
 }
 return exact(d,['operation'])?Object.freeze({operation:v.operation}):null;
}
export function createTelegramPreparationClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch,now=Date.now}={}){
 let pending=null,dead=false;
 const configured=enabled===true&&typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)&&[getSession,ensureSession,fetchImpl,now].every(f=>typeof f==='function');
 function sync(){
  const key=!dead&&configured?identity(getSession()):null;
  if(pending&&pending.key!==key){pending.controller.abort();pending=null;}
  return Boolean(key);
 }
 async function prepareAttempt(input,signal){
  if(!sync()||pending||signal?.aborted)return status('unavailable');
  const v=parse(input);if(!v)return status('unavailable');
  const p={key:identity(getSession()),controller:new AbortController()};
  if(!p.key)return status('unavailable');
  pending=p;let dispatched=false;
  const abort=()=>p.controller.abort();
  const guard=()=>{if(dead||pending!==p||p.controller.signal.aborted||identity(getSession())!==p.key)throw Error('Preparation unavailable');return getSession();};
  try{
   signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
   const start=now();if(!clock(start)||!clock(start+300000))return status('unavailable');
   await ensureSession();const token=guard().accessToken;
   const stamp=now();
   if(!clock(stamp)||stamp<start||stamp>=start+300000||typeof token!=='string'||token.length<20||token.length>8192||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return status('unavailable');
   dispatched=true;
   const response=await fetchImpl(origin+'/telegram/prepare-attempt',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(v),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:p.controller.signal});
   guard();
   // A non-success response cannot prove that an earlier attempt did not commit.
   if(response?.status!==200||response.redirected||!response.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(response.headers.get('content-type')||''))return status('uncertain');
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Preparation unavailable');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
   guard();const r=JSON.parse(raw),end=now();
   if(!exact(r,['status','attemptId','challengeId','expiresAt','details'])||r.status!=='challenge'||r.attemptId!==v.attemptId||!uuid(r.challengeId)||r.challengeId===v.attemptId||!clock(end)||end<stamp||!clock(r.expiresAt)||r.expiresAt<=end||r.expiresAt>start+300000)return status('uncertain');
   const d=details(r.details,v);if(!d)return status('uncertain');
   return Object.freeze({status:'challenge',attemptId:v.attemptId,challengeId:r.challengeId,expiresAt:r.expiresAt,details:d});
  }catch{return status(dispatched?'uncertain':'unavailable');}
  finally{signal?.removeEventListener('abort',abort);if(pending===p)pending=null;}
 }
 function destroy(){dead=true;pending?.controller.abort();pending=null;}
 return Object.freeze({prepareAttempt,sync,destroy});
}
// No token storage, legacy fallback, account mutation or automatic retry.
