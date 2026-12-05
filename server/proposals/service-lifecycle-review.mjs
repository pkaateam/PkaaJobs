// Review-only lifecycle assessment. Target dates are NOT paid service dates.
import {reviewServiceEntitlement,fingerprintServiceEntitlement} from './service-entitlement-review.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const DAY=86400000;
const date=v=>v===null||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
// Shared target-window calculation. Does not establish a paid service period.
export function classifyServiceTargetWindow({target,now,noticeDays=7}={}){
 if(!Number.isInteger(noticeDays)||noticeDays<1||noticeDays>30||!Number.isSafeInteger(now)||now<0||!['job','advertisement'].includes(target?.kind)||!date(target.expiresAt)||target.kind==='job'&&!['draft','pending','approved','rejected','closed','expired'].includes(target.status)||target.kind==='advertisement'&&(!['pending','approved','active','paused','rejected','ended'].includes(target.status)||!date(target.startsAt)||target.startsAt!==null&&target.expiresAt!==null&&Date.parse(target.startsAt)>=Date.parse(target.expiresAt)))throw Error('Invalid target validity evidence');
 const end=target.expiresAt===null?null:Date.parse(target.expiresAt);
 const start=target.kind==='advertisement'&&target.startsAt!==null?Date.parse(target.startsAt):null;
 const terminal=target.kind==='job'?['closed','expired','rejected'].includes(target.status):['ended','rejected'].includes(target.status);
 const targetWindow=terminal||end!==null&&end<=now?'ended':start!==null&&start>now?'scheduled':end===null?'no_expiry_recorded':end-now<=noticeDays*DAY?'expiring_within_horizon':'not_due';
 return Object.freeze({targetWindow,targetStartsAt:target.kind==='advertisement'?target.startsAt:null,targetExpiresAt:target.expiresAt,noticeDays,targetExpiryReviewNeeded:targetWindow==='ended'||end!==null&&end>now&&end-now<=noticeDays*DAY});
}
// A trusted server supplies the exact current entitlement evidence and, when
// present, the latest persisted founder review. No active service ledger exists.
export function reviewServiceLifecycle({evidence,latestReview=null,noticeDays=7}={}){
 if(!Number.isInteger(noticeDays)||noticeDays<1||noticeDays>30)throw Error('Invalid expiry review horizon');
 const readiness=reviewServiceEntitlement(evidence);
 const {quote,target,now}=evidence;
 if(latestReview!==null&&(!id(latestReview.eventId)||latestReview.companyId!==quote.companyId||latestReview.requestId!==quote.requestId||latestReview.planId!==quote.planId||latestReview.priceRevision!==quote.priceRevision||latestReview.targetId!==target.id||latestReview.targetKind!==target.kind||!['eligible_for_further_review','defer','reject'].includes(latestReview.decision)||!stamp(latestReview.createdAt)||Date.parse(latestReview.createdAt)>now))throw Error('Invalid historical review');
 const window=classifyServiceTargetWindow({target,now,noticeDays});
 const recurring=quote.planId==='featured-weekly'||quote.planId==='sponsorship-monthly';
 // A historical founder decision does not certify current evidence or payment.
 // No eligible renewal is inferred from a target's end date or quote age.
 const renewalReview=!recurring?'not_recurring':quote.status==='cancelled'?'quotation_cancelled':!readiness.eligibleForFurtherReview||window.targetWindow==='ended'?'current_review_blocked':latestReview===null?'founder_review_required':latestReview.decision==='reject'?'historical_review_rejected':latestReview.decision==='defer'?'historical_review_deferred':'verified_service_period_required';
 return Object.freeze({companyId:quote.companyId,requestId:quote.requestId,planId:quote.planId,targetId:target.id,targetKind:target.kind,priceRevision:quote.priceRevision,...window,renewalReview,latestReviewEventId:latestReview?.eventId??null,latestReviewDecision:latestReview?.decision??null,currentEvidenceFingerprint:fingerprintServiceEntitlement(evidence),currentBlockers:readiness.blockers,servicePeriodVerified:false,renewalAuthorized:false,renewalCreated:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,notificationSent:false,startsAt:null,expiresAt:null});
}
