// Review-only client; no hosted route registration, local storage or automatic retries.
// Server and database authorization remain mandatory. Unconfirmed sends are
// locked in memory for this identity until separately reconciled; reload is not durable.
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
export function createApplicationMessagingClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch,newId=()=>globalThis.crypto.randomUUID()}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl,newId].some(f=>typeof f!=='function'))throw Error('Trusted communication client required');
 let identity=null,operation=null;const uncertain=new Map();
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
  if(!sync()||uncertain.has(applicationId)||uncertain.size>=50)throw Error('Review unconfirmed message before sending again');
  const requestId=newId();if(!uuid(requestId))throw Error('Request identity unavailable');
  const op=begin();let attempted=false;
  try{
   const response=await transport('/communication/application-messages',{applicationId,requestId,body},op,()=>{uncertain.set(applicationId,requestId);attempted=true;});
   if(response.status===429){
    const rejection=await json(response,op.guard,1024);
    op.guard();
    // Only the pre-transaction response can confirm this attempt never ran.
    if(rejection?.status==='rate_limited'&&rejection.submitted===false&&rejection.requestId===requestId){
     uncertain.delete(applicationId);
     attempted=false;
    }
    throw Error('Rate limited');
   }
   if(response.status!==200&&response.status!==201)throw Error('Message outcome unconfirmed');
   const data=await json(response,op.guard,32768),s=op.guard();
   if(data?.status!=='recorded'||data.requestId!==requestId||data.deliveryConfirmed!==false||data.readConfirmed!==false)throw Error('Message outcome unconfirmed');
   const row=message(data.message,applicationId,[s.owner]);if(row.body!==body)throw Error('Message outcome unconfirmed');
   uncertain.delete(applicationId);
   return Object.freeze({requestId,message:row,deliveryConfirmed:false,readConfirmed:false});
  }catch{throw Error(attempted?'Message outcome unconfirmed; review conversation before further sends':'Message unavailable');}finally{op.finish();}
 }
 function pending(applicationId){if(!uuid(applicationId)||!sync())return null;return uncertain.get(applicationId)||null;}
 return Object.freeze({thread,send,pending,sync});
}
