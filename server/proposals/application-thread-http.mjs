// Review-only thread retrieval; not registered in the hosted router.
// readPage must enforce current session, participant role and application ownership
// in the data layer using the caller credential, never a browser-supplied owner.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const cursor=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')==='created_at,id'&&uuid(v.id)&&stamp(v.created_at);
const before=(a,b)=>a.created_at<b.created_at||(a.created_at===b.created_at&&a.id<b.id);
const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createApplicationThreadHandler({enabled=false,origin,verifySession,admit,readPage}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,readPage].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/communication/application-thread')return reply(404,{status:'not_found'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  try{
   const session=await verifySession(credential);
   if(!valid(session))return reply(403,{status:'denied'});
   const {ownerId,sessionId,role}=session;
   let input;
   try{
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512){await reader.cancel();throw Error('Too large');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(!input||Object.keys(input).sort().join(',')!=='applicationId,before,limit'||!uuid(input.applicationId)||!Number.isInteger(input.limit)||input.limit<1||input.limit>50||(input.before!==null&&!cursor(input.before)))throw Error('Invalid request');
   }catch{return reply(400,{status:'invalid_request'});}
   if(await admit({ownerId,sessionId,operation:'application-thread-read'})!==true)return reply(429,{status:'rate_limited'});
   const current=async()=>{const s=await verifySession(credential);return valid(s)&&s.ownerId===ownerId&&s.sessionId===sessionId&&s.role===role;};
   if(!await current())return reply(403,{status:'denied'});
   const page=await readPage({credential,ownerId,sessionId,role,applicationId:input.applicationId,before:input.before,limit:input.limit+1});
   if(!await current())return reply(403,{status:'denied'});
   if(!page||page.ownerId!==ownerId||page.applicationId!==input.applicationId)return reply(404,{status:'not_found'});
   if(!uuid(page.participantId)||page.participantId===ownerId||!Array.isArray(page.messages)||page.messages.length>input.limit+1)return reply(503,{status:'unavailable'});
   const seen=new Set();let previous=input.before;
   const rows=page.messages.map(m=>{
    if(!uuid(m?.id)||seen.has(m.id)||m.application_id!==input.applicationId||![ownerId,page.participantId].includes(m.sender_id)||typeof m.body!=='string'||!m.body.trim()||[...m.body].length>2000||!stamp(m.created_at)||previous&&!before(m,previous))throw Error('Invalid page');
    seen.add(m.id);previous=m;return {id:m.id,application_id:m.application_id,sender_id:m.sender_id,body:m.body,created_at:m.created_at};
   });
   const hasEarlier=rows.length>input.limit,selected=rows.slice(0,input.limit),last=selected.at(-1);
   return reply(200,{status:'ok',applicationId:input.applicationId,participantId:page.participantId,messages:selected.reverse(),hasEarlier,nextCursor:hasEarlier?{id:last.id,created_at:last.created_at}:null});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
