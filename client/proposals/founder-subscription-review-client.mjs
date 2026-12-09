// Founder-only subscription review client; never activates service or billing.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-weekly','sponsorship-monthly']),decisions=new Set(['eligible_for_review','defer','reject']);
const rev=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const reason=v=>typeof v==='string'&&v.trim().length>=10&&v.trim().length<=500&&!/[\x00-\x1f\x7f]/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const cursorValid=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===2&&Object.hasOwn(v,'event_id')&&Object.hasOwn(v,'created_at')&&id(v.event_id)&&stamp(v.created_at);
const flags=Object.freeze({subscriptionCreated:false,paymentCollected:false,entitlementGranted:false,autoRenewalEnabled:false,activationEnabled:false});
const inactive=v=>v&&Object.keys(flags).every(k=>v[k]===false);
const key=(companyId,requestId)=>companyId+':'+requestId;
export function createFounderSubscriptionReviewClient({enabled=false,origin,founderId,getSession,ensureSession,fetchImpl=globalThis.fetch,newId=()=>globalThis.crypto.randomUUID()}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||[getSession,ensureSession,fetchImpl,newId].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 let identity=null,operation=null;const snapshots=new Map(),attempts=new Map();
 function sync(){
  const s=getSession(),next=enabled===true&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;
  if(!next||next!==identity){operation?.abort();operation=null;snapshots.clear();attempts.clear();identity=next;}
  return Boolean(next);
 }
 async function perform(path,body,status,project,beforeSend){
  if(!sync()||operation)throw Error('Subscription review unavailable');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Founder session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
   beforeSend();
   const response=await fetchImpl(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==status||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Review response unavailable');
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>131072)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
   guard();return project(JSON.parse(raw));
  }catch{throw Error('Subscription review unconfirmed; inspect the original event before retrying');}
  finally{if(operation===controller)operation=null;}
 }
 async function history({companyId,requestId,eventId=null,cursor=null,limit=25}={}){
  if(!id(companyId)||!id(requestId)||eventId!==null&&!id(eventId)||cursor!==null&&!cursorValid(cursor)||eventId!==null&&cursor!==null||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid review filter');
  const scope=key(companyId,requestId);
  if(!sync()||operation)throw Error('Subscription review unavailable');
  snapshots.delete(scope); // invalidate even if session refresh fails before transport
  return perform('/business-admin/subscription-review-history',{companyId,requestId,eventId,cursor,limit},200,data=>{
   const page=data?.page,q=page?.quote;
   if(data?.status!=='ok'||!inactive(page)||q?.companyId!==companyId||q.requestId!==requestId||!plans.has(q.planId)||!rev(q.priceRevision)||!amount(q.amount)||!['USD','KHR'].includes(q.currency)||!['quote_review','cancelled'].includes(q.status)||!Array.isArray(page.records)||page.records.length>limit||eventId!==null&&(page.records.length>1||page.nextCursor!==null))throw Error('Invalid review page');
   const quote=Object.freeze({companyId,requestId,planId:q.planId,priceRevision:q.priceRevision,amount:q.amount,currency:q.currency,status:q.status});
   const project=r=>{
    if(r?.companyId!==companyId||r.requestId!==requestId||r.planId!==q.planId||r.priceRevision!==q.priceRevision||!id(r.eventId)||r.previousEventId!==null&&!id(r.previousEventId)||r.previousEventId===r.eventId||!decisions.has(r.decision)||!reason(r.reason)||!stamp(r.createdAt))throw Error('Invalid review event');
    return Object.freeze({companyId,requestId,planId:r.planId,priceRevision:r.priceRevision,eventId:r.eventId,previousEventId:r.previousEventId,decision:r.decision,reason:r.reason,createdAt:r.createdAt});
   };
   const current=page.current===null?null:project(page.current);let previous=cursor;const seen=new Set();
   const records=page.records.map(r=>{const row=project(r);if(seen.has(row.eventId)||eventId!==null&&row.eventId!==eventId||previous&&(row.createdAt>previous.created_at||row.createdAt===previous.created_at&&row.eventId>=previous.event_id))throw Error('Invalid review order');seen.add(row.eventId);previous={event_id:row.eventId,created_at:row.createdAt};return row;});
   if(!current&&records.length||page.nextCursor!==null&&(!cursorValid(page.nextCursor)||records.length!==limit||page.nextCursor.event_id!==previous?.event_id||page.nextCursor.created_at!==previous?.created_at))throw Error('Invalid review snapshot');
   if(current){const match=records.find(r=>r.eventId===current.eventId);if(match&&Object.keys(current).some(k=>current[k]!==match[k])||eventId===current.eventId&&!match||eventId===null&&cursor===null&&!records.length)throw Error('Inconsistent review snapshot');}
   const attempt=attempts.get(scope),match=records[0];
   if(eventId!==null&&attempt?.eventId===eventId&&records.length===1&&match.decision===attempt.decision&&match.reason===attempt.reason&&match.previousEventId===attempt.expectedPreviousEventId&&match.planId===attempt.planId&&match.priceRevision===attempt.priceRevision&&quote.amount===attempt.expectedAmount&&quote.currency===attempt.expectedCurrency)attempts.set(scope,{...attempt,state:'recorded'});
   // Exact-event recovery proves an outcome, not authorization for a new decision.
   if(eventId===null){
    if(snapshots.size>=100&&!snapshots.has(scope))snapshots.delete(snapshots.keys().next().value);
    snapshots.set(scope,{quote,current});
   }
   return Object.freeze({quote,current,records:Object.freeze(records),nextCursor:page.nextCursor===null?null:Object.freeze({...previous}),...flags});
  },()=>snapshots.delete(scope));
 }
 async function decide({companyId,requestId,planId,priceRevision,expectedAmount,expectedCurrency,expectedStatus,expectedPreviousEventId,decision,reason:why,confirmed=false}={}){
  if(!sync()||!id(companyId)||!id(requestId)||confirmed!==true||!decisions.has(decision)||!reason(why))throw Error('Explicit review confirmation required');
  const scope=key(companyId,requestId),snapshot=snapshots.get(scope),q=snapshot?.quote;
  if(!q||attempts.get(scope)?.state==='unconfirmed'||attempts.size>=100&&!attempts.has(scope)||q.planId!==planId||q.priceRevision!==priceRevision||q.amount!==expectedAmount||q.currency!==expectedCurrency||q.status!==expectedStatus||(snapshot.current?.eventId??null)!==expectedPreviousEventId||decision==='eligible_for_review'&&q.status!=='quote_review')throw Error('Refresh exact quotation before confirming');
  const eventId=newId();if(!id(eventId)||eventId===expectedPreviousEventId||[...attempts.values()].some(a=>a.eventId===eventId))throw Error('Invalid event identity');
  const body={companyId,requestId,planId,priceRevision,expectedAmount,expectedCurrency,expectedStatus,expectedPreviousEventId,decision,reason:why.trim(),eventId,confirmed:true};
  return perform('/business-admin/subscription-review-decision',body,201,data=>{
   const e=data?.event;if(data?.status!=='recorded'||!inactive(e)||e.recorded!==true||e.previousEventId!==expectedPreviousEventId||['companyId','requestId','planId','priceRevision','decision','eventId'].some(k=>e[k]!==body[k]))throw Error('Review decision unconfirmed');
   attempts.set(scope,{...body,state:'recorded'});return Object.freeze({companyId,requestId,planId,priceRevision,eventId,previousEventId:expectedPreviousEventId,decision,recorded:true,...flags});
  },()=>{snapshots.delete(scope);attempts.set(scope,{...body,state:'unconfirmed'});});
 }
 function status(companyId,requestId){if(!sync())return null;const a=attempts.get(key(companyId,requestId));return a?Object.freeze({eventId:a.eventId,state:a.state}):null;}
 return Object.freeze({sync,history,decide,status});
}
