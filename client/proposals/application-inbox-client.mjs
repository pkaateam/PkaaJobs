// Review-only inbox client. No hosted activation, local storage or background polling.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const cursor=v=>v&&Object.keys(v).sort().join(',')==='created_at,id'&&uuid(v.id)&&stamp(v.created_at);
const before=(a,b)=>a.created_at<b.created_at||(a.created_at===b.created_at&&a.id<b.id);
const identity=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
async function decode(response,guard){
 if(!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Invalid response');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
}
export function createApplicationInboxClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted inbox configuration required');
 let ownerKey=null,operation=null;
 function sync(){
  const next=enabled===true?identity(getSession()):null;
  if(next!==ownerKey){operation?.abort();operation=null;ownerKey=next;}
  return next!==null;
 }
 async function request(path,body,validate,marking=false){
  if(!sync()||operation)throw Error('Inbox unavailable or busy');
  const original=ownerKey,controller=new AbortController();operation=controller;
  const guard=()=>{if(!sync()||original!==ownerKey||operation!==controller||controller.signal.aborted)throw Error('Session changed');return getSession();};
  let attempted=false;
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
   attempted=true;
   const response=await fetchImpl(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200)throw Error('Inbox response unavailable');
   const data=await decode(response,guard),s=guard();
   return validate(data,s);
  }catch{throw Error(marking&&attempted?'Read status unconfirmed; refresh inbox':'Inbox unavailable');}finally{if(operation===controller)operation=null;}
 }
 function list({before:older=null,limit=25}={}){
  if(!Number.isInteger(limit)||limit<1||limit>49||(older!==null&&!cursor(older)))throw Error('Invalid inbox page');
  return request('/communication/application-inbox',{before:older,limit},(data,s)=>{
   if(data?.status!=='ok'||!Array.isArray(data.rows)||data.rows.length>limit||typeof data.hasMore!=='boolean')throw Error('Invalid inbox');
   let previous=older;const seen=new Set();
   const rows=data.rows.map(r=>{
    const key={id:r?.last_message_id,created_at:r?.last_message_at};
    if(!uuid(r?.application_id)||seen.has(r.application_id)||!cursor(key)||!Number.isSafeInteger(r.unread_count)||r.unread_count<0||(previous&&!before(key,previous)))throw Error('Invalid inbox row');
    seen.add(r.application_id);previous=key;return Object.freeze({application_id:r.application_id,last_message_id:key.id,last_message_at:key.created_at,unread_count:r.unread_count});
   });
   if(data.hasMore?(rows.length!==limit||!cursor(data.nextCursor)||data.nextCursor.id!==previous.id||data.nextCursor.created_at!==previous.created_at):data.nextCursor!==null)throw Error('Invalid inbox cursor');
   return Object.freeze({owner:s.owner,generation:s.generation,role:s.role,rows:Object.freeze(rows),hasMore:data.hasMore,nextCursor:data.nextCursor?Object.freeze({...data.nextCursor}):null});
  });
 }
 function markVisibleRead(thread){
  if(!sync())throw Error('Inbox unavailable');
  const s=getSession();
  if(!thread||thread.owner!==s.owner||thread.generation!==s.generation||!uuid(thread.applicationId)||!uuid(thread.participantId)||thread.participantId===s.owner||!Array.isArray(thread.messages)||thread.messages.length>50)throw Error('Invalid thread');
  const seen=new Set(),messageIds=[];
  for(const m of thread.messages){
   if(!uuid(m?.id)||seen.has(m.id)||m.application_id!==thread.applicationId||![s.owner,thread.participantId].includes(m.sender_id))throw Error('Invalid message');
   seen.add(m.id);if(m.sender_id!==s.owner)messageIds.push(m.id);
  }
  if(!messageIds.length)return Promise.resolve(Object.freeze({applicationId:thread.applicationId,marked:0}));
  const applicationId=thread.applicationId;
  return request('/communication/application-read',{applicationId,messageIds},data=>{
   if(data?.status!=='recorded'||data.applicationId!==applicationId||!Number.isInteger(data.marked)||data.marked<0||data.marked>messageIds.length)throw Error('Invalid read result');
   return Object.freeze({applicationId,marked:data.marked});
  },true);
 }
 return Object.freeze({list,markVisibleRead,sync});
}
