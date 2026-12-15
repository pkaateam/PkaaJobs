// Inactive review-only eligibility evaluator. No transport, scheduler, DB grants or delivery authority.
// The input is a trusted server snapshot, never a browser request or a dispatch authorization.
// Explicit channel consent is separate from resuming an alert.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const denied=()=>Object.freeze({status:'ineligible',deliveryAuthorized:false});
export function reviewCandidateAlertNotification(snapshot,{enabled=false,now}={}){
 if(enabled!==true||!Number.isSafeInteger(now)||now<0)return denied();
 if(!exact(snapshot,['account','alert','consent','vacancy','priorReservation']))return denied();
 const {account:a,alert:b,consent:c,vacancy:v,priorReservation}=snapshot;
 if(!exact(a,['owner','role','state','expiresAt'])||!uuid(a.owner)||a.role!=='candidate'||a.state!=='active'||!Number.isSafeInteger(a.expiresAt)||a.expiresAt<=now)return denied();
 if(!exact(b,['owner','id','paused','frequency'])||b.owner!==a.owner||!uuid(b.id)||b.paused!==false||!['instant','daily','weekly'].includes(b.frequency))return denied();
 if(!exact(c,['owner','channel','granted','locale'])||c.owner!==a.owner||c.channel!=='in_app'||c.granted!==true||!['en','km','zh'].includes(c.locale))return denied();
 if(!exact(v,['id','published','closesAt','matched'])||!uuid(v.id)||v.published!==true||v.matched!==true||!Number.isSafeInteger(v.closesAt)||v.closesAt<=now||priorReservation!==false)return denied();
 // Advisory result only: no identifiers, filters, contact details or candidate data.
 // Durable reservation, fresh transaction-bound lifecycle verification and delivery are separate gates.
 return Object.freeze({status:'eligible_for_review',kind:'candidate_job_alert',locale:c.locale,frequency:b.frequency,deliveryAuthorized:false});
}
