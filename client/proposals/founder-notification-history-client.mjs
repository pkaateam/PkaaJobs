// Founder-only notification audit browser client. No delivery or retry operations.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const kinds=['ci_result','security_alert','infrastructure_alert','daily_report'],outcomes=['claimed','delivered','not_sent','uncertain'];
const flags=Object.freeze({deliveryEnabled:false,retryEnabled:false,mutationEnabled:false});
const cursorValid=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===2&&Object.hasOwn(v,'receiptId')&&Object.hasOwn(v,'createdAt')&&id(v.receiptId)&&stamp(v.createdAt);
const before=(a,b)=>a.createdAt<b.createdAt||a.createdAt===b.createdAt&&a.receiptId<b.receiptId;
function filterOf(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['limit','cursor','outcome','kind'].includes(k)))throw Error('Invalid notification filter');
 const {limit=25,cursor=null,outcome=null,kind=null}=input;
 if(!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&!cursorValid(cursor)||outcome!==null&&!outcomes.includes(outcome)||kind!==null&&!kinds.includes(kind))throw Error('Invalid notification filter');
 return Object.freeze({limit,cursor:cursor?Object.freeze({receiptId:cursor.receiptId,createdAt:cursor.createdAt}):null,outcome,kind});
}
export function projectFounderNotificationPage(page,filter={}){
 const f=filterOf(filter);
 if(!page||!Object.keys(flags).every(k=>page[k]===false)||!Array.isArray(page.records)||page.records.length>f.limit)throw Error('Invalid notification page');
 const receipts=new Set(),events=new Set();let previous=f.cursor;
 const records=page.records.map(r=>{
  if(!id(r?.receiptId)||!id(r.eventId)||receipts.has(r.receiptId)||events.has(r.eventId)||!kinds.includes(r.kind)||!outcomes.includes(r.outcome)||!stamp(r.createdAt)||r.authorizedAt!==null&&(!stamp(r.authorizedAt)||r.authorizedAt<r.createdAt)||['delivered','uncertain'].includes(r.outcome)&&r.authorizedAt===null||r.manualReviewRequired!==['claimed','uncertain'].includes(r.outcome)||f.outcome!==null&&r.outcome!==f.outcome||f.kind!==null&&r.kind!==f.kind||previous&&!before(r,previous)||Object.hasOwn(r,'botRole')&&r.botRole!=='founder')throw Error('Invalid notification receipt');
  receipts.add(r.receiptId);events.add(r.eventId);previous={receiptId:r.receiptId,createdAt:r.createdAt};
  return Object.freeze({receiptId:r.receiptId,eventId:r.eventId,kind:r.kind,outcome:r.outcome,createdAt:r.createdAt,authorizedAt:r.authorizedAt,manualReviewRequired:r.manualReviewRequired});
 });
 if(page.nextCursor!==null&&(!cursorValid(page.nextCursor)||records.length!==f.limit||page.nextCursor.receiptId!==previous?.receiptId||page.nextCursor.createdAt!==previous?.createdAt))throw Error('Invalid notification cursor');
 return Object.freeze({records:Object.freeze(records),nextCursor:page.nextCursor===null?null:Object.freeze({...previous}),...flags});
}
export function createFounderNotificationHistoryClient({enabled=false,origin,founderId,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted notification history configuration required');
 let identity=null,operation=null;
 function sync(){const s=getSession(),next=enabled===true&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;if(!next||next!==identity){operation?.abort();operation=null;identity=next;}return Boolean(next);}
 async function history(filter={}){
  const body=filterOf(filter);if(!sync())throw Error('Notification history unavailable');
  operation?.abort();const controller=new AbortController(),original=identity;operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Founder session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
   const response=await fetchImpl(origin+'/business-admin/notification-history',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('History unavailable');
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>65536)throw Error('History too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
   guard();const data=JSON.parse(raw);if(data?.status!=='ok')throw Error('History unavailable');return projectFounderNotificationPage(data.page,body);
  }catch{throw Error('Notification history unavailable');}finally{if(operation===controller)operation=null;}
 }
 return Object.freeze({sync,history});
}

// Export the validated displayed page only. No free text, account IDs, receipt IDs,
// event IDs, credentials or Telegram message bodies are written to disk.
export function exportFounderNotificationCsv(page,filter={}){
 const checked=projectFounderNotificationPage(page,filter);
 const lines=['scope,category,recorded_outcome,reserved_at_utc,authorized_at_utc,manual_review_required'];
 for(const r of checked.records)lines.push(['displayed_page_only',r.kind,r.outcome,r.createdAt,r.authorizedAt??'',r.manualReviewRequired?'true':'false'].join(','));
 return Object.freeze({filename:'pkaajobs-founder-notification-page.csv',content:lines.join('\r\n')+'\r\n',recordCount:checked.records.length});
}
