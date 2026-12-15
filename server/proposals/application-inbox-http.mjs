// Review only: no route registration or hosted activation.
// readInbox and markRead must independently enforce the live session and
// participant authorization in a least-privilege database transaction.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const cursor=v=>v&&Object.keys(v).sort().join(',')==='created_at,id'&&uuid(v.id)&&stamp(v.created_at);
const before=(a,b)=>a.created_at<b.created_at||(a.created_at===b.created_at&&a.id<b.id);
const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createApplicationInboxHandler({enabled=false,origin,verifySession,admit,readInbox,markRead}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,readInbox,markRead].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  const marking=url.pathname==='/communication/application-read';
  if(!marking&&url.pathname!=='/communication/application-inbox')return reply(404,{status:'not_found'});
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
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(!input)throw Error('Invalid request');
    if(marking){
     if(Object.keys(input).sort().join(',')!=='applicationId,messageIds'||!uuid(input.applicationId)||!Array.isArray(input.messageIds)||input.messageIds.length<1||input.messageIds.length>50||!input.messageIds.every(uuid)||new Set(input.messageIds).size!==input.messageIds.length)throw Error('Invalid read batch');
    }else if(Object.keys(input).sort().join(',')!=='before,limit'||!Number.isInteger(input.limit)||input.limit<1||input.limit>49||(input.before!==null&&!cursor(input.before)))throw Error('Invalid page');
   }catch{return reply(400,{status:'invalid_request'});}
   if(await admit({ownerId,sessionId,operation:marking?'application-read-mark':'application-inbox-read'})!==true)return reply(429,{status:'rate_limited'});
   const current=async()=>{const s=await verifySession(credential);return valid(s)&&s.ownerId===ownerId&&s.sessionId===sessionId&&s.role===role;};
   if(!await current())return reply(403,{status:'denied'});
   const scope={credential,ownerId,sessionId,role};
   if(marking){
    attempted=true;
    const r=await markRead({...scope,applicationId:input.applicationId,messageIds:input.messageIds});
    if(!await current())return reply(503,{status:'outcome_unconfirmed'});
    if(r?.status==='denied')return reply(403,{status:'denied'});
    if(r?.status!=='recorded'||r.ownerId!==ownerId||r.applicationId!==input.applicationId||!Number.isInteger(r.marked)||r.marked<0||r.marked>input.messageIds.length)throw Error('Invalid read result');
    return reply(200,{status:'recorded',applicationId:input.applicationId,marked:r.marked});
   }
   const page=await readInbox({...scope,before:input.before,limit:input.limit+1});
   if(!await current())return reply(403,{status:'denied'});
   if(!page||page.ownerId!==ownerId||!Array.isArray(page.rows)||page.rows.length>input.limit+1)throw Error('Invalid inbox');
   const seen=new Set();let previous=input.before;
   const rows=page.rows.map(r=>{
    const key={id:r?.last_message_id,created_at:r?.last_message_at};
    if(!uuid(r?.application_id)||seen.has(r.application_id)||!cursor(key)||!Number.isSafeInteger(r.unread_count)||r.unread_count<0||(previous&&!before(key,previous)))throw Error('Invalid inbox row');
    seen.add(r.application_id);previous=key;
    return {application_id:r.application_id,last_message_id:key.id,last_message_at:key.created_at,unread_count:r.unread_count};
   });
   const hasMore=rows.length>input.limit,selected=rows.slice(0,input.limit),last=selected.at(-1);
   return reply(200,{status:'ok',rows:selected,hasMore,nextCursor:hasMore?{id:last.last_message_id,created_at:last.last_message_at}:null});
  }catch{return reply(503,{status:attempted?'outcome_unconfirmed':'unavailable'});}
 };
}
