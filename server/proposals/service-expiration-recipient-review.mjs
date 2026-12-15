// Offline recipient/consent assessment. Trusted readers must supply current
// persisted evidence under locks. This is NOT a queue admission or send permit.
import {prepareServiceExpirationNotifications} from './service-expiration-notification-review.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v?Date.parse(v):NaN;
const chat=v=>Number.isSafeInteger(v)&&v>0;
const inactive=Object.freeze({reviewOnly:true,deliveryEnabled:false,deliveryAuthorized:false,queueCreated:false,notificationSent:false,renewalAuthorized:false,paymentCollected:false,promotionActivated:false});
export function reviewExpirationRecipient({enabled=false,evidence,latestReview=null,notice,founderConfig=null,recipient=null}={}){
 if(enabled!==true)return Object.freeze({status:'unavailable',recipientVerified:false,consentVerified:false,...inactive});
 const prepared=prepareServiceExpirationNotifications({enabled:true,evidence,latestReview,noticeDays:30});
 const now=evidence.now;
 const result=(status,recipientVerified=false,consentVerified=false)=>Object.freeze({status,recipientVerified,consentVerified,...inactive});
 if(!notice||typeof notice!=='object'||Array.isArray(notice)||!['founder','employer'].includes(notice.audience))return result('notice_unconfirmed');
 const candidate=prepared.proposals.find(p=>p.key===notice.key&&p.audience===notice.audience);
 if(!candidate||['companyId','targetKind','targetId','code','targetExpiresAt'].some(k=>notice[k]!==candidate[k])||notice.ownerId!==(notice.audience==='employer'?evidence.company.ownerId:null))return result('notice_unconfirmed');
 const created=time(notice.createdAt),expiry=time(notice.targetExpiresAt);
 if(!Number.isFinite(created)||created>now||now-created>86400000||(notice.code==='target_expiring'?created>=expiry:created<expiry))return result('notice_stale');
 // Founder identity/configuration is separate from user bot account links.
 // Both require continuous explicit consent at the time of the source record.
 if(!recipient||typeof recipient!=='object'||Array.isArray(recipient)||recipient.accountActive!==true||recipient.roleCount!==1||!id(recipient.userId)||!chat(recipient.chatId))return result('recipient_unconfirmed');
 if(notice.audience==='founder'){
  if(!founderConfig||founderConfig.verified!==true||!id(founderConfig.userId)||!chat(founderConfig.chatId)||recipient.userId!==founderConfig.userId||recipient.chatId!==founderConfig.chatId||recipient.role!=='admin')return result('recipient_unconfirmed');
  const configured=time(founderConfig.configuredSince),consent=time(founderConfig.consentSince);
  if(founderConfig.enabled!==true||!Number.isFinite(configured)||!Number.isFinite(consent)||configured>created||consent>created)return result('consent_unconfirmed',true);
 }else{
  if(recipient.userId!==notice.ownerId||recipient.role!=='employer'||recipient.linkVerified!==true||!['en','km','zh'].includes(recipient.locale))return result('recipient_unconfirmed');
  const linked=time(recipient.linkedAt),consent=time(recipient.consentSince);
  if(recipient.enabled!==true||!Number.isFinite(linked)||!Number.isFinite(consent)||linked>created||consent>created)return result('consent_unconfirmed',true);
 }
 // Never expose chat IDs, owner identity, or message content from this boundary.
 return result('recipient_review_passed',true,true);
}
