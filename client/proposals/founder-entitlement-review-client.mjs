// Founder-only promotion review client. No payment, activation or entitlement grant.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const rev=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const reason=v=>typeof v==='string'&&v.trim().length>=10&&v.trim().length<=500&&!/[\x00-\x1f\x7f]/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const date=v=>v===null||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
const cursorValid=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===2&&Object.hasOwn(v,'event_id')&&Object.hasOwn(v,'created_at')&&id(v.event_id)&&stamp(v.created_at);
const plans=Object.freeze({'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'});
const decisions=new Set(['eligible_for_further_review','defer','reject']);
const blockers=new Set(['company_not_eligible','quotation_cancelled','price_not_current','target_not_approved','existing_promotion_requires_review','target_expired','subscription_review_required']);
const flags=Object.freeze({entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false});
const inactive=v=>v&&Object.keys(flags).every(k=>v[k]===false);
const nullableId=v=>v===null||id(v);
const scopeOf=({companyId,requestId,targetKind,targetId}={})=>{
 if(![companyId,requestId,targetId].every(id)||!['job','advertisement'].includes(targetKind))throw Error('Invalid promotion review scope');
 return {companyId,requestId,targetKind,targetId};
};
const key=s=>JSON.stringify([s.companyId,s.requestId,s.targetKind,s.targetId]);
const same=(v,s)=>v&&Object.keys(s).every(k=>v[k]===s[k]);
export function createFounderEntitlementReviewClient({enabled=false,origin,founderId,getSession,ensureSession,fetchImpl=globalThis.fetch,newId=()=>globalThis.crypto.randomUUID()}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||[getSession,ensureSession,fetchImpl,newId].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 let identity=null,operation=null;const snapshots=new Map(),attempts=new Map();
 function sync(){
  const s=getSession(),next=enabled===true&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;
  if(!next||next!==identity){operation?.abort();operation=null;snapshots.clear();attempts.clear();identity=next;}
  return Boolean(next);
 }
 async function perform(path,body,status,project,beforeSend){
  if(!sync()||operation)throw Error('Promotion review unavailable');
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
  }catch{throw Error('Promotion review unconfirmed; inspect the original event before retrying');}
  finally{if(operation===controller)operation=null;}
 }

 async function inspect(input){
  const s=scopeOf(input),k=key(s);
  if(!sync()||operation)throw Error('Promotion review unavailable');
  snapshots.delete(k);
  return perform('/business-admin/entitlement-review-inspect',s,200,data=>{
   const r=data?.review,q=r?.quote,t=r?.target,a=r?.readiness;
   if(data?.status!=='ok'||!inactive(r)||!inactive(a)||!digest(r.evidenceFingerprint)||!nullableId(r.previousEventId)||q?.companyId!==s.companyId||q.requestId!==s.requestId||!id(q.requestedBy)||!Object.hasOwn(plans,q.planId)||plans[q.planId]!==s.targetKind||!rev(q.priceRevision)||!amount(q.amount)||!['USD','KHR'].includes(q.currency)||!['quote_review','cancelled'].includes(q.status)||t?.companyId!==s.companyId||t.id!==s.targetId||t.kind!==s.targetKind||!date(t.expiresAt)||t.kind==='job'&&(!['draft','pending','approved','rejected','closed','expired'].includes(t.status)||typeof t.isSponsored!=='boolean')||t.kind==='advertisement'&&(!['pending','approved','active','paused','rejected','ended'].includes(t.status)||!date(t.startsAt)||t.startsAt!==null&&t.expiresAt!==null&&Date.parse(t.startsAt)>=Date.parse(t.expiresAt))||!same(a,s)||a.planId!==q.planId||a.priceRevision!==q.priceRevision||!nullableId(a.publicationEventId)||!nullableId(a.subscriptionReviewEventId)||a.financialAcceptanceVerified!==false||a.startsAt!==null||a.expiresAt!==null||!Array.isArray(a.blockers)||a.blockers.length>blockers.size||new Set(a.blockers).size!==a.blockers.length||a.blockers.some(b=>!blockers.has(b))||a.eligibleForFurtherReview!==(a.blockers.length===0)||a.reviewStatus!==(a.blockers.length?'blocked':'financial_and_policy_review_required'))throw Error('Invalid promotion evidence');
   if(q.planId==='featured-single'&&a.subscriptionReviewEventId!==null)throw Error('Unexpected subscription evidence');
   if(a.eligibleForFurtherReview&&(q.status!=='quote_review'||t.status!=='approved'||t.isSponsored===true||a.publicationEventId===null||q.planId!=='featured-single'&&a.subscriptionReviewEventId===null))throw Error('Inconsistent promotion evidence');
   const quote=Object.freeze({companyId:s.companyId,requestId:s.requestId,planId:q.planId,priceRevision:q.priceRevision,amount:q.amount,currency:q.currency,status:q.status});
   const target=Object.freeze({id:s.targetId,companyId:s.companyId,kind:s.targetKind,status:t.status,expiresAt:t.expiresAt,...(t.kind==='job'?{isSponsored:t.isSponsored}:{startsAt:t.startsAt})});
   const readiness=Object.freeze({...s,planId:q.planId,priceRevision:q.priceRevision,publicationEventId:a.publicationEventId,subscriptionReviewEventId:a.subscriptionReviewEventId,reviewStatus:a.reviewStatus,blockers:Object.freeze([...a.blockers]),eligibleForFurtherReview:a.eligibleForFurtherReview,financialAcceptanceVerified:false,startsAt:null,expiresAt:null,...flags});
   const snapshot=Object.freeze({quote,target,readiness,previousEventId:r.previousEventId,evidenceFingerprint:r.evidenceFingerprint,...flags});
   if(snapshots.size>=100&&!snapshots.has(k))snapshots.delete(snapshots.keys().next().value);
   snapshots.set(k,snapshot);return snapshot;
  },()=>snapshots.delete(k));
 }
 async function history(input={}){
  const s=scopeOf(input),k=key(s),{eventId=null,cursor=null,limit=25}=input;
  if(!nullableId(eventId)||cursor!==null&&!cursorValid(cursor)||eventId!==null&&cursor!==null||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid audit filter');
  if(!sync()||operation)throw Error('Promotion review unavailable');
  snapshots.delete(k);
  return perform('/business-admin/entitlement-review-history',{...s,eventId,cursor,limit},200,data=>{
   const p=data?.page;
   if(data?.status!=='ok'||!inactive(p)||!same(p,s)||!Array.isArray(p.records)||p.records.length>limit||eventId!==null&&(p.records.length>1||p.nextCursor!==null))throw Error('Invalid audit page');
   const project=r=>{
    if(!same(r,s)||!Object.hasOwn(plans,r.planId)||plans[r.planId]!==s.targetKind||!rev(r.priceRevision)||!id(r.eventId)||!nullableId(r.previousEventId)||r.previousEventId===r.eventId||!nullableId(r.publicationEventId)||!nullableId(r.subscriptionReviewEventId)||r.planId==='featured-single'&&r.subscriptionReviewEventId!==null||r.decision==='eligible_for_further_review'&&(r.publicationEventId===null||r.planId!=='featured-single'&&r.subscriptionReviewEventId===null)||!decisions.has(r.decision)||!reason(r.reason)||!digest(r.evidenceFingerprint)||!stamp(r.createdAt))throw Error('Invalid audit event');
    return Object.freeze({...s,planId:r.planId,priceRevision:r.priceRevision,eventId:r.eventId,previousEventId:r.previousEventId,publicationEventId:r.publicationEventId,subscriptionReviewEventId:r.subscriptionReviewEventId,decision:r.decision,reason:r.reason,evidenceFingerprint:r.evidenceFingerprint,createdAt:r.createdAt});
   };
   const current=p.current===null?null:project(p.current);let previous=cursor;const seen=new Set();
   const records=p.records.map(r=>{const row=project(r);if(seen.has(row.eventId)||eventId!==null&&row.eventId!==eventId||previous&&(row.createdAt>previous.created_at||row.createdAt===previous.created_at&&row.eventId>=previous.event_id)||current&&(row.planId!==current.planId||row.priceRevision!==current.priceRevision))throw Error('Invalid audit order');seen.add(row.eventId);previous={event_id:row.eventId,created_at:row.createdAt};return row;});
   if(!current&&records.length||p.nextCursor!==null&&(!cursorValid(p.nextCursor)||records.length!==limit||p.nextCursor.event_id!==previous?.event_id||p.nextCursor.created_at!==previous?.created_at))throw Error('Invalid audit snapshot');
   if(current){const match=records.find(r=>r.eventId===current.eventId);if(match&&JSON.stringify(match)!==JSON.stringify(current)||eventId===current.eventId&&!match||eventId===null&&cursor===null&&!records.length)throw Error('Inconsistent audit snapshot');}
   const a=attempts.get(k),match=records[0];
   if(eventId!==null&&a?.eventId===eventId&&records.length===1&&match.evidenceFingerprint===a.expectedFingerprint&&match.previousEventId===a.expectedPreviousEventId&&match.decision===a.decision&&match.reason===a.reason&&match.planId===a.planId&&match.priceRevision===a.priceRevision)attempts.set(k,{...a,state:'recorded'});
   return Object.freeze({...s,current,records:Object.freeze(records),nextCursor:p.nextCursor===null?null:Object.freeze({...previous}),...flags});
  },()=>snapshots.delete(k));
 }
 // Read-only lifecycle assessment invalidates earlier decision consent.
 async function lifecycle(input={}){
  const s=scopeOf(input),k=key(s),{noticeDays=7}=input;
  if(!Number.isInteger(noticeDays)||noticeDays<1||noticeDays>30||!sync()||operation)throw Error('Lifecycle review unavailable');
  snapshots.delete(k);
  return perform('/business-admin/service-lifecycle-review',{...s,noticeDays},200,data=>{
   const r=data?.review;
   const extra=['servicePeriodVerified','renewalAuthorized','renewalCreated','notificationSent'];
   const renewalStates=['not_recurring','quotation_cancelled','current_review_blocked','founder_review_required','historical_review_rejected','historical_review_deferred','verified_service_period_required'];
   if(data?.status!=='ok'||!inactive(r)||!same(r,s)||r.noticeDays!==noticeDays||!Object.hasOwn(plans,r.planId)||plans[r.planId]!==s.targetKind||!rev(r.priceRevision)||!['ended','scheduled','no_expiry_recorded','expiring_within_horizon','not_due'].includes(r.targetWindow)||!date(r.targetStartsAt)||!date(r.targetExpiresAt)||s.targetKind==='job'&&r.targetStartsAt!==null||r.targetStartsAt!==null&&r.targetExpiresAt!==null&&Date.parse(r.targetStartsAt)>=Date.parse(r.targetExpiresAt)||typeof r.targetExpiryReviewNeeded!=='boolean'||!renewalStates.includes(r.renewalReview)||!nullableId(r.latestReviewEventId)||(r.latestReviewEventId===null)!==(r.latestReviewDecision===null)||r.latestReviewDecision!==null&&!decisions.has(r.latestReviewDecision)||!digest(r.currentEvidenceFingerprint)||!Array.isArray(r.currentBlockers)||new Set(r.currentBlockers).size!==r.currentBlockers.length||r.currentBlockers.some(b=>!blockers.has(b))||extra.some(k=>r[k]!==false)||r.startsAt!==null||r.expiresAt!==null)throw Error('Invalid lifecycle review');
   if((r.planId==='featured-single')!==(r.renewalReview==='not_recurring')||r.targetWindow==='scheduled'&&(s.targetKind!=='advertisement'||r.targetStartsAt===null)||r.targetWindow==='no_expiry_recorded'&&r.targetExpiresAt!==null||['expiring_within_horizon','not_due'].includes(r.targetWindow)&&r.targetExpiresAt===null||['ended','expiring_within_horizon'].includes(r.targetWindow)&&!r.targetExpiryReviewNeeded||['not_due','no_expiry_recorded'].includes(r.targetWindow)&&r.targetExpiryReviewNeeded)throw Error('Inconsistent target validity');
   const expected=r.planId==='featured-single'?'not_recurring':r.currentBlockers.includes('quotation_cancelled')?'quotation_cancelled':r.currentBlockers.length||r.targetWindow==='ended'?'current_review_blocked':r.latestReviewDecision===null?'founder_review_required':r.latestReviewDecision==='reject'?'historical_review_rejected':r.latestReviewDecision==='defer'?'historical_review_deferred':'verified_service_period_required';
   if(r.renewalReview!==expected)throw Error('Inconsistent renewal review');
   return Object.freeze({...s,planId:r.planId,priceRevision:r.priceRevision,noticeDays,targetWindow:r.targetWindow,targetStartsAt:r.targetStartsAt,targetExpiresAt:r.targetExpiresAt,targetExpiryReviewNeeded:r.targetExpiryReviewNeeded,renewalReview:r.renewalReview,latestReviewEventId:r.latestReviewEventId,latestReviewDecision:r.latestReviewDecision,currentEvidenceFingerprint:r.currentEvidenceFingerprint,currentBlockers:Object.freeze([...r.currentBlockers]),servicePeriodVerified:false,renewalAuthorized:false,renewalCreated:false,notificationSent:false,startsAt:null,expiresAt:null,...flags});
  },()=>snapshots.delete(k));
 }
 async function decide(input={}){
  const s=scopeOf(input),k=key(s),{expectedFingerprint,expectedPreviousEventId,decision,reason:why,confirmed=false}=input;
  if(!sync()||operation||confirmed!==true||!decisions.has(decision)||!reason(why)||!digest(expectedFingerprint)||!nullableId(expectedPreviousEventId))throw Error('Explicit promotion review confirmation required');
  const snapshot=snapshots.get(k);
  if(!snapshot||attempts.get(k)?.state==='unconfirmed'||attempts.size>=100&&!attempts.has(k)||snapshot.evidenceFingerprint!==expectedFingerprint||snapshot.previousEventId!==expectedPreviousEventId||decision==='eligible_for_further_review'&&!snapshot.readiness.eligibleForFurtherReview)throw Error('Refresh exact promotion evidence before confirming');
  const eventId=newId();if(!id(eventId)||eventId===expectedPreviousEventId||[...attempts.values()].some(a=>a.eventId===eventId))throw Error('Invalid audit event identity');
  const body={...s,eventId,expectedPreviousEventId,expectedFingerprint,decision,reason:why.trim(),confirmed:true};
  const attempt={...body,planId:snapshot.quote.planId,priceRevision:snapshot.quote.priceRevision};
  snapshots.delete(k); // Require fresh inspection even if credential refresh fails before sending.
  return perform('/business-admin/entitlement-review-decision',body,201,data=>{
   const e=data?.event;if(data?.status!=='recorded'||!inactive(e)||!same(e,s)||e.recorded!==true||e.eventId!==eventId||e.decision!==decision||e.previousEventId!==expectedPreviousEventId||e.evidenceFingerprint!==expectedFingerprint)throw Error('Decision unconfirmed');
   attempts.set(k,{...attempt,state:'recorded'});
   return Object.freeze({...s,eventId,decision,previousEventId:expectedPreviousEventId,evidenceFingerprint:expectedFingerprint,recorded:true,...flags});
  },()=>{snapshots.delete(k);attempts.set(k,{...attempt,state:'unconfirmed'});});
 }
 function status(input){if(!sync())return null;const a=attempts.get(key(scopeOf(input)));return a?Object.freeze({eventId:a.eventId,state:a.state}):null;}
 return Object.freeze({sync,inspect,history,lifecycle,decide,status});
}
