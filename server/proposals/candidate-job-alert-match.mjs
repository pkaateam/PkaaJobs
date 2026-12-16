// PK-TG-INT-001.4 / P3: deterministic candidate-to-vacancy matching proposal.
// Pure advisory matching only. No scheduler, reservation, transport or delivery authority.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=v=>typeof v==='string'&&v.trim()===v&&v.length<=160&&!/[\u0000-\u001f\u007f-\u009f]/u.test(v);
const normalize=v=>v.normalize('NFKC').toLocaleLowerCase().trim().replace(/\s+/gu,' ');
const denied=()=>Object.freeze({status:'not_matched',reason:'ineligible',deliveryAuthorized:false});
function filterMatches(filter,value){
 if(filter==='')return true;
 if(!text(value)||value==='')return false;
 return normalize(value).includes(normalize(filter));
}
export function matchCandidateJobAlert(snapshot,{enabled=false,now}={}){
 if(enabled!==true||!Number.isSafeInteger(now)||now<0)return denied();
 if(!exact(snapshot,['account','alert','consent','vacancy','priorReservation']))return denied();
 const {account:a,alert:b,consent:c,vacancy:v,priorReservation}=snapshot;
 if(!exact(a,['owner','role','state','expiresAt'])||!uuid(a.owner)||a.role!=='candidate'||a.state!=='active'||!Number.isSafeInteger(a.expiresAt)||a.expiresAt<=now)return denied();
 if(!exact(b,['owner','id','keyword','industry','location','experience','paused','frequency'])||b.owner!==a.owner||!uuid(b.id)||!['instant','daily','weekly'].includes(b.frequency)||b.paused!==false||![b.keyword,b.industry,b.location,b.experience].every(x=>typeof x==='string'&&x.trim()===x&&x.length<=120))return denied();
 if(!exact(c,['owner','channel','granted','locale'])||c.owner!==a.owner||c.channel!=='in_app'||c.granted!==true||!['en','km','zh'].includes(c.locale))return denied();
 if(!exact(v,['id','title','industry','location','experience','status','employerVerification','publishedAt','closesAt'])||!uuid(v.id)||!text(v.title)||!text(v.industry)||!text(v.location)||!text(v.experience)||v.status!=='approved'||v.employerVerification!=='verified'||!Number.isSafeInteger(v.publishedAt)||v.publishedAt>now||!Number.isSafeInteger(v.closesAt)||v.closesAt<=now||priorReservation!==false)return denied();
 const matched=filterMatches(b.keyword,v.title)&&filterMatches(b.industry,v.industry)&&filterMatches(b.location,v.location)&&filterMatches(b.experience,v.experience);
 if(!matched)return denied();
 return Object.freeze({status:'matched_for_review',kind:'candidate_job_alert',frequency:b.frequency,locale:c.locale,deliveryAuthorized:false});
}
