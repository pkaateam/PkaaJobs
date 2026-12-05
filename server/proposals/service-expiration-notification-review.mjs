// Offline notification planning only. No scheduler, recipient binding, delivery,
// automatic renewal or payment. Input evidence must come from trusted storage.
import {createHash} from 'node:crypto';
import {reviewServiceLifecycle} from './service-lifecycle-review.mjs';
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const DAY=86400000;
const inactive=Object.freeze({deliveryEnabled:false,notificationSent:false,renewalAuthorized:false,renewalCreated:false,paymentCollected:false,entitlementGranted:false,promotionActivated:false,autoRenewalEnabled:false});
export function prepareServiceExpirationNotifications({enabled=false,evidence,latestReview=null,noticeDays=7,previousKeys=[]}={}){
 if(enabled!==true)return Object.freeze({status:'unavailable',proposals:Object.freeze([]),...inactive});
 if(!Array.isArray(previousKeys)||previousKeys.length>1000||Array.from(previousKeys).some(k=>!digest(k))||new Set(previousKeys).size!==previousKeys.length)throw Error('Invalid prior notification evidence');
 const lifecycle=reviewServiceLifecycle({evidence,latestReview,noticeDays});
 const {company,quote,target,now}=evidence;
 const end=target.expiresAt===null?null:Date.parse(target.expiresAt);
 const expired=end!==null&&end<=now;
 // Closed/rejected targets and cancelled quotations are not reminder candidates.
 // A terminal state alone is not proof that the scheduled expiry occurred.
 const eligible=target.kind==='job'?['approved','expired'].includes(target.status):['approved','active','ended'].includes(target.status);
 const actualEndStatus=target.kind==='job'?target.status==='expired':target.status==='ended';
 const valid=company.verified===true&&quote.requestedBy===company.ownerId&&quote.status==='quote_review'&&eligible&&end!==null&&(!actualEndStatus||expired);
 const code=!valid?null:expired?'target_expired':lifecycle.targetWindow==='expiring_within_horizon'&&end-now<=noticeDays*DAY?'target_expiring':null;
 const proposals=[],seen=new Set(previousKeys);let suppressedDuplicates=0;
 if(code){
  // Target, not quote, is the deduplication boundary. A changed expiry or
  // employer owner identity creates a distinct review candidate, never a send permit.
  // Repeated ownership by the same identity is not an independently verified epoch.
  for(const audience of ['founder','employer']){
   const key=createHash('sha256').update(JSON.stringify(['pkaajobs:target-expiry-notice:v1',audience,company.id,audience==='employer'?company.ownerId:null,target.kind,target.id,new Date(end).toISOString(),code])).digest('hex');
   if(seen.has(key)){suppressedDuplicates++;continue;}
   proposals.push(Object.freeze({key,audience,companyId:company.id,targetKind:target.kind,targetId:target.id,code,targetExpiresAt:new Date(end).toISOString(),reviewOnly:true,paidServicePeriodVerified:false,recipientVerified:false,consentVerified:false,...inactive}));
  }
 }
 return Object.freeze({status:proposals.length?'prepared':suppressedDuplicates?'duplicate_review_suppressed':'no_notice_required',proposals:Object.freeze(proposals),suppressedDuplicates,noticeDays,...inactive});
}
