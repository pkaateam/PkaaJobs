// Founder-only quote-price publication transport. No payment or public launch.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const validPrice=v=>plans.has(v?.planId)&&revision(v.revision)&&amount(v.amount)&&['USD','KHR'].includes(v.currency);
const validCursor=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===2&&Object.hasOwn(v,'event_id')&&Object.hasOwn(v,'created_at')&&id(v.event_id)&&stamp(v.created_at);
const matches=(a,b)=>['eventId','planId','revision','previousEventId','decision','amount','currency','createdAt'].every(k=>a[k]===b[k]);
async function read(response,guard){
 if(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Publication response invalid');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
}
export function createFounderPublicationClient({enabled=false,origin,founderId,getSession,ensureSession,fetchImpl=globalThis.fetch,newId=()=>globalThis.crypto.randomUUID()}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||[getSession,ensureSession,fetchImpl,newId].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 let identity=null,operation=null;const heads=new Map(),attempts=new Map();
 function sync(){
  const s=getSession(),next=enabled===true&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;
  if(next!==identity||!next){operation?.abort();operation=null;heads.clear();attempts.clear();identity=next;}
  return Boolean(next);
 }
 async function perform(path,payload,code,handle,before=()=>{}){
  if(!sync()||operation)throw Error('Publication operation unavailable');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Founder session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Founder credential unavailable');
   before();const response=await fetchImpl(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==code)throw Error('Publication response unconfirmed');
   const result=await read(response,guard);guard();return handle(result);
  }catch{throw Error('Publication operation unconfirmed; check original event history');}
  finally{if(operation===controller)operation=null;}
 }
 function project(r,planId){
  if(!validPrice(r)||r.planId!==planId||!id(r.eventId)||r.previousEventId!==null&&!id(r.previousEventId)||r.eventId===r.previousEventId||!['publish','withdraw'].includes(r.decision)||r.decision==='withdraw'&&r.previousEventId===null||!stamp(r.createdAt))throw Error('Invalid publication row');
  return Object.freeze({eventId:r.eventId,planId:r.planId,revision:r.revision,previousEventId:r.previousEventId,decision:r.decision,amount:r.amount,currency:r.currency,createdAt:r.createdAt});
 }
 async function history({planId,eventId=null,cursor=null,limit=25}={}){
  if(!plans.has(planId)||eventId!==null&&!id(eventId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&!validCursor(cursor)||eventId!==null&&cursor!==null)throw Error('Invalid publication filter');
  return perform('/business-admin/price-publication-history',{planId,eventId,cursor,limit},200,data=>{
   const p=data?.page;
   if(data?.status!=='ok'||p?.paymentActionsEnabled!==false||p.publicLaunchEnabled!==false||!Array.isArray(p.records)||p.records.length>limit||eventId!==null&&(p.records.length>1||p.nextCursor!==null))throw Error('Invalid publication page');
   const current=p.current===null?null:project(p.current,planId);
   if(current&&p.current.selectedForQuotation!==(current.decision==='publish'))throw Error('Invalid current decision');
   if(!current&&p.records.length)throw Error('Missing current decision');
   let previous=cursor;const seen=new Set();
   const records=p.records.map(raw=>{
    const r=project(raw,planId);
    if(seen.has(r.eventId)||eventId!==null&&r.eventId!==eventId||previous&&(r.createdAt>previous.created_at||r.createdAt===previous.created_at&&r.eventId>=previous.event_id)||current?.eventId===r.eventId&&!matches(current,r))throw Error('Invalid publication history');
    seen.add(r.eventId);previous={event_id:r.eventId,created_at:r.createdAt};return r;
   });
   if(current&&(eventId===current.eventId&&!seen.has(eventId)||eventId===null&&cursor===null&&!records.length))throw Error('Missing publication evidence');
   if(p.nextCursor!==null&&(!validCursor(p.nextCursor)||records.length!==limit||p.nextCursor.event_id!==previous?.event_id||p.nextCursor.created_at!==previous?.created_at))throw Error('Invalid publication cursor');
   heads.set(planId,current);
   const a=attempts.get(planId),r=eventId!==null?records[0]:null;
   if(a&&r&&r.eventId===a.eventId&&r.planId===a.planId&&r.revision===a.revision&&r.previousEventId===a.expectedPreviousEventId&&r.decision===a.decision&&r.amount===a.expectedAmount&&r.currency===a.expectedCurrency)attempts.delete(planId);
   return Object.freeze({current:current?Object.freeze({...current,selectedForQuotation:current.decision==='publish'}):null,records:Object.freeze(records),nextCursor:p.nextCursor===null?null:Object.freeze({...previous}),paymentActionsEnabled:false,publicLaunchEnabled:false});
  },()=>heads.delete(planId)); // a failed refresh must not leave an old decision head usable
 }
 async function decide({planId,revision,expectedAmount,expectedCurrency,expectedPreviousEventId,decision,confirmed=false}={}){
  if(!sync()||confirmed!==true||!validPrice({planId,revision,amount:expectedAmount,currency:expectedCurrency})||!['publish','withdraw'].includes(decision)||!heads.has(planId)||attempts.has(planId))throw Error('Review current publication and explicitly confirm');
  const head=heads.get(planId);
  if((head?.eventId??null)!==expectedPreviousEventId||decision==='withdraw'&&(head?.decision!=='publish'||head.revision!==revision||head.amount!==expectedAmount||head.currency!==expectedCurrency)||decision==='publish'&&head?.decision==='publish'&&head.revision===revision)throw Error('Current publication changed');
  const eventId=newId();if(!id(eventId)||eventId===expectedPreviousEventId)throw Error('Event identity unavailable');
  const payload={planId,revision,expectedAmount,expectedCurrency,eventId,expectedPreviousEventId,decision,confirmed:true};
  return perform('/business-admin/price-publication-decision',payload,201,data=>{
   const e=data?.event;
   if(data?.status!=='recorded'||e?.recorded!==true||e.eventId!==eventId||e.planId!==planId||e.revision!==revision||e.decision!==decision||e.previousEventId!==expectedPreviousEventId||e.selectedForQuotation!==(decision==='publish')||e.paymentActionsEnabled!==false||e.entitlementGranted!==false||e.publicLaunchEnabled!==false)throw Error('Unconfirmed publication');
   attempts.delete(planId);heads.delete(planId); // require fresh head before further decisions
   return Object.freeze({eventId,planId,revision,decision,previousEventId:expectedPreviousEventId,selectedForQuotation:decision==='publish',recorded:true,paymentActionsEnabled:false,entitlementGranted:false,publicLaunchEnabled:false});
  },()=>{attempts.set(planId,payload);heads.delete(planId);});
 }
 function pending(planId){if(!sync())return null;const a=attempts.get(planId);return a?Object.freeze({eventId:a.eventId,revision:a.revision,decision:a.decision}):null;}
 return Object.freeze({sync,history,decide,pending});
}
