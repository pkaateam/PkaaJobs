import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fingerprintServiceEntitlement} from '../server/proposals/service-entitlement-review.mjs';
import {createFounderEntitlementReviewStore} from '../server/proposals/founder-entitlement-review-store.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const founder=id(1),owner=id(2),companyId=id(3),requestId=id(4),targetId=id(5),session=id(6),publicationId=id(7),subscriptionId=id(8),eventId=id(9),token='synthetic.fixture.token';
let clock=Date.parse('2026-12-03T12:00:00Z'),mode='normal',head=null,checks=0,connections=0,calls=[],releases=[];
const now=()=>clock,scope={companyId,requestId,targetId,targetKind:'job'};
const fields=['event_id','request_id','company_id','plan_id','price_revision','target_kind','target_id','publication_event_id','subscription_review_event_id','previous_event_id','actor_id','decision','reason','evidence_fingerprint'];
const config={founderId:founder,now,verifyCredential:async()=>({sub:founder,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push({sql,p});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config')||sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founder,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select id,owner_id'))return {rows:[{id:companyId,owner_id:owner,verification_status:'verified'}]};
 if(sql.startsWith('select id,company_id,requested_by'))return {rows:[{id:requestId,company_id:companyId,requested_by:owner,plan_id:'featured-weekly',price_revision:'v1',status:mode==='cancelled'?'cancelled':'quote_review'}]};
 if(sql.startsWith('select plan_id,revision'))return {rows:[{plan_id:'featured-weekly',revision:'v1',amount:'12.50',currency:'USD'}]};
 if(sql.startsWith('select user_id'))return {rows:mode==='roleMissing'?[]:[{user_id:owner}]};
 if(sql.includes('from public.jobs'))return {rows:[{id:targetId,company_id:mode==='foreign'?id(90):companyId,status:'approved',is_sponsored:mode==='sponsored',expires_at:'2026-12-10T12:00:00.000Z'}]};
 if(sql.includes('from private.business_price_publication_heads'))return {rows:[{event_id:publicationId,plan_id:'featured-weekly',revision:mode==='newPrice'?'v2':'v1',decision:mode==='withdrawn'?'withdraw':'publish',amount:'12.50',currency:'USD'}]};
 if(sql.includes('from private.business_subscription_review_events e'))return {rows:[{event_id:subscriptionId,request_id:requestId,company_id:companyId,plan_id:'featured-weekly',price_revision:'v1',decision:mode==='rejected'?'reject':'eligible_for_review'}]};
 if(sql.includes('from private.business_entitlement_review_events e'))return {rows:head?[head]:[]};
 if(sql.startsWith('insert into private.business_entitlement_review_events'))return {rows:mode==='writeFailed'?[]:[Object.fromEntries(fields.map((k,i)=>[k,p[i]]))]};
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
