// Review-only safety client. No automatic mutation retry or direct table access.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const key=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
const categories=['spam','harassment','fraud','inappropriate','other'];
const validReason=v=>typeof v==='string'&&v.trim()&&[...v].length<=1000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v);
export function createApplicationSafetyClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted safety configuration required');
 return async function request(thread,action,{messageId,category,reason,signal}={}){
  const s=getSession(),original=key(s);
  if(enabled!==true||!original||!thread||thread.owner!==s.owner||thread.generation!==s.generation||!id(thread.applicationId)||!id(thread.participantId)||thread.participantId===s.owner||!['status','block','unblock','report'].includes(action))throw Error('Safety unavailable');
  const input={action,applicationId:thread.applicationId};
  if(action==='report'){
   if(!id(messageId)||!categories.includes(category)||!validReason(reason)||!Array.isArray(thread.messages)||!thread.messages.some(m=>m.id===messageId&&m.application_id===thread.applicationId&&m.sender_id===thread.participantId))throw Error('Invalid report');
   Object.assign(input,{messageId,category,reason});
  }
  const guard=()=>{const current=getSession();if(signal?.aborted||key(current)!==original)throw Error('Session changed');return current;};
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  const response=await fetchImpl(origin+'/communication/application-safety',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();
  if(![200,409].includes(response.status)||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Safety outcome unconfirmed');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>8192)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
  const r=JSON.parse(raw);guard();
  if(action==='report'&&response.status===409&&r?.status==='report_exists')return {status:'report_exists'};
  if(response.status!==200||r?.applicationId!==thread.applicationId)throw Error('Safety outcome unconfirmed');
  if(action==='report'){
   if(r.status!=='recorded'||r.messageId!==messageId||!id(r.reportId))throw Error('Report unconfirmed');
   return {status:'recorded',reportId:r.reportId};
  }
  if(r.status!=='ok'||typeof r.ownBlocked!=='boolean'||action==='block'&&!r.ownBlocked||action==='unblock'&&r.ownBlocked)throw Error('Block state unconfirmed');
  return {status:'ok',ownBlocked:r.ownBlocked};
 };
}
