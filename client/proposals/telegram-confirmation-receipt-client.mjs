// REVIEW ONLY. Historical lookup only. No storage, polling, retry or mutation.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identity=s=>s?.verified===true&&uuid(s.owner)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role)&&Number.isSafeInteger(s.generation)&&s.generation>=0?[s.owner,s.sessionId,s.role,s.generation].join(':'):null;
const unavailable=()=>Object.freeze({status:'unavailable'});
const fields=['status','challengeId','historicalOnly','retryAuthorized','accountChangeConfirmed'];
export function createTelegramConfirmationReceiptClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 let pending=null,dead=false;
 const configured=enabled===true&&typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)&&[getSession,ensureSession,fetchImpl].every(f=>typeof f==='function');
 function sync(){
  const key=!dead&&configured?identity(getSession()):null;
  if(pending&&pending.key!==key){pending.controller.abort();pending=null;}
  return Boolean(key);
 }
 async function lookup(input,signal){
  if(!sync()||pending||!input||typeof input!=='object'||Array.isArray(input)||Reflect.ownKeys(input).length!==1||!Object.hasOwn(input,'challengeId')||!uuid(input.challengeId)||signal?.aborted)return unavailable();
  const challengeId=input.challengeId,p={key:identity(getSession()),controller:new AbortController()};
  if(!p.key)return unavailable();
  pending=p;
  const abort=()=>p.controller.abort();
  const guard=()=>{if(dead||pending!==p||p.controller.signal.aborted||identity(getSession())!==p.key)throw Error('Receipt unavailable');return getSession();};
  try{
   signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted)abort();
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length<20||token.length>8192||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return unavailable();
   const response=await fetchImpl(origin+'/telegram/confirmation-receipt',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({challengeId}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:p.controller.signal});
   guard();
   if(response?.status!==200||response.redirected||!response.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(response.headers.get('content-type')||''))return unavailable();
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Receipt unavailable');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
   guard();
   const r=JSON.parse(raw);
   if(!r||typeof r!=='object'||Array.isArray(r)||Reflect.ownKeys(r).length!==fields.length||fields.some(k=>!Object.hasOwn(r,k))||
    !['confirmation-recorded','unconfirmed'].includes(r.status)||r.challengeId!==challengeId||
    r.historicalOnly!==true||r.retryAuthorized!==false||r.accountChangeConfirmed!==false)return unavailable();
   return Object.freeze({status:r.status,challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
  }catch{return unavailable();}
  finally{signal?.removeEventListener('abort',abort);if(pending===p)pending=null;}
 }
 function destroy(){dead=true;pending?.controller.abort();pending=null;}
 return Object.freeze({lookup,sync,destroy});
}
// A positive receipt is historical evidence, not authorization to execute or
// repeat an operation. The recovery controller remains separately reviewed.
