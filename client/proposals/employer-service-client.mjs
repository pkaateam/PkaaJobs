// Review-only employer quotation client. No payment or activation.
// Pending/uncertain requests retain the original request ID in memory.
// Do not automatically retry an unconfirmed write or mint a replacement ID.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const price=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v);
const active=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedEmployer===true;
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const validHistoryCursor=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===2&&Object.hasOwn(v,'id')&&Object.hasOwn(v,'created_at')&&uuid(v.id)&&stamp(v.created_at);
async function readJson(response,guard,maximum=8192){
 if(!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Quote response unavailable');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,text='';
 try{
  while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>maximum)throw Error('Quote response too large');text+=decoder.decode(value,{stream:true});}
  return JSON.parse(text+decoder.decode());
 }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
}
export function createEmployerServiceClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch,newId=()=>globalThis.crypto.randomUUID()}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl,newId].some(f=>typeof f!=='function'))throw Error('Trusted employer client configuration required');
 let identity=null,operation=null;const attempts=new Map(),historyRows=new Map(),cancellations=new Map();
 function sync(){
  const s=getSession(),next=enabled===true&&active(s)?s.owner+':'+s.generation:null;
  if(next!==identity||!next){operation?.abort();operation=null;attempts.clear();historyRows.clear();cancellations.clear();identity=next;}
  return Boolean(next);
 }
 async function catalog({companyId}={}){
  if(!sync()||!uuid(companyId))throw Error('Employer catalog unavailable');
  if(operation)throw Error('Employer request already in progress');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!Array.isArray(s.companies)||!s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified'))throw Error('Employer session changed');return s;};
  try{
   guard();await ensureSession();const s=guard(),token=s.accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   const response=await fetchImpl(origin+'/business/employer/service-catalog',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({companyId}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200)throw Error('Catalog unavailable');
   const data=await readJson(response,guard);guard();
   if(data?.status!=='ok'||data.companyId!==companyId||data.paymentActionsEnabled!==false||!Array.isArray(data.plans)||data.plans.length!==plans.size)throw Error('Invalid catalog');
   const seen=new Set();
   const result=data.plans.map(p=>{
    if(!plans.has(p?.id)||seen.has(p.id)||p.checkoutEnabled!==false||p.automaticActivation!==false)throw Error('Invalid catalog plan');
    seen.add(p.id);
    if(p.id==='free-employer'){
     if(p.kind!=='free'||p.status!=='baseline'||p.price?.amount!=='0.00'||p.price?.currency!=='USD'||p.price?.revision!==null)throw Error('Invalid baseline');
    }else if(p.kind!=='paid'||(p.status==='unavailable'?p.price!==null:p.status!=='quote_review'||!revision(p.price?.revision)||!price(p.price?.amount)||!/[1-9]/.test(p.price.amount)||!['USD','KHR'].includes(p.price.currency)))throw Error('Invalid paid plan');
    return Object.freeze({id:p.id,kind:p.kind,status:p.status,price:p.price===null?null:Object.freeze({amount:p.price.amount,currency:p.price.currency,revision:p.price.revision}),checkoutEnabled:false,automaticActivation:false});
   });
   return Object.freeze({companyId,plans:Object.freeze(result),paymentActionsEnabled:false});
  }catch{throw Error('Employer catalog unavailable');}finally{if(operation===controller)operation=null;}
 }
 async function submit({companyId,planId,expectedRevision,expectedAmount,expectedCurrency}={}){
  if(!sync())throw Error('Employer quotation unavailable');
  if(!uuid(companyId)||!plans.has(planId)||(planId==='free-employer'?expectedRevision!==null||expectedAmount!=='0.00'||expectedCurrency!=='USD':!revision(expectedRevision)||!price(expectedAmount)||!/[1-9]/.test(expectedAmount)||!['USD','KHR'].includes(expectedCurrency)))throw Error('Invalid selected quote');
  if(operation)throw Error('Quote submission already in progress');
  const original=identity;
  const owned=s=>Array.isArray(s?.companies)&&s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified');
  if(!owned(getSession()))throw Error('Verified company required');
  const key=companyId+':'+planId;
  if(attempts.has(key))throw Error('Quote already submitted or unconfirmed; review request history');
  const requestId=newId();if(!uuid(requestId))throw Error('Request identity unavailable');
  const controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!owned(s))throw Error('Employer session changed');return s;};
  let sent=false;
  try{
   await ensureSession();const s=guard(),token=s.accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   if(attempts.size>=100)throw Error('Review existing requests before continuing');
   attempts.set(key,{requestId,state:'unconfirmed',expectedRevision,expectedAmount,expectedCurrency});sent=true;
   const response=await fetchImpl(origin+'/business/employer/service-requests',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({companyId,requestId,planId,expectedRevision}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==201)throw Error('Quote not confirmed');
   const data=await readJson(response,guard);guard();
   if(data?.status!=='recorded'||data.requestId!==requestId||data.companyId!==companyId||data.planId!==planId||data.reviewStatus!=='quote_review'||data.paymentCollected!==false||data.entitlementGranted!==false||data.price?.revision!==expectedRevision||data.price?.amount!==expectedAmount||data.price?.currency!==expectedCurrency)throw Error('Quote not confirmed');
   attempts.set(key,{requestId,state:'recorded',expectedRevision,expectedAmount,expectedCurrency});
   return Object.freeze({requestId,companyId,planId,price:Object.freeze({amount:expectedAmount,currency:expectedCurrency,revision:expectedRevision}),reviewStatus:'quote_review',paymentCollected:false,entitlementGranted:false});
  }catch{
   // Unknown server outcome: no automatic retries. Never reveal raw errors.
   if(sent)throw Error('Quote outcome unconfirmed; review request history before retrying');
   throw Error('Quote unavailable');
  }finally{if(operation===controller)operation=null;}
 }
 async function history({companyId,requestId=null,status=null,cursor=null,limit=25}={}){
  if(!sync()||!uuid(companyId)||requestId!==null&&!uuid(requestId)||status!==null&&!['quote_review','cancelled'].includes(status)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&!validHistoryCursor(cursor)||requestId!==null&&cursor!==null)throw Error('Invalid history request');
  if(operation)throw Error('Employer request already in progress');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!Array.isArray(s.companies)||!s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified'))throw Error('Employer session changed');return s;};
  try{
   guard();await ensureSession();const s=guard(),token=s.accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   // Invalidate previous cancellation evidence for this exact lookup before transport.
   if(requestId!==null&&historyRows.get(requestId)?.companyId===companyId)historyRows.delete(requestId);
   const response=await fetchImpl(origin+'/business/employer/service-history',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({companyId,requestId,status,cursor,limit}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200)throw Error('History unavailable');
   const data=await readJson(response,guard,65536);guard();
   if(data?.status!=='ok'||data.paymentActionsEnabled!==false||!Array.isArray(data.records)||data.records.length>limit||requestId!==null&&(data.records.length>1||data.nextCursor!==null))throw Error('Invalid history page');
   const seen=new Set();let previous=cursor;
   const records=data.records.map(r=>{
    if(!uuid(r?.requestId)||seen.has(r.requestId)||r.companyId!==companyId||!plans.has(r.planId)||!['quote_review','cancelled'].includes(r.status)||!stamp(r.createdAt)||status!==null&&r.status!==status||requestId!==null&&r.requestId!==requestId||previous&&(r.createdAt>previous.created_at||r.createdAt===previous.created_at&&r.requestId>=previous.id))throw Error('Invalid history row');
    if(r.planId==='free-employer'?r.priceRevision!==null||r.amount!==null||r.currency!==null:!revision(r.priceRevision)||!price(r.amount)||!/[1-9]/.test(r.amount)||!['USD','KHR'].includes(r.currency))throw Error('Invalid historical price');
    seen.add(r.requestId);previous={id:r.requestId,created_at:r.createdAt};
    return Object.freeze({requestId:r.requestId,companyId:r.companyId,planId:r.planId,priceRevision:r.priceRevision,status:r.status,createdAt:r.createdAt,amount:r.amount,currency:r.currency});
   });
   if(data.nextCursor!==null&&(!validHistoryCursor(data.nextCursor)||records.length!==limit||data.nextCursor.id!==previous?.id||data.nextCursor.created_at!==previous?.created_at))throw Error('Invalid history cursor');
   for(const row of records){if(historyRows.size>=100&&!historyRows.has(row.requestId))historyRows.delete(historyRows.keys().next().value);historyRows.set(row.requestId,row);}
   if(requestId!==null&&records.length===1&&records[0].status==='cancelled'){
    const prior=cancellations.get(requestId);
    if(prior?.companyId===companyId)cancellations.set(requestId,{...prior,state:'cancelled'});
   }
   // Only a positively matched exact ID and original price resolves uncertainty.
   if(requestId!==null&&records.length===1){
    const row=records[0],key=companyId+':'+row.planId,attempt=attempts.get(key);
    if(attempt?.requestId===row.requestId&&attempt.expectedRevision===row.priceRevision&&attempt.expectedAmount===(row.planId==='free-employer'?'0.00':row.amount)&&attempt.expectedCurrency===(row.planId==='free-employer'?'USD':row.currency)){
     attempts.set(key,{...attempt,state:row.status==='cancelled'?'cancelled':'recorded'});
    }
   }
   return Object.freeze({records:Object.freeze(records),nextCursor:data.nextCursor===null?null:Object.freeze({...previous}),paymentActionsEnabled:false});
  }catch{throw Error('Quotation history unavailable');}finally{if(operation===controller)operation=null;}
 }
 async function cancel({companyId,requestId,reason,confirmed=false}={}){
  if(!sync()||confirmed!==true||!uuid(companyId)||!uuid(requestId)||typeof reason!=='string'||reason.trim().length<10||reason.length>500||/[\u0000-\u001f\u007f-\u009f]/u.test(reason))throw Error('Invalid cancellation request');
  if(operation)throw Error('Employer request already in progress');
  const known=historyRows.get(requestId);
  if(known?.companyId!==companyId||known.status!=='quote_review'||cancellations.has(requestId)||cancellations.size>=100)throw Error('Review recorded request before cancellation');
  const eventId=newId();if(!uuid(eventId))throw Error('Cancellation identity unavailable');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!Array.isArray(s.companies)||!s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified'))throw Error('Employer session changed');return s;};
  let sent=false;
  try{
   guard();await ensureSession();const s=guard(),token=s.accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   cancellations.set(requestId,{eventId,companyId,state:'unconfirmed'});sent=true;
   const response=await fetchImpl(origin+'/business/employer/service-cancellations',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({companyId,requestId,eventId,reason:reason.trim()}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200)throw Error('Cancellation unconfirmed');
   const data=await readJson(response,guard);guard();
   if(data?.status!=='cancelled'||data.companyId!==companyId||data.requestId!==requestId||data.eventId!==eventId||!stamp(data.createdAt)||data.paymentChanged!==false||data.entitlementGranted!==false)throw Error('Cancellation unconfirmed');
   cancellations.set(requestId,{eventId,companyId,state:'cancelled'});
   historyRows.set(requestId,Object.freeze({...known,status:'cancelled'}));
   const key=companyId+':'+known.planId,attempt=attempts.get(key);
   if(attempt?.requestId===requestId)attempts.set(key,{...attempt,state:'cancelled'});
   return Object.freeze({requestId,companyId,eventId,status:'cancelled',createdAt:data.createdAt,paymentChanged:false,entitlementGranted:false});
  }catch{throw Error(sent?'Cancellation outcome unconfirmed; check original request history':'Cancellation unavailable');}
  finally{if(operation===controller)operation=null;}
 }
 // Read-only subscription readiness, scoped to the verified employer and company.
 async function subscriptionReadiness({companyId,requestId}={}){
  if(!sync()||!uuid(companyId)||!uuid(requestId)||operation)throw Error('Subscription review unavailable');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!Array.isArray(s.companies)||!s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified'))throw Error('Employer session changed');return s;};
  try{
   guard();await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   const response=await fetchImpl(origin+'/business/employer/subscription-readiness',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({companyId,requestId}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200)throw Error('Review unavailable');
   const data=await readJson(response,guard);guard();const r=data?.review,p=r?.quotedPrice;
   if(data?.status!=='ok'||r?.companyId!==companyId||r.requestId!==requestId||!['featured-weekly','sponsorship-monthly'].includes(r.planId)||!revision(p?.revision)||!price(p?.amount)||!/[1-9]/.test(p.amount)||!['USD','KHR'].includes(p.currency)||!['manual_review_required','cancelled','service_unavailable','price_changed'].includes(r.readiness)||r.eligibleForManualReview!==(r.readiness==='manual_review_required')||['subscriptionCreated','entitlementGranted','paymentCollected','autoRenewalEnabled','activationEnabled'].some(k=>r[k]!==false)||r.startsAt!==null||r.expiresAt!==null)throw Error('Invalid subscription review');
   return Object.freeze({companyId,requestId,planId:r.planId,quotedPrice:Object.freeze({revision:p.revision,amount:p.amount,currency:p.currency}),readiness:r.readiness,eligibleForManualReview:r.eligibleForManualReview,subscriptionCreated:false,entitlementGranted:false,paymentCollected:false,autoRenewalEnabled:false,activationEnabled:false,startsAt:null,expiresAt:null});
  }catch{throw Error('Subscription review unavailable');}finally{if(operation===controller)operation=null;}
 }
 // Historical review status, not a grant or proof of current eligibility.
 async function entitlementReviewStatus({companyId,requestId,targetKind,targetId}={}){
  if(!sync()||![companyId,requestId,targetId].every(uuid)||!['job','advertisement'].includes(targetKind)||operation)throw Error('Entitlement review unavailable');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!Array.isArray(s.companies)||!s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified'))throw Error('Employer session changed');return s;};
  try{
   guard();await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   const scope={companyId,requestId,targetKind,targetId};
   const response=await fetchImpl(origin+'/business/employer/entitlement-review-status',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(scope),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200)throw Error('Review unavailable');
   const data=await readJson(response,guard);guard();const r=data?.review,p=r?.quotedPrice;
   const kinds={'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'};
   if(data?.status!=='ok'||!r||Object.keys(scope).some(k=>r[k]!==scope[k])||!Object.hasOwn(kinds,r.planId)||kinds[r.planId]!==targetKind||!revision(p?.revision)||!price(p?.amount)||!/[1-9]/.test(p.amount)||!['USD','KHR'].includes(p.currency)||!['quote_review','cancelled'].includes(r.quoteStatus)||!['not_reviewed','quotation_cancelled','further_review_required','review_deferred','review_rejected'].includes(r.reviewStatus)||(r.quoteStatus==='cancelled')!==(r.reviewStatus==='quotation_cancelled')||r.lastReviewedAt!==null&&!stamp(r.lastReviewedAt)||r.reviewStatus==='not_reviewed'&&r.lastReviewedAt!==null||!['quotation_cancelled','not_reviewed'].includes(r.reviewStatus)&&r.lastReviewedAt===null||r.historicalReviewOnly!==true||r.currentEligibilityVerified!==false||['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'].some(k=>r[k]!==false)||r.startsAt!==null||r.expiresAt!==null)throw Error('Invalid entitlement review');
   return Object.freeze({...scope,planId:r.planId,quotedPrice:Object.freeze({revision:p.revision,amount:p.amount,currency:p.currency}),quoteStatus:r.quoteStatus,reviewStatus:r.reviewStatus,lastReviewedAt:r.lastReviewedAt,historicalReviewOnly:true,currentEligibilityVerified:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,startsAt:null,expiresAt:null});
  }catch{throw Error('Entitlement review unavailable');}finally{if(operation===controller)operation=null;}
 }
 // Review-only target validity and historical renewal status.
 async function lifecycleReview({companyId,requestId,targetKind,targetId,noticeDays=7}={}){
  if(!sync()||![companyId,requestId,targetId].every(uuid)||!['job','advertisement'].includes(targetKind)||!Number.isInteger(noticeDays)||noticeDays<1||noticeDays>30||operation)throw Error('Lifecycle review unavailable');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!Array.isArray(s.companies)||!s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified'))throw Error('Employer session changed');return s;};
  try{
   guard();await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   const scope={companyId,requestId,targetKind,targetId,noticeDays};
   const response=await fetchImpl(origin+'/business/employer/service-lifecycle-review',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(scope),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200)throw Error('Review unavailable');
   const data=await readJson(response,guard);guard();const r=data?.review,p=r?.quotedPrice;
   const kinds={'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'};
   const date=v=>v===null||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
   const inactive=['currentEligibilityVerified','servicePeriodVerified','renewalAuthorized','renewalCreated','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled','notificationSent'];
   if(data?.status!=='ok'||!r||Object.keys(scope).some(k=>r[k]!==scope[k])||!Object.hasOwn(kinds,r.planId)||kinds[r.planId]!==targetKind||!revision(p?.revision)||!price(p?.amount)||!/[1-9]/.test(p.amount)||!['USD','KHR'].includes(p.currency)||!['quote_review','cancelled'].includes(r.quoteStatus)||!['ended','scheduled','no_expiry_recorded','expiring_within_horizon','not_due'].includes(r.targetWindow)||!date(r.targetStartsAt)||!date(r.targetExpiresAt)||targetKind==='job'&&r.targetStartsAt!==null||r.targetStartsAt!==null&&r.targetExpiresAt!==null&&Date.parse(r.targetStartsAt)>=Date.parse(r.targetExpiresAt)||typeof r.targetExpiryReviewNeeded!=='boolean'||!['not_recurring','quotation_cancelled','target_ended','founder_review_required','historical_review_rejected','historical_review_deferred','verified_service_period_required'].includes(r.renewalReview)||r.lastReviewedAt!==null&&!stamp(r.lastReviewedAt)||r.historicalReviewOnly!==true||inactive.some(k=>r[k]!==false)||r.startsAt!==null||r.expiresAt!==null)throw Error('Invalid lifecycle review');
   if(r.targetWindow==='scheduled'&&(targetKind!=='advertisement'||r.targetStartsAt===null)||r.targetWindow==='no_expiry_recorded'&&r.targetExpiresAt!==null||['not_due','expiring_within_horizon'].includes(r.targetWindow)&&r.targetExpiresAt===null||['ended','expiring_within_horizon'].includes(r.targetWindow)&&!r.targetExpiryReviewNeeded||['not_due','no_expiry_recorded'].includes(r.targetWindow)&&r.targetExpiryReviewNeeded)throw Error('Inconsistent target validity');
   const allowed=r.planId==='featured-single'?['not_recurring']:r.quoteStatus==='cancelled'?['quotation_cancelled']:r.targetWindow==='ended'?['target_ended']:r.lastReviewedAt===null?['founder_review_required']:['historical_review_rejected','historical_review_deferred','verified_service_period_required'];
   if(!allowed.includes(r.renewalReview))throw Error('Inconsistent renewal review');
   return Object.freeze({...scope,planId:r.planId,quotedPrice:Object.freeze({revision:p.revision,amount:p.amount,currency:p.currency}),quoteStatus:r.quoteStatus,targetWindow:r.targetWindow,targetStartsAt:r.targetStartsAt,targetExpiresAt:r.targetExpiresAt,targetExpiryReviewNeeded:r.targetExpiryReviewNeeded,renewalReview:r.renewalReview,lastReviewedAt:r.lastReviewedAt,historicalReviewOnly:true,currentEligibilityVerified:false,servicePeriodVerified:false,renewalAuthorized:false,renewalCreated:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,notificationSent:false,startsAt:null,expiresAt:null});
  }catch{throw Error('Lifecycle review unavailable');}finally{if(operation===controller)operation=null;}
 }
 function cancellationStatus(companyId,requestId){if(!sync())return null;const value=cancellations.get(requestId);return value?.companyId===companyId?{eventId:value.eventId,state:value.state}:null;}
 function status(companyId,planId){if(!sync())return null;const value=attempts.get(companyId+':'+planId);return value?{requestId:value.requestId,state:value.state}:null;}
 return Object.freeze({catalog,submit,history,cancel,subscriptionReadiness,entitlementReviewStatus,lifecycleReview,cancellationStatus,status,sync});
}
