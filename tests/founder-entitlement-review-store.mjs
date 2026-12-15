import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fingerprintServiceEntitlement} from '../server/proposals/service-entitlement-review.mjs';
import {createFounderEntitlementReviewStore} from '../server/proposals/founder-entitlement-review-store.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const founder=id(1),owner=id(2),companyId=id(3),requestId=id(4),targetId=id(5),session=id(6),publicationId=id(7),subscriptionId=id(8),eventId=id(9),token='synthetic.fixture.token';
let integrated=false,auditRow=null;
const expirationRecords=new Map(),stagingRecords=new Map();let pendingExpirationRecords=null,pendingStagingRecords=null;
let clock=Date.parse('2026-12-03T12:00:00Z'),mode='normal',head=null,checks=0,connections=0,calls=[],releases=[];
const now=()=>clock,scope={companyId,requestId,targetId,targetKind:'job'};
const fields=['event_id','request_id','company_id','plan_id','price_revision','target_kind','target_id','publication_event_id','subscription_review_event_id','previous_event_id','actor_id','decision','reason','evidence_fingerprint'];
const config={founderId:founder,now,verifyCredential:async()=>({sub:founder,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push({sql,p});
 if(['begin','commit','rollback'].includes(sql)){
  if(sql==='begin'){pendingExpirationRecords=new Map(expirationRecords);pendingStagingRecords=new Map(stagingRecords);}
  if(sql==='commit'&&pendingExpirationRecords){expirationRecords.clear();for(const [k,v] of pendingExpirationRecords)expirationRecords.set(k,v);}
  if(sql==='commit'&&pendingStagingRecords){stagingRecords.clear();for(const [k,v] of pendingStagingRecords)stagingRecords.set(k,v);}
  if(sql!=='begin'){pendingExpirationRecords=null;pendingStagingRecords=null;}
  return {command:sql.toUpperCase()};
 }
 if(sql.startsWith('select set_config')||sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(p,[founder]);return {rows:[{id:founder}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(p,[session,founder]);return {rows:mode==='admissionSessionMissing'?[]:[{id:session}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:mode!=='limited'}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founder,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select id from public.companies'))return {rows:[{id:companyId}]};
 if(sql.startsWith('select id,company_id,plan_id,price_revision'))return {rows:[{id:requestId,company_id:companyId,plan_id:'featured-weekly',price_revision:'v1'}]};
 if(sql.startsWith('select id,owner_id'))return {rows:[{id:companyId,owner_id:owner,verification_status:'verified'}]};
 if(sql.startsWith('select id,company_id,requested_by'))return {rows:[{id:requestId,company_id:companyId,requested_by:owner,plan_id:'featured-weekly',price_revision:'v1',status:mode==='cancelled'?'cancelled':'quote_review'}]};
 if(sql.startsWith('select plan_id,revision'))return {rows:[{plan_id:'featured-weekly',revision:'v1',amount:'12.50',currency:'USD'}]};
 if(sql.startsWith('select notice_key,audience,company_id,owner_id,target_kind,target_id,notice_code,to_char')){
  const row=pendingExpirationRecords.get(p[0]);return {rows:row&&row.company_id===p[1]&&row.target_kind===p[2]&&row.target_id===p[3]?[{...row,created_at:new Date(clock-1000).toISOString()}]:[]};
 }
 if(sql.startsWith('select id,not is_anonymous'))return {rows:[{id:p[0],account_active:mode!=='recipientBanned'}]};
 if(sql.startsWith('select user_id,suspended'))return {rows:mode==='recipientSuspended'?[{user_id:p[0],suspended:true}]:[]};
 if(sql.startsWith('select user_id,role::text'))return {rows:mode==='recipientMultipleRoles'?[{user_id:p[0],role:'employer'},{user_id:p[0],role:'admin'}]:[{user_id:p[0],role:p[0]===founder?'admin':'employer'}]};
 if(sql.includes('from private.telegram_account_links l join private.telegram_notification_preferences')){
  if(mode==='recipientUnlinked')return {rows:[]};
  return {rows:[{user_id:p[0],chat_id:'123456',enabled:mode!=='recipientOptedOut',locale:'km',linked_at:new Date(clock-2000).toISOString(),consent_since:new Date(clock-(mode==='recipientReoptedIn'?500:2000)).toISOString()}]};
 }
 if(sql.startsWith('select user_id'))return {rows:mode==='roleMissing'?[]:[{user_id:owner}]};
 if(sql.includes('from public.jobs'))return {rows:[{id:targetId,company_id:mode==='foreign'?id(90):companyId,status:'approved',is_sponsored:mode==='sponsored',expires_at:'2026-12-10T12:00:00.000Z'}]};
 if(sql.includes('from private.business_price_publication_heads'))return {rows:[{event_id:publicationId,plan_id:'featured-weekly',revision:mode==='newPrice'?'v2':'v1',decision:mode==='withdrawn'?'withdraw':'publish',amount:'12.50',currency:'USD'}]};
 if(sql.includes('from private.business_subscription_review_events e'))return {rows:[{event_id:subscriptionId,request_id:requestId,company_id:companyId,plan_id:'featured-weekly',price_revision:'v1',decision:mode==='rejected'?'reject':'eligible_for_review'}]};
 if(sql.includes('from private.business_entitlement_review_events e')){
  if(sql.includes('as created_at')&&!sql.includes('e.evidence_fingerprint'))return {rows:auditRow?[auditRow]:[]};
  if(integrated&&sql.includes('e.evidence_fingerprint'))return {rows:auditRow&&(!sql.includes('($5::uuid')||p[4]===null||p[4]===auditRow.event_id)?[auditRow]:[]};
  return {rows:head?[head]:[]};
 }
 if(sql.startsWith('insert into private.business_expiration_notice_staging')){
  const [notice_key,audience,locale,template_version,staged_by]=p;
  if(mode==='stagingCollision'||pendingStagingRecords.has(notice_key))return {rows:[]};
  const row={notice_key,audience,locale,template_version,staged_by,bot_role:audience==='founder'?'founder':'user'};
  pendingStagingRecords.set(notice_key,row);
  return {rows:[mode==='stagingBadReturn'?{...row,bot_role:'invalid'}:row]};
 }
 if(sql.startsWith('select notice_key,audience,bot_role from private.business_expiration_notice_staging')){
  const row=pendingStagingRecords.get(p[0]);return {rows:row&&row.audience===p[1]?[row]:[]};
 }
 if(sql.startsWith('insert into private.business_expiration_notice_reviews')){
  const [notice_key,audience,company_id,owner_id,target_kind,target_id,target_expires_at,notice_code]=p;
  if(mode==='noticeCollision'||pendingExpirationRecords.has(notice_key))return {rows:[]};
  const row={notice_key,audience,company_id,owner_id,target_kind,target_id,target_expires_at,notice_code};pendingExpirationRecords.set(notice_key,row);
  return {rows:[mode==='noticeBadReturn'?{...row,target_id:id(99)}:row]};
 }
 if(sql.startsWith('select notice_key,audience,company_id,owner_id,target_kind,target_id,notice_code from private.business_expiration_notice_reviews')){
  const row=pendingExpirationRecords.get(p[0]);return {rows:row&&mode!=='noticeCollision'&&['notice_key','audience','company_id','owner_id','target_kind','target_id','target_expires_at','notice_code'].every((k,i)=>row[k]===p[i])?[row]:[]};
 }
 if(sql.startsWith('insert into private.business_entitlement_review_events')){
  if(mode==='writeFailed')return {rows:[]};
  const row=Object.fromEntries(fields.map((k,i)=>[k,p[i]]));
  if(integrated){auditRow={...row,created_at:'2026-12-03T12:00:01.000001Z'};head={event_id:row.event_id,decision:row.decision};}
  return {rows:[row]};
 }
 throw Error('Unexpected query: '+sql);
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createFounderEntitlementReviewStore(config).inspect(token,founder,scope));
const store=createFounderEntitlementReviewStore({...config,enabled:true});
await assert.rejects(()=>store.inspect(token,id(99),scope));assert.equal(connections,0);
const snapshot=await store.inspect(token,founder,scope);
assert.equal(snapshot.readiness.eligibleForFurtherReview,true);assert.match(snapshot.evidenceFingerprint,/^[a-f0-9]{64}$/);assert.equal(snapshot.previousEventId,null);
assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
const canonical=fingerprintServiceEntitlement({
 company:{id:companyId,ownerId:owner,verified:true},
 quote:snapshot.quote,target:snapshot.target,
 publication:{eventId:publicationId,planId:'featured-weekly',revision:'v1',amount:'12.50',currency:'USD',decision:'publish'},
 subscriptionReview:{eventId:subscriptionId,requestId,companyId,planId:'featured-weekly',priceRevision:'v1',decision:'eligible_for_review'},
 now:now()
});
const expectedDigest=headId=>createHash('sha256').update(JSON.stringify(['pkaajobs:founder-entitlement-decision:v1',canonical,headId])).digest('hex');
assert.equal(snapshot.evidenceFingerprint,expectedDigest(null));
const decision={...scope,eventId,expectedPreviousEventId:null,expectedFingerprint:snapshot.evidenceFingerprint,decision:'eligible_for_further_review',reason:'Synthetic entitlement review',confirmed:true};
await assert.rejects(()=>store.decide(token,founder,{...decision,confirmed:false}));
for(const failure of ['foreign','roleMissing','cancelled','sponsored','newPrice','withdrawn','rejected','denied','revoked','writeFailed']){
 mode=failure;checks=0;calls=[];await assert.rejects(()=>store.decide(token,founder,decision));
 assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);
 if(!['revoked','writeFailed'].includes(failure))assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
}
mode='normal';checks=0;calls=[];clock+=1000;
assert.equal((await store.inspect(token,founder,scope)).evidenceFingerprint,snapshot.evidenceFingerprint);
const recorded=await store.decide(token,founder,decision);
assert.equal(recorded.recorded,true);assert.equal(recorded.eventId,eventId);for(const k of ['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'])assert.equal(recorded[k],false);
assert.equal(calls.filter(c=>c.sql.startsWith('insert into')).length,1);
head={event_id:eventId,decision:'eligible_for_further_review'};await assert.rejects(()=>store.decide(token,founder,{...decision,eventId:id(10)}));
const latest=await store.inspect(token,founder,scope);assert.notEqual(latest.evidenceFingerprint,snapshot.evidenceFingerprint);assert.equal(latest.previousEventId,eventId);assert.equal(latest.evidenceFingerprint,expectedDigest(eventId));
const deferred=await store.decide(token,founder,{...decision,eventId:id(10),expectedPreviousEventId:eventId,expectedFingerprint:latest.evidenceFingerprint,decision:'defer'});assert.equal(deferred.decision,'defer');
console.log('PASS founder entitlement transaction authorization, exact evidence, stale rejection, rollback and no activation');

const {createFounderEntitlementReviewHandler}=await import('../server/proposals/founder-entitlement-review-http.mjs');
const {createBusinessAdministrationRouter}=await import('../server/proposals/business-administration-router.mjs');
const origin='https://fixture.example.invalid',inspectPath='/business-admin/entitlement-review-inspect',decisionPath='/business-admin/entitlement-review-decision';
let admission={actorId:founder,allowed:true};
const httpConfig={...config,origin,authorizeRequest:async()=>admission};
const req=(path,body=scope,options={})=>new Request(origin+path,{method:'POST',headers:{origin:options.origin??origin,authorization:options.authorization??'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
const handler=createFounderEntitlementReviewHandler({...httpConfig,enabled:true,allowInspect:true,allowDecision:true});
const readOnly=createFounderEntitlementReviewHandler({...httpConfig,enabled:true,allowInspect:true});
const beforeHttp=connections;
assert.equal((await createFounderEntitlementReviewHandler(httpConfig)(req(inspectPath))).status,503);
assert.equal((await readOnly(req(decisionPath,decision))).status,503);
assert.equal((await handler(req(inspectPath,scope,{origin:'https://foreign.invalid'}))).status,403);
assert.equal((await handler(req(inspectPath,scope,{authorization:'invalid'}))).status,401);
assert.equal((await handler(req(inspectPath+'?x=1'))).status,400);
assert.equal((await handler(req(inspectPath,{...scope,actorId:founder}))).status,400);
assert.equal((await handler(req(decisionPath,{...decision,confirmed:false}))).status,400);
admission={actorId:id(99),allowed:true};assert.equal((await handler(req(inspectPath))).status,403);
admission={actorId:founder,allowed:false};assert.equal((await handler(req(inspectPath))).status,429);
assert.equal(connections,beforeHttp);
admission={actorId:founder,allowed:true};head=null;mode='normal';checks=0;
let response=await handler(req(inspectPath));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
const inspected=(await response.json()).review;
assert.equal(inspected.readiness.promotionActivated,false);
response=await handler(req(decisionPath,{...decision,expectedFingerprint:inspected.evidenceFingerprint}));assert.equal(response.status,201);
const httpEvent=(await response.json()).event;assert.equal(httpEvent.recorded,true);assert.equal(httpEvent.promotionActivated,false);
const disabledRouter=createBusinessAdministrationRouter({...httpConfig,features:{entitlementReviewInspect:true,entitlementReviewDecision:true}});
assert.equal((await disabledRouter(req(inspectPath))).status,503);assert.equal((await disabledRouter(req(decisionPath,decision))).status,503);
console.log('PASS founder entitlement HTTP authorization, separate feature gates, exact input and nonactivation');

const {createFounderEntitlementReviewClient}=await import('../client/proposals/founder-entitlement-review-client.mjs');
integrated=true;head=null;auditRow=null;mode='normal';checks=0;calls=[];
const features={entitlementReviewInspect:true,entitlementReviewDecision:true,entitlementReviewHistory:true};
let router=createBusinessAdministrationRouter({...config,origin,features});
let browserSession={owner:founder,generation:1,verifiedAdmin:true,accessToken:token},loseResponse=false;
const browser=createFounderEntitlementReviewClient({enabled:true,origin,founderId:founder,getSession:()=>browserSession,ensureSession:async()=>{},newId:()=>id(30),fetchImpl:async(url,options)=>{
 const headers=new Headers(options.headers);headers.set('origin',origin);
 const result=await router(new Request(url,{...options,headers}));
 if(loseResponse&&url.endsWith('/entitlement-review-decision')&&result.status===201)throw Error('Synthetic lost response after successful transaction');
 return result;
}});
const beforeClosed=connections;await assert.rejects(()=>browser.inspect(scope));assert.equal(connections,beforeClosed);
router=createBusinessAdministrationRouter({...config,origin,enabled:true,features});
mode='admissionSessionMissing';calls=[];const deniedAdmission=await router(req(inspectPath));assert.equal(deniedAdmission.status,403);assert.ok(calls.some(c=>c.sql==='rollback'));assert.ok(!calls.some(c=>c.sql.startsWith('select private.consume_account_access_rate_limit')||c.sql.startsWith('insert into')||c.sql.includes('from private.business_entitlement_review_events')));mode='normal';checks=0;calls=[];
const evidence=await browser.inspect(scope);assert.equal(evidence.readiness.eligibleForFurtherReview,true);
const choice={...scope,expectedFingerprint:evidence.evidenceFingerprint,expectedPreviousEventId:evidence.previousEventId,decision:'defer',reason:'Integrated promotion review',confirmed:true};
loseResponse=true;await assert.rejects(()=>browser.decide(choice));assert.equal(browser.status(scope).state,'unconfirmed');
assert.equal(auditRow.event_id,id(30));assert.equal(calls.filter(c=>c.sql.startsWith('insert into')).length,1);
await assert.rejects(()=>browser.decide(choice));
loseResponse=false;const recovered=await browser.history({...scope,eventId:id(30),limit:1});
assert.equal(recovered.records[0].eventId,id(30));assert.equal(browser.status(scope).state,'recorded');
assert.equal(recovered.promotionActivated,false);assert.equal(recovered.paymentCollected,false);
await assert.rejects(()=>browser.decide(choice));
assert.equal(calls.filter(c=>c.sql.startsWith('insert into')).length,1);
mode='limited';await assert.rejects(()=>browser.inspect(scope));
mode='normal';const fresh=await browser.inspect(scope);assert.equal(fresh.previousEventId,id(30));assert.notEqual(fresh.evidenceFingerprint,evidence.evidenceFingerprint);
const beforeLogout=connections;browserSession={...browserSession,generation:2,verifiedAdmin:false};await assert.rejects(()=>browser.inspect(scope));assert.equal(connections,beforeLogout);
console.log('PASS composed founder promotion client, router, rate limit, lost response recovery and closed release gates (synthetic database)');

const {createEmployerEntitlementReviewHandler}=await import('../server/proposals/employer-entitlement-review-http.mjs');
const {createEmployerEntitlementHandler}=await import('../server/proposals/employer-entitlement-http.mjs');
const {createEmployerServiceClient}=await import('../client/proposals/employer-service-client.mjs');
assert.equal(createEmployerEntitlementHandler,createEmployerEntitlementReviewHandler);
const employerToken='employer.fixture.token',employerSessionId=id(40);
let employerMode='normal',employerCalls=[],employerConnections=0;
const employerConfig={enabled:true,origin,now,authorizeRequest:async supplied=>{assert.equal(supplied,employerToken);return {actorId:owner,allowed:employerMode!=='limited'};},verifyCredential:async supplied=>{assert.equal(supplied,employerToken);return {sub:owner,session_id:employerSessionId,role:'authenticated',is_anonymous:false,exp:now()/1000+60};},connect:async()=>{employerConnections++;return {query:async(sql,p=[])=>{
 employerCalls.push(sql);
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:owner}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:[{id:employerSessionId}]};
 if(sql.startsWith('select user_id from public.user_roles'))return {rows:[{user_id:owner}]};
 if(sql.startsWith('select id from public.companies'))return {rows:employerMode==='foreignCompany'?[]:[{id:companyId}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor:owner,active:employerMode!=='revoked',employer:true,session:true,company:true}]};
 if(sql.includes('from private.business_service_requests r'))return {rows:[{id:requestId,company_id:companyId,requested_by:owner,plan_id:'featured-weekly',price_revision:'v1',status:employerMode==='cancelled'?'cancelled':'quote_review',amount:'12.50',currency:'USD'}]};
 if(sql.includes('from public.jobs'))return {rows:[{id:targetId,company_id:employerMode==='foreignTarget'?id(99):companyId}]};
 if(sql.includes('from private.business_entitlement_review_events e'))return {rows:auditRow?[auditRow]:[]};
 throw Error('Unexpected employer query');
 },release:async()=>{}};}};
const employerHandler=createEmployerEntitlementReviewHandler(employerConfig);
let employerBrowserSession={owner,generation:1,verifiedEmployer:true,accessToken:employerToken,companies:[{id:companyId,owner_id:owner,verification_status:'verified'}]};
const employerBrowser=createEmployerServiceClient({enabled:true,origin,getSession:()=>employerBrowserSession,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 const headers=new Headers(options.headers);headers.set('origin',origin);return employerHandler(new Request(url,{...options,headers}));
}});
const earlier=await employerBrowser.entitlementReviewStatus(scope);assert.equal(earlier.reviewStatus,'review_deferred');assert.equal(earlier.historicalReviewOnly,true);assert.equal(earlier.currentEligibilityVerified,false);
for(const k of ['reason','eventId','actorId','evidenceFingerprint'])assert.ok(!Object.hasOwn(earlier,k));
assert.ok(!JSON.stringify(earlier).includes('Integrated promotion review'));
const nextEvidence=await store.inspect(token,founder,scope);
const rejected=await store.decide(token,founder,{...scope,eventId:id(31),expectedPreviousEventId:nextEvidence.previousEventId,expectedFingerprint:nextEvidence.evidenceFingerprint,decision:'reject',reason:'Private subsequent founder decision',confirmed:true});
assert.equal(rejected.recorded,true);assert.equal(auditRow.previous_event_id,id(30));
const newer=await employerBrowser.entitlementReviewStatus(scope);assert.equal(newer.reviewStatus,'review_rejected');assert.equal(newer.promotionActivated,false);assert.equal(newer.paymentCollected,false);
assert.ok(!JSON.stringify(newer).includes('Private subsequent founder decision'));
employerMode='cancelled';assert.equal((await employerBrowser.entitlementReviewStatus(scope)).reviewStatus,'quotation_cancelled');
for(const failure of ['foreignCompany','foreignTarget','revoked','limited']){employerMode=failure;await assert.rejects(()=>employerBrowser.entitlementReviewStatus(scope));}
assert.ok(!employerCalls.some(sql=>/^(insert|update|delete) /i.test(sql)));
const beforeEmployerLogout=employerConnections;employerBrowserSession={...employerBrowserSession,generation:2,verifiedEmployer:false};await assert.rejects(()=>employerBrowser.entitlementReviewStatus(scope));assert.equal(employerConnections,beforeEmployerLogout);
console.log('PASS shared founder employer promotion lifecycle: decisions, scoped historical status, privacy, cancellation and no activation (synthetic database)');


// The lifecycle read must assess the current evidence and exact audit head
// inside one transaction, without writing or sending any notifications.
mode='normal';checks=0;calls=[];
const life=await store.lifecycle(token,founder,{...scope,noticeDays:7});
assert.equal(life.targetWindow,'expiring_within_horizon');
assert.equal(life.renewalReview,'historical_review_rejected');
assert.equal(life.latestReviewEventId,id(31));
for(const k of ['servicePeriodVerified','renewalAuthorized','renewalCreated','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled','notificationSent'])assert.equal(life[k],false);
assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
const beforeLife=connections;await assert.rejects(()=>store.lifecycle(token,id(99),{...scope,noticeDays:7}));await assert.rejects(()=>store.lifecycle(token,founder,{...scope,noticeDays:31}));assert.equal(connections,beforeLife);
mode='withdrawn';assert.equal((await store.lifecycle(token,founder,{...scope,noticeDays:7})).renewalReview,'current_review_blocked');
mode='normal';const savedAudit=auditRow;auditRow={...savedAudit,target_id:id(99)};await assert.rejects(()=>store.lifecycle(token,founder,{...scope,noticeDays:7}));auditRow=savedAudit;
mode='revoked';checks=0;await assert.rejects(()=>store.lifecycle(token,founder,{...scope,noticeDays:7}));assert.equal(calls.at(-1).sql,'rollback');
console.log('PASS founder lifecycle locked evidence, exact audit head, authorization and no activation');


// Independently gated lifecycle endpoint: only read-only assessment, never
// activation, payment, renewal or notification delivery.
const lifecyclePath='/business-admin/service-lifecycle-review',lifecycleInput={...scope,noticeDays:7};
const lifecycleHandler=createFounderEntitlementReviewHandler({...httpConfig,enabled:true,allowLifecycle:true});
mode='normal';checks=0;admission={actorId:founder,allowed:true};
const beforeLifecycleHttp=connections;
assert.equal((await createFounderEntitlementReviewHandler(httpConfig)(req(lifecyclePath,lifecycleInput))).status,503);
assert.equal((await readOnly(req(lifecyclePath,lifecycleInput))).status,503);
assert.equal((await lifecycleHandler(req(inspectPath))).status,503);
assert.equal((await lifecycleHandler(req(decisionPath,decision))).status,503);
assert.equal((await lifecycleHandler(req(lifecyclePath,lifecycleInput,{origin:'https://foreign.invalid'}))).status,403);
assert.equal((await lifecycleHandler(req(lifecyclePath,lifecycleInput,{authorization:'invalid'}))).status,401);
assert.equal((await lifecycleHandler(req(lifecyclePath+'?x=1',lifecycleInput))).status,400);
assert.equal((await lifecycleHandler(req(lifecyclePath,{...lifecycleInput,noticeDays:31}))).status,400);
assert.equal((await lifecycleHandler(req(lifecyclePath,{...lifecycleInput,noticeDays:0}))).status,400);
assert.equal((await lifecycleHandler(req(lifecyclePath,{...lifecycleInput,noticeDays:'7'}))).status,400);
assert.equal((await lifecycleHandler(req(lifecyclePath,{...lifecycleInput,renewalAuthorized:true}))).status,400);
assert.equal((await lifecycleHandler(req(lifecyclePath,scope))).status,400);
admission={actorId:id(99),allowed:true};assert.equal((await lifecycleHandler(req(lifecyclePath,lifecycleInput))).status,403);
admission={actorId:founder,allowed:false};assert.equal((await lifecycleHandler(req(lifecyclePath,lifecycleInput))).status,429);
assert.equal(connections,beforeLifecycleHttp);
admission={actorId:founder,allowed:true};calls=[];checks=0;
const lifecycleResponse=await lifecycleHandler(req(lifecyclePath,lifecycleInput));
assert.equal(lifecycleResponse.status,200);assert.equal(lifecycleResponse.headers.get('cache-control'),'no-store');
const lifecycleResult=(await lifecycleResponse.json()).review;
assert.equal(lifecycleResult.targetWindow,'expiring_within_horizon');assert.equal(lifecycleResult.noticeDays,7);
assert.equal(lifecycleResult.latestReviewEventId,auditRow.event_id);assert.equal(lifecycleResult.latestReviewDecision,auditRow.decision);
for(const k of ['servicePeriodVerified','renewalAuthorized','renewalCreated','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled','notificationSent'])assert.equal(lifecycleResult[k],false);
assert.equal(lifecycleResult.startsAt,null);assert.equal(lifecycleResult.expiresAt,null);assert.ok(!Object.hasOwn(lifecycleResult,'reason'));
assert.ok(!calls.some(c=>/^(insert|update|delete) /i.test(c.sql)));
const lifecycleOff=createBusinessAdministrationRouter({...config,origin,features:{serviceLifecycleReview:true}});
assert.equal((await lifecycleOff(req(lifecyclePath,lifecycleInput))).status,503);
const lifecycleRouter=createBusinessAdministrationRouter({...config,origin,enabled:true,features:{serviceLifecycleReview:true}});
assert.equal((await lifecycleRouter(req(inspectPath))).status,503);
assert.equal((await lifecycleRouter(req(lifecyclePath,lifecycleInput))).status,200);
mode='limited';assert.equal((await lifecycleRouter(req(lifecyclePath,lifecycleInput))).status,429);
mode='foreign';assert.equal((await lifecycleHandler(req(lifecyclePath,lifecycleInput))).status,503);
mode='revoked';checks=0;assert.equal((await lifecycleHandler(req(lifecyclePath,lifecycleInput))).status,503);
console.log('PASS founder lifecycle independent HTTP release gate, exact input, rate limit, authorization and nonactivation');


// Persist only offline review candidates. The caller cannot provide a digest,
// recipient, or permission to deliver; records are derived under the locks.
mode='normal';checks=0;calls=[];
const expiryInput={...scope,noticeDays:7,confirmed:true};
const recordStore=createFounderEntitlementReviewStore({...config,enabled:true,allowExpirationRecords:true});
const beforeRecord=connections;
await assert.rejects(()=>store.recordExpirationReviews(token,founder,expiryInput));
await assert.rejects(()=>recordStore.recordExpirationReviews(token,id(99),expiryInput));
await assert.rejects(()=>recordStore.recordExpirationReviews(token,founder,{...expiryInput,confirmed:false}));
await assert.rejects(()=>recordStore.recordExpirationReviews(token,founder,{...expiryInput,notice_key:'a'.repeat(64)}));
assert.equal(connections,beforeRecord);
assert.equal(expirationRecords.size,0);
for(const failure of ['noticeCollision','noticeBadReturn','revoked','foreign']){
 mode=failure;checks=0;calls=[];await assert.rejects(()=>recordStore.recordExpirationReviews(token,founder,expiryInput));
 assert.equal(calls.at(-1).sql,'rollback');assert.equal(expirationRecords.size,0);
}
mode='cancelled';checks=0;assert.equal((await recordStore.recordExpirationReviews(token,founder,expiryInput)).status,'no_notice_required');assert.equal(expirationRecords.size,0);
mode='normal';checks=0;calls=[];
const recordedExpiry=await recordStore.recordExpirationReviews(token,founder,expiryInput);
assert.equal(recordedExpiry.status,'recorded');assert.equal(recordedExpiry.records.length,2);assert.equal(expirationRecords.size,2);
assert.deepEqual(recordedExpiry.records.map(r=>r.audience),['founder','employer']);
for(const record of recordedExpiry.records){
 assert.equal(record.reviewOnly,true);assert.equal(record.recipientVerified,false);assert.equal(record.consentVerified,false);
 assert.ok(!Object.hasOwn(record,'ownerId'));
 const persisted=expirationRecords.get(record.key);assert.equal(persisted.owner_id,record.audience==='founder'?null:owner);
}
for(const k of ['deliveryEnabled','notificationSent','renewalAuthorized','renewalCreated','entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'])assert.equal(recordedExpiry[k],false);
assert.ok(calls.filter(c=>/^(insert|update|delete) /i.test(c.sql)).every(c=>c.sql.startsWith('insert into private.business_expiration_notice_reviews')));
const repeatExpiry=await recordStore.recordExpirationReviews(token,founder,{...expiryInput,noticeDays:14});
assert.equal(repeatExpiry.status,'duplicate_review_suppressed');assert.equal(repeatExpiry.suppressedDuplicates,2);assert.equal(repeatExpiry.records.length,0);assert.equal(expirationRecords.size,2);
console.log('PASS durable founder expiration review exact scope, explicit confirmation, rollback, deduplication and no delivery (synthetic database)');


// Exact stored notice, current owner and uninterrupted consent only.
// No external queue, send permit or recipient identifier is exposed.
const employerKey=recordedExpiry.records.find(r=>r.audience==='employer').key;
const founderKey=recordedExpiry.records.find(r=>r.audience==='founder').key;
const recipientStore=createFounderEntitlementReviewStore({...config,enabled:true,allowRecipientReview:true,founderConfig:{verified:true,userId:founder,chatId:654321,enabled:true,configuredSince:new Date(clock-2000).toISOString(),consentSince:new Date(clock-2000).toISOString()}});
const recipientInput={...scope,noticeKey:employerKey};
const beforeRecipient=connections;
await assert.rejects(()=>recordStore.reviewExpirationRecipient(token,founder,recipientInput));
await assert.rejects(()=>recipientStore.reviewExpirationRecipient(token,id(99),recipientInput));
await assert.rejects(()=>recipientStore.reviewExpirationRecipient(token,founder,{...recipientInput,noticeKey:'bad'}));
await assert.rejects(()=>recipientStore.reviewExpirationRecipient(token,founder,{...recipientInput,chatId:123456}));
assert.equal(connections,beforeRecipient);
for(const key of [employerKey,founderKey]){
 mode='normal';checks=0;calls=[];
 const r=await recipientStore.reviewExpirationRecipient(token,founder,{...scope,noticeKey:key});
 assert.equal(r.status,'recipient_review_passed');assert.equal(r.recipientVerified,true);assert.equal(r.consentVerified,true);
 for(const k of ['deliveryEnabled','deliveryAuthorized','queueCreated','notificationSent','renewalAuthorized','paymentCollected','promotionActivated'])assert.equal(r[k],false);
 for(const k of ['userId','chatId','ownerId','locale','message'])assert.ok(!Object.hasOwn(r,k));
 assert.ok(!calls.some(c=>/^(insert|update|delete) /i.test(c.sql)));
}
for(const [failure,status] of [['recipientBanned','recipient_unconfirmed'],['recipientSuspended','recipient_unconfirmed'],['recipientMultipleRoles','recipient_unconfirmed'],['recipientUnlinked','recipient_unconfirmed'],['recipientOptedOut','consent_unconfirmed'],['recipientReoptedIn','consent_unconfirmed'],['cancelled','notice_unconfirmed']]){
 mode=failure;checks=0;assert.equal((await recipientStore.reviewExpirationRecipient(token,founder,recipientInput)).status,status);
}
mode='normal';checks=0;
assert.equal((await recipientStore.reviewExpirationRecipient(token,founder,{...recipientInput,noticeKey:'0'.repeat(64)})).status,'notice_unconfirmed');
mode='revoked';checks=0;await assert.rejects(()=>recipientStore.reviewExpirationRecipient(token,founder,recipientInput));assert.equal(calls.at(-1).sql,'rollback');
assert.equal(expirationRecords.size,2);
console.log('PASS trusted expiration recipient database review, owner scope, consent continuity and no delivery (synthetic database)');


// Preview preparation repeats locked eligibility/consent checks; it cannot
// turn a prior successful review into permission to queue or send a message.
const previewConfig={verified:true,userId:founder,chatId:654321,enabled:true,configuredSince:new Date(clock-2000).toISOString(),consentSince:new Date(clock-2000).toISOString(),locale:'zh'};
const previewStore=createFounderEntitlementReviewStore({...config,enabled:true,allowRecipientReview:true,allowExpirationPreview:true,founderConfig:previewConfig});
const beforePreview=connections;
await assert.rejects(()=>recipientStore.prepareExpirationPreview(token,founder,recipientInput));
await assert.rejects(()=>previewStore.prepareExpirationPreview(token,id(99),recipientInput));
await assert.rejects(()=>previewStore.prepareExpirationPreview(token,founder,{...recipientInput,text:'Unsafe supplied text'}));
assert.equal(connections,beforePreview);
for(const [key,botRole,locale] of [[employerKey,'user','km'],[founderKey,'founder','zh']]){
 mode='normal';checks=0;calls=[];
 const r=await previewStore.prepareExpirationPreview(token,founder,{...scope,noticeKey:key});
 assert.equal(r.status,'preview_prepared');assert.equal(r.previewOnly,true);assert.equal(r.preview.botRole,botRole);assert.equal(r.preview.locale,locale);
 assert.equal(r.preview.code,'target_expiring');assert.equal(r.preview.targetKind,'job');assert.match(r.preview.text,/PkaaJobs/);
 assert.ok(Object.isFrozen(r.preview));assert.deepEqual(Object.keys(r.preview).sort(),['botRole','code','locale','targetKind','text']);
 for(const k of ['deliveryEnabled','deliveryAuthorized','queueCreated','notificationSent','renewalAuthorized','paymentCollected','promotionActivated'])assert.equal(r[k],false);
 assert.ok(!calls.some(c=>/^(insert|update|delete) /i.test(c.sql)));
 assert.ok(!JSON.stringify(r).includes('123456')&&!JSON.stringify(r).includes('654321'));
}
for(const failure of ['recipientBanned','recipientUnlinked','recipientOptedOut','recipientReoptedIn','cancelled']){
 mode=failure;checks=0;const r=await previewStore.prepareExpirationPreview(token,founder,recipientInput);
 assert.notEqual(r.status,'preview_prepared');assert.equal(r.preview,null);
}
mode='revoked';checks=0;await assert.rejects(()=>previewStore.prepareExpirationPreview(token,founder,recipientInput));assert.equal(calls.at(-1).sql,'rollback');
console.log('PASS locked dual-bot preview: role separation, locale, consent recheck, privacy and no queue or send');


// Stage a current review only, never create a transport queue entry.
const stagingStore=createFounderEntitlementReviewStore({...config,enabled:true,allowRecipientReview:true,allowExpirationPreview:true,allowExpirationStaging:true,founderConfig:previewConfig});
const stageInput={...recipientInput,confirmed:true},beforeStaging=connections;
await assert.rejects(()=>previewStore.stageExpirationNotice(token,founder,stageInput));
await assert.rejects(()=>stagingStore.stageExpirationNotice(token,id(99),stageInput));
await assert.rejects(()=>stagingStore.stageExpirationNotice(token,founder,{...stageInput,confirmed:false}));
await assert.rejects(()=>stagingStore.stageExpirationNotice(token,founder,{...stageInput,chatId:123456}));
assert.equal(connections,beforeStaging);
for(const failure of ['stagingCollision','stagingBadReturn','revoked']){
 mode=failure;checks=0;await assert.rejects(()=>stagingStore.stageExpirationNotice(token,founder,stageInput));assert.equal(calls.at(-1).sql,'rollback');assert.equal(stagingRecords.size,0);
}
for(const failure of ['recipientOptedOut','recipientReoptedIn','recipientUnlinked','cancelled']){
 mode=failure;checks=0;const result=await stagingStore.stageExpirationNotice(token,founder,stageInput);assert.equal(result.staged,false);assert.equal(stagingRecords.size,0);
}
for(const [key,botRole] of [[employerKey,'user'],[founderKey,'founder']]){
 mode='normal';checks=0;calls=[];
 const result=await stagingStore.stageExpirationNotice(token,founder,{...scope,noticeKey:key,confirmed:true});
 assert.equal(result.status,'staged_for_review');assert.equal(result.staged,true);assert.equal(result.botRole,botRole);
 for(const k of ['deliveryEnabled','deliveryAuthorized','queueCreated','notificationSent','renewalAuthorized','paymentCollected','promotionActivated'])assert.equal(result[k],false);
 assert.ok(!Object.hasOwn(result,'text')&&!Object.hasOwn(result,'chatId'));
 assert.ok(calls.filter(c=>/^(insert|update|delete) /i.test(c.sql)).every(c=>c.sql.startsWith('insert into private.business_expiration_notice_staging')));
 const repeat=await stagingStore.stageExpirationNotice(token,founder,{...scope,noticeKey:key,confirmed:true});assert.equal(repeat.status,'duplicate_staging_suppressed');
}
assert.equal(stagingRecords.size,2);
mode='recipientOptedOut';checks=0;assert.equal((await stagingStore.stageExpirationNotice(token,founder,stageInput)).status,'consent_unconfirmed');
console.log('PASS isolated expiration staging role separation, duplicate suppression, revocation and rollback');
