// Review-only client; no hosted route registration or automatic retries.
// Optional tab-scoped recovery storage preserves only request identifiers.
// Server and database authorization remain mandatory.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const cursor=v=>v&&Object.keys(v).sort().join(',')==='created_at,id'&&uuid(v.id)&&stamp(v.created_at);
const before=(a,b)=>a.created_at<b.created_at||(a.created_at===b.created_at&&a.id<b.id);
const bodyValid=v=>typeof v==='string'&&v.trim().length>0&&[...v].length<=2000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v);
const active=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&['candidate','employer'].includes(s.role)&&s.verified===true;
const tokenValid=v=>typeof v==='string'&&v.length<=16384&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
const message=(m,applicationId,senders)=>{
 if(!uuid(m?.id)||m.application_id!==applicationId||!senders.includes(m.sender_id)||!bodyValid(m.body)||!stamp(m.created_at))throw Error('Invalid message');
 return Object.freeze({id:m.id,application_id:m.application_id,sender_id:m.sender_id,body:m.body,created_at:m.created_at});
};
async function json(response,guard,max){
 if(!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Invalid response');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
 try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>max)throw Error('Response too large');text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
}
// Same-tab observers share only a scoped change signal, never message bodies.
const receiptListeners=new WeakMap();
function listeners(storage){
 let set=receiptListeners.get(storage);if(!set){set=new Set();receiptListeners.set(storage,set);}return set;
}
function notifyReceipt(storage,key){
 for(const listener of [...listeners(storage)]){try{listener(key);}catch{}}
}
export function createApplicationMessagingClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch,newId=()=>globalThis.crypto.randomUUID(),recoveryStorage=null}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl,newId].some(f=>typeof f!=='function'))throw Error('Trusted communication client required');
 // Optional tab-scoped storage contains UUIDs only, never message text or JWT.
 // Pending identifiers survive reload and are not displayed to other accounts.
 // A broken or corrupted storage implementation fails closed.
 const durable=recoveryStorage!==null;
 if(durable&&['getItem','setItem','removeItem'].some(k=>typeof recoveryStorage?.[k]!=='function'))throw Error('Invalid recovery storage');
 let identity=null,operation=null;const uncertain=new Map();
 const storageKey=(s,applicationId)=>'pkaa:message-receipt:v1:'+s.owner+':'+s.role+':'+applicationId;
 function lookup(applicationId){
  const memory=uncertain.get(applicationId)||null;
  if(!durable)return memory;
  const s=getSession();if(!active(s))throw Error('Recovery scope unavailable');
  const stored=recoveryStorage.getItem(storageKey(s,applicationId));
  if(stored!==null&&!uuid(stored))throw Error('Invalid pending receipt');
  if(memory&&stored&&memory!==stored)throw Error('Pending receipt conflict');
  // Shared durable storage is authoritative across mounted workspaces.
  if(stored===null)uncertain.delete(applicationId);
  return stored;
 }
 function remember(applicationId,requestId,s){
  if(durable){
   const key=storageKey(s,applicationId);
   if(recoveryStorage.getItem(key)!==null)throw Error('Pending receipt exists');
   recoveryStorage.setItem(key,requestId);
   if(recoveryStorage.getItem(key)!==requestId)throw Error('Pending receipt not retained');
  }
  uncertain.set(applicationId,requestId);
  if(durable)notifyReceipt(recoveryStorage,storageKey(s,applicationId));
 }
 function clearReceipt(applicationId,requestId,s){
  if(durable){
   const key=storageKey(s,applicationId);
   if(recoveryStorage.getItem(key)!==requestId)throw Error('Pending receipt changed');
   recoveryStorage.removeItem(key);
   if(recoveryStorage.getItem(key)!==null)throw Error('Pending receipt not cleared');
  }
  uncertain.delete(applicationId);
  if(durable)notifyReceipt(recoveryStorage,storageKey(s,applicationId));
 }
 function sync(){
  const s=getSession(),next=enabled===true&&active(s)?s.owner+':'+s.generation+':'+s.role:null;
  if(next!==identity){operation?.abort();operation=null;uncertain.clear();identity=next;}
  return next!==null;
 }
 function begin(){
  if(!sync()||operation)throw Error('Communication unavailable or busy');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Communication session changed');return getSession();};
  return {controller,guard,finish:()=>{if(operation===controller)operation=null;}};
 }
 async function transport(path,input,op,onSend=()=>{}){
  await ensureSession();const s=op.guard();if(!tokenValid(s.accessToken))throw Error('Credential unavailable');
  onSend();
  const response=await fetchImpl(origin+path,{method:'POST',headers:{Authorization:'Bearer '+s.accessToken,'Content-Type':'application/json'},body:JSON.stringify(input),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:op.controller.signal});
  op.guard();return response;
 }
 async function thread({applicationId,before:older=null,limit=25}={}){
  if(!uuid(applicationId)||!Number.isInteger(limit)||limit<1||limit>50||(older!==null&&!cursor(older)))throw Error('Invalid thread request');
  const op=begin();
  try{
   const response=await transport('/communication/application-thread',{applicationId,before:older,limit},op);
   if(response.status!==200)throw Error('Thread unavailable');
   const data=await json(response,op.guard,750000),s=op.guard();
   if(data?.status!=='ok'||data.applicationId!==applicationId||!uuid(data.participantId)||data.participantId===s.owner||typeof data.hasEarlier!=='boolean'||!Array.isArray(data.messages)||data.messages.length>limit)throw Error('Invalid thread page');
   const seen=new Set();let previous=null;
   const messages=data.messages.map(m=>{
    const row=message(m,applicationId,[s.owner,data.participantId]);
    if(seen.has(row.id)||(previous&&!before(previous,row))||(older&&!before(row,older)))throw Error('Invalid page order');
    seen.add(row.id);previous=row;return row;
   });
   if(data.hasEarlier?(messages.length!==limit||!cursor(data.nextCursor)||data.nextCursor.id!==messages[0].id||data.nextCursor.created_at!==messages[0].created_at):data.nextCursor!==null)throw Error('Invalid next cursor');
   return Object.freeze({applicationId,owner:s.owner,generation:s.generation,participantId:data.participantId,messages:Object.freeze(messages),hasEarlier:data.hasEarlier,nextCursor:data.nextCursor?Object.freeze({...data.nextCursor}):null});
  }catch{throw Error('Conversation unavailable');}finally{op.finish();}
 }
 async function send({applicationId,body}={}){
  if(!uuid(applicationId)||!bodyValid(body))throw Error('Invalid message');
  if(!sync()||lookup(applicationId)||uncertain.size>=50)throw Error('Review unconfirmed message before sending again');
  const requestId=newId();if(!uuid(requestId))throw Error('Request identity unavailable');
  const op=begin();let attempted=false;
  try{
   const response=await transport('/communication/application-messages',{applicationId,requestId,body},op,()=>{remember(applicationId,requestId,op.guard());attempted=true;});
   if(response.status!==200&&response.status!==201)throw Error('Message outcome unconfirmed');
   const data=await json(response,op.guard,32768),s=op.guard();
   if(data?.status!=='recorded'||data.requestId!==requestId||data.deliveryConfirmed!==false||data.readConfirmed!==false)throw Error('Message outcome unconfirmed');
   const row=message(data.message,applicationId,[s.owner]);if(row.body!==body)throw Error('Message outcome unconfirmed');
   clearReceipt(applicationId,requestId,s);
   return Object.freeze({requestId,message:row,deliveryConfirmed:false,readConfirmed:false});
  }catch{throw Error(attempted?'Message outcome unconfirmed; review conversation before further sends':'Message unavailable');}finally{op.finish();}
 }
 async function recover(applicationId){
  if(!uuid(applicationId)||!sync())throw Error('Recovery unavailable');
  const requestId=lookup(applicationId);if(!uuid(requestId))throw Error('No pending receipt');
  const op=begin();
  try{
   const response=await transport('/communication/application-receipt',{applicationId,requestId},op);
   if(response.status!==200)throw Error('Receipt unavailable');
   const data=await json(response,op.guard,8192),s=op.guard();
   if(data?.applicationId!==applicationId||data.requestId!==requestId||!['recorded','unconfirmed'].includes(data.status)||(data.status==='recorded'?!uuid(data.messageId):data.messageId!==null)||data.deliveryConfirmed!==false||data.readConfirmed!==false)throw Error('Receipt unavailable');
   if(data.status==='recorded')clearReceipt(applicationId,requestId,s);
   return Object.freeze({status:data.status,applicationId,requestId,messageId:data.messageId,deliveryConfirmed:false,readConfirmed:false});
  }catch{throw Error('Receipt unconfirmed; do not resend');}finally{op.finish();}
 }
 function pending(applicationId){if(!uuid(applicationId)||!sync())return null;try{return lookup(applicationId);}catch{return 'unavailable';}}
 function subscribe(applicationId,callback){
  if(!uuid(applicationId)||typeof callback!=='function')throw Error('Invalid receipt observer');
  if(!durable)return ()=>{};
  const set=listeners(recoveryStorage),listener=key=>{
   const s=getSession();
   if(enabled!==true||!active(s)||key!==storageKey(s,applicationId))return;
   try{lookup(applicationId);}catch{}
   callback();
  };
  set.add(listener);return ()=>set.delete(listener);
 }
 return Object.freeze({thread,send,pending,sync,recover,subscribe});
}
