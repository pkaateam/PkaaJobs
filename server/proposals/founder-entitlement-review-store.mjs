// Founder-only review evidence and decision transaction. Never grants paid rights.
import {createHash} from 'node:crypto';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {reviewServiceEntitlement,fingerprintServiceEntitlement} from './service-entitlement-review.mjs';
import {reviewServiceLifecycle} from './service-lifecycle-review.mjs';
import {prepareServiceExpirationNotifications} from './service-expiration-notification-review.mjs';
import {readExpirationRecipientReview} from './service-expiration-recipient-db.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const plans=Object.freeze({'featured-single':'job','featured-weekly':'job','sponsorship-monthly':'advertisement'});
const decisions=new Set(['eligible_for_further_review','defer','reject']);
const one=(r)=>{if(r?.rows?.length!==1)throw Error('Evidence unavailable');return r.rows[0];};
const optional=r=>{if(!Array.isArray(r?.rows)||r.rows.length>1)throw Error('Evidence unconfirmed');return r.rows[0]??null;};
const inactive={entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false};
export function createFounderEntitlementReviewStore({enabled=false,allowExpirationRecords=false,allowRecipientReview=false,allowExpirationPreview=false,allowExpirationStaging=false,founderConfig=null,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 async function run(credential,actorId,input,write,lifecycle=false,recordExpiration=false,recipientReview=false,preparePreview=false,stageNotice=false){
  if(enabled!==true||actorId!==founderId||recordExpiration&&allowExpirationRecords!==true||recipientReview&&allowRecipientReview!==true||preparePreview&&allowExpirationPreview!==true||stageNotice&&allowExpirationStaging!==true)throw Error('Entitlement review unavailable');
  const keys=['companyId','requestId','targetId','targetKind',...(write?['eventId','expectedPreviousEventId','expectedFingerprint','decision','reason','confirmed']:recipientReview?['noticeKey',...(stageNotice?['confirmed']:[])]:lifecycle?['noticeDays',...(recordExpiration?['confirmed']:[])]:[])];
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||!keys.every(k=>Object.hasOwn(input,k))||![input.companyId,input.requestId,input.targetId].every(id)||!['job','advertisement'].includes(input.targetKind))throw Error('Invalid review request');
  if(write&&(!id(input.eventId)||input.expectedPreviousEventId!==null&&!id(input.expectedPreviousEventId)||input.eventId===input.expectedPreviousEventId||!hash(input.expectedFingerprint)||!decisions.has(input.decision)||input.confirmed!==true||typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.trim().length>500||/[\x00-\x1f\x7f]/.test(input.reason)))throw Error('Invalid review decision');
  if(lifecycle&&!recipientReview&&(!Number.isInteger(input.noticeDays)||input.noticeDays<1||input.noticeDays>30))throw Error('Invalid expiry review horizon');
  if(recipientReview&&!hash(input.noticeKey))throw Error('Invalid notice identity');
  if((recordExpiration||stageNotice)&&input.confirmed!==true)throw Error('Explicit review recording confirmation required');
  const {companyId,requestId,targetId,targetKind}=input;
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    // Serialize with subscription decisions and quotation cancellation.
    const c=one(await db.query('select id,owner_id,verification_status from public.companies where id=$1::uuid for update',[companyId]));
    const q=one(await db.query('select id,company_id,requested_by,plan_id,price_revision,status from private.business_service_requests where id=$1::uuid and company_id=$2::uuid for update',[requestId,companyId]));
    if(c.id!==companyId||!id(c.owner_id)||q.id!==requestId||q.company_id!==companyId||!Object.hasOwn(plans,q.plan_id)||plans[q.plan_id]!==targetKind)throw Error('Quotation scope changed');
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['pkaajobs:business-price:'+q.plan_id]);
    const p=one(await db.query('select plan_id,revision,amount::text,currency from private.business_service_prices where plan_id=$1 and revision=$2 for share',[q.plan_id,q.price_revision]));
    if(p.plan_id!==q.plan_id||p.revision!==q.price_revision)throw Error('Quotation price changed');
    const role=optional(await db.query("select user_id from public.user_roles where user_id=$1::uuid and role='employer' for share",[c.owner_id]));
    const company={id:companyId,ownerId:c.owner_id,verified:c.verification_status==='verified'&&role?.user_id===c.owner_id};
    const quote={requestId,companyId,requestedBy:q.requested_by,planId:q.plan_id,priceRevision:p.revision,amount:p.amount,currency:p.currency,status:q.status};
    // Fixed SQL branches; never interpolate caller-provided identifiers.
    const targetRow=one(await db.query(targetKind==='job'?"select id,company_id,status,is_sponsored,to_char(expires_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as expires_at from public.jobs where id=$1::uuid and company_id=$2::uuid for share":"select id,company_id,status,to_char(start_date at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as starts_at,to_char(end_date at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as expires_at from public.advertisements where id=$1::uuid and company_id=$2::uuid for share",[targetId,companyId]));
    if(targetRow.id!==targetId||targetRow.company_id!==companyId)throw Error('Target ownership changed');
    const target={id:targetId,companyId,kind:targetKind,status:targetRow.status,expiresAt:targetRow.expires_at,...(targetKind==='job'?{isSponsored:targetRow.is_sponsored}:{startsAt:targetRow.starts_at})};
    const pub=optional(await db.query('select e.event_id,e.plan_id,e.revision,e.decision,p.amount::text,p.currency from private.business_price_publication_heads h join private.business_price_publication_events e on e.plan_id=h.plan_id and e.event_id=h.event_id join private.business_service_prices p on p.plan_id=e.plan_id and p.revision=e.revision where h.plan_id=$1',[q.plan_id]));
    const publication=pub?{eventId:pub.event_id,planId:pub.plan_id,revision:pub.revision,decision:pub.decision,amount:pub.amount,currency:pub.currency}:null;
    const sub=q.plan_id==='featured-single'?null:optional(await db.query('select e.event_id,e.request_id,e.company_id,e.plan_id,e.price_revision,e.decision from private.business_subscription_review_events e where e.request_id=$1::uuid and not exists(select 1 from private.business_subscription_review_events n where n.request_id=e.request_id and n.previous_event_id=e.event_id)',[requestId]));
    const subscriptionReview=sub?{eventId:sub.event_id,requestId:sub.request_id,companyId:sub.company_id,planId:sub.plan_id,priceRevision:sub.price_revision,decision:sub.decision}:null;
    const evidence={company,quote,target,publication,subscriptionReview,now:now()};
    const readiness=reviewServiceEntitlement(evidence);
    const headProjection=lifecycle?"e.event_id,e.request_id,e.company_id,e.plan_id,e.price_revision,e.target_id,e.target_kind,e.decision,to_char(e.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at":'e.event_id,e.decision';
    const head=optional(await db.query('select '+headProjection+' from private.business_entitlement_review_events e where e.request_id=$1::uuid and e.target_kind=$2 and e.target_id=$3::uuid and not exists(select 1 from private.business_entitlement_review_events n where n.request_id=e.request_id and n.target_kind=e.target_kind and n.target_id=e.target_id and n.previous_event_id=e.event_id)',[requestId,targetKind,targetId]));
    if(head&&(!id(head.event_id)||!decisions.has(head.decision)))throw Error('Review head invalid');
    const previousEventId=head?.event_id??null;
    // Bind exact normalized evidence and eligibility; clock changes alone do not change fingerprint.
    const fingerprint=createHash('sha256').update(JSON.stringify(['pkaajobs:founder-entitlement-decision:v1',fingerprintServiceEntitlement(evidence),previousEventId])).digest('hex');
    let output={quote,target,readiness,previousEventId,evidenceFingerprint:fingerprint,...inactive};
    if(lifecycle){
     const latestReview=head?{eventId:head.event_id,requestId:head.request_id,companyId:head.company_id,planId:head.plan_id,priceRevision:head.price_revision,targetId:head.target_id,targetKind:head.target_kind,decision:head.decision,createdAt:head.created_at}:null;
     output=recipientReview?await readExpirationRecipientReview({db,evidence,latestReview,noticeKey:input.noticeKey,founderId,founderConfig,now,preparePreview}):reviewServiceLifecycle({evidence,latestReview,noticeDays:input.noticeDays});
     if(stageNotice){
      const assessment=output,preview=assessment.preview;
      const safe={reviewOnly:true,deliveryEnabled:false,deliveryAuthorized:false,notificationSent:false,queueCreated:false,renewalAuthorized:false,paymentCollected:false,promotionActivated:false};
      if(assessment.status!=='preview_prepared')output=Object.freeze({status:assessment.status,staged:false,...safe});
      else{
       if(assessment.recipientVerified!==true||assessment.consentVerified!==true||assessment.previewOnly!==true||assessment.deliveryEnabled!==false||assessment.deliveryAuthorized!==false||!['founder','user'].includes(preview?.botRole)||!['en','km','zh'].includes(preview.locale))throw Error('Staging evidence unconfirmed');
       const audience=preview.botRole==='founder'?'founder':'employer';
       const values=[input.noticeKey,audience,preview.locale,'expiry-v1',actorId];
       const row=optional(await db.query('insert into private.business_expiration_notice_staging(notice_key,audience,locale,template_version,staged_by) values($1,$2,$3,$4,$5::uuid) on conflict(notice_key) do nothing returning notice_key,audience,bot_role,locale,template_version,staged_by',values));
       const fields=['notice_key','audience','locale','template_version','staged_by'];
       if(row){
        if(fields.some((k,i)=>row[k]!==values[i])||row.bot_role!==preview.botRole)throw Error('Staging record unconfirmed');
        output=Object.freeze({status:'staged_for_review',staged:true,noticeKey:input.noticeKey,botRole:preview.botRole,locale:preview.locale,...safe});
       }else{
        const prior=one(await db.query('select notice_key,audience,bot_role from private.business_expiration_notice_staging where notice_key=$1 and audience=$2 for share',[input.noticeKey,audience]));
        if(prior.notice_key!==input.noticeKey||prior.audience!==audience||prior.bot_role!==preview.botRole)throw Error('Staging duplicate unconfirmed');
        output=Object.freeze({status:'duplicate_staging_suppressed',staged:false,noticeKey:input.noticeKey,...safe});
       }
      }
     }
     if(recordExpiration){
      const preparation=prepareServiceExpirationNotifications({enabled:true,evidence,latestReview,noticeDays:input.noticeDays});
      const recorded=[];let duplicates=0;
      for(const proposal of preparation.proposals){
       const values=[proposal.key,proposal.audience,companyId,proposal.audience==='employer'?company.ownerId:null,targetKind,targetId,proposal.targetExpiresAt,proposal.code];
       // Company and target evidence is locked above. Database constraints also
       // protect against concurrent writers using the same semantic scope.
       const row=optional(await db.query('insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,owner_id,target_kind,target_id,target_expires_at,notice_code) values($1,$2,$3::uuid,$4::uuid,$5,$6::uuid,$7::timestamptz,$8) on conflict do nothing returning notice_key,audience,company_id,owner_id,target_kind,target_id,notice_code',values));
       const fields=['notice_key','audience','company_id','owner_id','target_kind','target_id'];
       if(row){if(fields.some((k,i)=>row[k]!==values[i])||row.notice_code!==proposal.code)throw Error('Expiry review record unconfirmed');recorded.push(proposal);}
       else{
        // Do not mistake a hash collision or mismatched persisted scope for a duplicate.
        const prior=one(await db.query('select notice_key,audience,company_id,owner_id,target_kind,target_id,notice_code from private.business_expiration_notice_reviews where notice_key=$1 and audience=$2 and company_id=$3::uuid and owner_id is not distinct from $4::uuid and target_kind=$5 and target_id=$6::uuid and target_expires_at=$7::timestamptz and notice_code=$8 for share',values));
        if(fields.some((k,i)=>prior[k]!==values[i])||prior.notice_code!==proposal.code)throw Error('Expiry review duplicate unconfirmed');duplicates++;
       }
      }
      output=Object.freeze({companyId,requestId,targetId,targetKind,noticeDays:input.noticeDays,status:recorded.length?'recorded':duplicates?'duplicate_review_suppressed':'no_notice_required',records:Object.freeze(recorded),suppressedDuplicates:duplicates,deliveryEnabled:false,notificationSent:false,renewalAuthorized:false,renewalCreated:false,...inactive});
     }
    }
    if(write){
     if(input.expectedPreviousEventId!==previousEventId||input.expectedFingerprint!==fingerprint||input.decision==='eligible_for_further_review'&&!readiness.eligibleForFurtherReview)throw Error('Review evidence changed');
     // A mismatched current publication is included in the fingerprint but cannot
     // be stored as a quote-bound publication foreign key.
     const pubId=publication?.revision===quote.priceRevision?publication.eventId:null,subId=subscriptionReview?.eventId??null;
     const values=[input.eventId,requestId,companyId,quote.planId,quote.priceRevision,targetKind,targetId,pubId,subId,previousEventId,actorId,input.decision,input.reason.trim(),fingerprint];
     const row=one(await db.query('insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,publication_event_id,subscription_review_event_id,previous_event_id,actor_id,decision,reason,evidence_fingerprint) values($1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7::uuid,$8::uuid,$9::uuid,$10::uuid,$11::uuid,$12,$13,$14) returning event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,publication_event_id,subscription_review_event_id,previous_event_id,actor_id,decision,reason,evidence_fingerprint',values));
     const fields=['event_id','request_id','company_id','plan_id','price_revision','target_kind','target_id','publication_event_id','subscription_review_event_id','previous_event_id','actor_id','decision','reason','evidence_fingerprint'];
     if(fields.some((k,i)=>row[k]!==values[i]))throw Error('Review audit unconfirmed');
     output={eventId:input.eventId,companyId,requestId,targetId,targetKind,previousEventId,decision:input.decision,evidenceFingerprint:fingerprint,recorded:true,...inactive};
    }
    const check=one(await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator'));
    if(check.actor!==founderId||check.active!==true||check.administrator!==true)throw Error('Founder authorization changed');
    return output;
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 }
 return Object.freeze({inspect:(credential,actorId,input)=>run(credential,actorId,input,false),decide:(credential,actorId,input)=>run(credential,actorId,input,true),lifecycle:(credential,actorId,input)=>run(credential,actorId,input,false,true),recordExpirationReviews:(credential,actorId,input)=>run(credential,actorId,input,false,true,true),reviewExpirationRecipient:(credential,actorId,input)=>run(credential,actorId,input,false,true,false,true),prepareExpirationPreview:(credential,actorId,input)=>run(credential,actorId,input,false,true,false,true,true),stageExpirationNotice:(credential,actorId,input)=>run(credential,actorId,input,false,true,false,true,true,true)});
}
