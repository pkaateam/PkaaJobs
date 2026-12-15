// Review-only administration contract. No deployed route or suspension action.
// Dependencies must independently enforce live administrator session and scope.
// resolve must atomically transition a pending report and persist its audit event.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const cursor=v=>exact(v,['id','created_at'])&&uuid(v.id)&&stamp(v.created_at);
const before=(a,b)=>a.created_at<b.created_at||(a.created_at===b.created_at&&a.id<b.id);
const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId)&&s.role==='admin';
const categories=['spam','harassment','fraud','inappropriate','other'],states=['pending','resolved','dismissed'];
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&[...v].length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const routes={'/communication-admin/reports':'list','/communication-admin/evidence':'evidence','/communication-admin/decisions':'resolve','/communication-admin/audit':'audit'};
export function createApplicationModerationHandler({enabled=false,origin,verifySession,admit,list,evidence,resolve,audit}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,list,evidence,resolve,audit].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(!Object.hasOwn(routes,url.pathname))return reply(404,{status:'not_found'});
  const kind=routes[url.pathname];
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  let attempted=false;
  try{
   const session=await verifySession(credential);
   if(!valid(session))return reply(403,{status:'denied'});
   const {ownerId,sessionId}=session;
   let input;
   try{
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(kind==='list'){
     if(!exact(input,['status','category','before','limit'])||input.status!==null&&!states.includes(input.status)||input.category!==null&&!categories.includes(input.category)||input.before!==null&&!cursor(input.before)||!Number.isInteger(input.limit)||input.limit<1||input.limit>49)throw Error('Invalid filters');
    }else if(kind==='resolve'){
     if(!exact(input,['reportId','decision','reason','confirmation'])||!uuid(input.reportId)||!['resolved','dismissed'].includes(input.decision)||!text(input.reason,1000)||input.confirmation!==true)throw Error('Invalid decision');
    }else if(!exact(input,['reportId'])||!uuid(input.reportId))throw Error('Invalid report');
   }catch{return reply(400,{status:'invalid_request'});}
   if(await admit({ownerId,sessionId,operation:'application-moderation-'+kind})!==true)return reply(429,{status:'rate_limited'});
   const current=async()=>{const s=await verifySession(credential);return valid(s)&&s.ownerId===ownerId&&s.sessionId===sessionId;};
   if(!await current())return reply(403,{status:'denied'});
   const scope={credential,ownerId,sessionId};
   attempted=kind==='resolve';
   const {confirmation,...data}=input;
   const r=await ({list,evidence,resolve,audit})[kind]({...scope,...data,...(kind==='list'?{limit:input.limit+1}:{})});
   if(!await current())return reply(attempted?503:403,{status:attempted?'outcome_unconfirmed':'denied'});
   if(r?.status==='denied')return reply(403,{status:'denied'});
   if(r?.status==='not_found')return reply(404,{status:'not_found'});
   if(r?.status==='conflict'&&attempted)return reply(409,{status:'review_conflict'});
   if(r?.ownerId!==ownerId)throw Error('Invalid moderator scope');
   const reviewOnly={suspensionEnabled:false,accountChanged:false,messageDeleted:false};
   if(kind==='list'){
    if(r.status!=='ok'||!Array.isArray(r.rows)||r.rows.length>input.limit+1)throw Error('Invalid queue');
    let prior=input.before;const seen=new Set();
    const rows=r.rows.map(x=>{
     const key={id:x?.id,created_at:x?.created_at};
     if(!cursor(key)||seen.has(x.id)||!uuid(x.message_id)||!categories.includes(x.category)||!states.includes(x.status)||input.status!==null&&x.status!==input.status||input.category!==null&&x.category!==input.category||prior&&!before(key,prior))throw Error('Invalid report');
     prior=key;seen.add(x.id);return {id:x.id,message_id:x.message_id,category:x.category,status:x.status,created_at:x.created_at};
    });
    const hasMore=rows.length>input.limit,selected=rows.slice(0,input.limit),last=selected.at(-1);
    return reply(200,{status:'ok',rows:selected,hasMore,nextCursor:hasMore?{id:last.id,created_at:last.created_at}:null,...reviewOnly});
   }
   if(r.reportId!==input.reportId)throw Error('Mismatched report');
   if(kind==='evidence'){
    const m=r.message;
    if(r.status!=='ok'||!uuid(m?.message_id)||!uuid(m.sender_id)||!text(m.body,2000)||!stamp(m.created_at))throw Error('Invalid evidence');
    return reply(200,{status:'ok',reportId:r.reportId,message:{message_id:m.message_id,sender_id:m.sender_id,body:m.body,created_at:m.created_at},...reviewOnly});
   }
   const event=r.event;
   if(!uuid(event?.id)||!uuid(event.reviewer_id)||event.report_id!==input.reportId||!['resolved','dismissed'].includes(event.decision)||!stamp(event.created_at))throw Error('Invalid audit event');
   if(attempted&&(r.status!=='recorded'||event.reviewer_id!==ownerId||event.decision!==input.decision||r.accountChanged!==false||r.messageDeleted!==false))throw Error('Unconfirmed review');
   if(!attempted&&r.status!=='ok')throw Error('Invalid audit response');
   return reply(200,{status:attempted?'recorded':'ok',reportId:r.reportId,event:{id:event.id,reviewer_id:event.reviewer_id,report_id:event.report_id,decision:event.decision,created_at:event.created_at},...reviewOnly});
  }catch{return reply(503,{status:attempted?'outcome_unconfirmed':'unavailable'});}
 };
}
