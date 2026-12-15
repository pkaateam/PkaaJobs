// Internal review adapter, only callable inside a verified founder transaction
// with locked, freshly read company, quotation and target evidence.
// No new database grants, queue insertion, scheduler or transport.
import {reviewExpirationRecipient} from './service-expiration-recipient-review.mjs';
import {prepareExpirationNotificationPreview} from './service-expiration-notification-preview.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const optional=r=>{if(!Array.isArray(r?.rows)||r.rows.length>1)throw Error('Recipient evidence unconfirmed');return r.rows[0]??null;};
const chat=v=>typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
export async function readExpirationRecipientReview({db,evidence,latestReview=null,noticeKey,founderId,founderConfig=null,now=Date.now,preparePreview=false}={}){
 if(typeof db?.query!=='function'||!hash(noticeKey)||!id(founderId)||typeof now!=='function')throw Error('Trusted recipient review configuration required');
 const {company,target}=evidence;
 // Floor source creation time; round link/consent forward to the next
 // millisecond if needed, so timestamp precision never admits late consent.
 const row=optional(await db.query("select notice_key,audience,company_id,owner_id,target_kind,target_id,notice_code,to_char(target_expires_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as target_expires_at,to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as created_at from private.business_expiration_notice_reviews where notice_key=$1 and company_id=$2::uuid and target_kind=$3 and target_id=$4::uuid for share",[noticeKey,company.id,target.kind,target.id]));
 const notice=row?{key:row.notice_key,audience:row.audience,companyId:row.company_id,ownerId:row.owner_id,targetKind:row.target_kind,targetId:row.target_id,code:row.notice_code,targetExpiresAt:row.target_expires_at,createdAt:row.created_at}:null;
 if(row&&(row.notice_key!==noticeKey||row.company_id!==company.id||row.target_kind!==target.kind||row.target_id!==target.id))throw Error('Notice scope unconfirmed');
 const assess=(recipient=null)=>(preparePreview===true?prepareExpirationNotificationPreview:reviewExpirationRecipient)({enabled:true,evidence:{...evidence,now:now()},latestReview,notice,recipient,founderConfig});
 const preliminary=assess();
 if(preliminary.status!=='recipient_unconfirmed')return preliminary;
 const userId=notice.audience==='founder'?founderId:company.ownerId;
 if(notice.audience==='founder'&&founderConfig?.userId!==founderId)return preliminary;
 // NOWAIT avoids inversion with ordinary account-first employer mutations;
 // a conflicting account operation fails closed instead of waiting for it.
 const user=optional(await db.query("select id,not is_anonymous and (banned_until is null or banned_until<=clock_timestamp()) as account_active from auth.users where id=$1::uuid for update nowait",[userId]));
 if(!user||user.id!==userId||user.account_active!==true)return preliminary;
 const access=optional(await db.query('select user_id,suspended from private.account_access_state where user_id=$1::uuid for share nowait',[userId]));
 if(access&&(access.user_id!==userId||access.suspended!==false))return preliminary;
 const roles=await db.query('select user_id,role::text as role from public.user_roles where user_id=$1::uuid for share nowait',[userId]);
 if(!Array.isArray(roles?.rows)||roles.rows.length!==1||roles.rows[0].user_id!==userId||roles.rows[0].role!==(notice.audience==='founder'?'admin':'employer'))return preliminary;
 const identity={userId,role:roles.rows[0].role,roleCount:1,accountActive:true};
 if(notice.audience==='founder')return assess({...identity,chatId:founderConfig.chatId});
 const link=optional(await db.query("select l.user_id,l.telegram_user_id::text as chat_id,p.enabled,p.locale,to_char(date_trunc('milliseconds',l.linked_at+interval '999 microseconds') at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as linked_at,to_char(date_trunc('milliseconds',p.consent_since+interval '999 microseconds') at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as consent_since from private.telegram_account_links l join private.telegram_notification_preferences p on p.user_id=l.user_id where l.user_id=$1::uuid for share of l,p nowait",[userId]));
 if(!link||link.user_id!==userId)return preliminary;
 return assess({...identity,chatId:chat(link.chat_id),linkVerified:true,enabled:link.enabled,locale:link.locale,linkedAt:link.linked_at,consentSince:link.consent_since});
}
