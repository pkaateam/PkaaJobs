import assert from 'node:assert/strict';
import {createIntegratedEmployerService,createIntegratedEmployerCatalog,createIntegratedEmployerSubscriptionReview} from '../server/proposals/integrated-employer-service.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),session=id(2),company=id(3),requestId=id(4),token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z');
let mode='normal',connections=0,calls=[],releases=[],checks=0,publication=null;
const config={now:()=>clock,verifyCredential:async supplied=>{assert.equal(supplied,token);return {sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params)=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:actor}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='revoked'?[]:[{id:session}]};
 if(sql.startsWith('select user_id'))return {rows:[{user_id:actor}]};
 if(sql.startsWith('select id from public.companies'))return {rows:mode==='foreign'?[]:[{id:company}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,employer:true,session:true,company:!(mode==='lateRevocation'&&checks===2)}]};}
 if(sql.startsWith('select c.id'))return {rows:[{id:company,owner_id:actor,verification_status:'verified'}]};
 if(sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select r.id,r.company_id,r.requested_by'))return {rows:mode==='missingQuote'?[]:[{id:mode==='wrongRequest'?id(98):requestId,company_id:mode==='wrongCompany'?id(97):company,requested_by:mode==='foreignQuote'?id(99):actor,plan_id:'featured-weekly',price_revision:'approved-v1',status:mode==='cancelledQuote'?'cancelled':'quote_review',amount:'12.50',currency:'USD'}]};
 if(sql.startsWith('select h.plan_id'))return {rows:publication&&params[0]==='featured-weekly'?[publication]:[]};
 if(sql.startsWith('select plan_id,revision'))return {rows:mode==='missingPrice'?[]:[{plan_id:params[0],revision:params[1],amount:'12.50',currency:'USD'}]};
 if(sql.startsWith('select amount::text'))return {rows:[{amount:mode==='changedPrice'?'13.50':'12.50',currency:'USD'}]};
 if(sql.startsWith('insert into private.business_service_requests')){if(mode==='duplicate')throw Error('duplicate');return {rows:[{id:params[0],company_id:params[1],requested_by:params[2],plan_id:params[3],price_revision:params[4],status:'quote_review'}]};}
 throw Error('Unexpected query');
 },release:async destroy=>releases.push(destroy)};}};
const paid={companyId:company,requestId,planId:'featured-weekly',expectedRevision:'approved-v1'};
const free={...paid,planId:'free-employer',expectedRevision:null};
const selection=[{planId:'featured-weekly',revision:'approved-v1'}];
const reset=()=>{calls=[];releases=[];checks=0;};
await assert.rejects(()=>createIntegratedEmployerService(config)(token,actor,free));assert.equal(connections,0);
const baseline=createIntegratedEmployerService({...config,enabled:true});
let result=await baseline(token,actor,free);assert.equal(result.price.amount,'0.00');assert.equal(result.status,'quote_review');assert.equal(result.paymentCollected,false);assert.ok(!calls.some(c=>c.sql.startsWith('select plan_id,revision')));
await assert.rejects(()=>baseline(token,actor,paid));
const store=createIntegratedEmployerService({...config,enabled:true,commercialEnabled:true,approvedRevisions:selection});
selection[0].revision='untrusted-change';
reset();result=await store(token,actor,paid);assert.deepEqual(result.price,{amount:'12.50',currency:'USD',revision:'approved-v1'});assert.equal(result.entitlementGranted,false);assert.equal(calls.at(-1).sql,'commit');assert.deepEqual(releases,[false]);
assert.deepEqual(calls.find(c=>c.sql.startsWith('select plan_id,revision')).params,['featured-weekly','approved-v1']);
for(const scenario of ['revoked','foreign','missingPrice','changedPrice','duplicate','lateRevocation']){
 mode=scenario;reset();await assert.rejects(()=>store(token,actor,paid));assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(releases,[true]);
 if(!['duplicate','lateRevocation'].includes(scenario))assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
}
mode='normal';reset();await assert.rejects(()=>store(token,actor,{...paid,expectedRevision:'unselected'}));assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
assert.throws(()=>createIntegratedEmployerService({...config,approvedRevisions:[{planId:'free-employer',revision:'x'}]}));
assert.throws(()=>createIntegratedEmployerService({...config,approvedRevisions:[selection[0],selection[0]]}));
console.log('PASS integrated employer quote storage, explicit price selection, stale quote rejection and transaction security (synthetic database)');


// Catalog reads are gated and use the same immutable selected price configuration.
const before=connections;
await assert.rejects(()=>createIntegratedEmployerCatalog(config)(token,actor,company));
assert.equal(connections,before);
reset();
const baselineCatalog=await createIntegratedEmployerCatalog({...config,enabled:true})(token,actor,company);
assert.equal(baselineCatalog.companyId,company);
assert.equal(baselineCatalog.paymentActionsEnabled,false);
assert.equal(baselineCatalog.plans.length,4);
assert.deepEqual(baselineCatalog.plans[0].price,{amount:'0.00',currency:'USD',revision:null});
assert.ok(baselineCatalog.plans.slice(1).every(p=>p.status==='unavailable'&&p.price===null));
assert.ok(!calls.some(c=>c.sql.startsWith('select plan_id,revision')||c.sql.startsWith('insert into')));
const selected=[{planId:'featured-weekly',revision:'approved-v1'}];
const readCatalog=createIntegratedEmployerCatalog({...config,enabled:true,commercialEnabled:true,approvedRevisions:selected});
selected[0].revision='tampered';
reset();
const currentCatalog=await readCatalog(token,actor,company);
assert.deepEqual(currentCatalog.plans[2].price,{amount:'12.50',currency:'USD',revision:'approved-v1'});
assert.ok(currentCatalog.plans.every(p=>p.checkoutEnabled===false&&p.automaticActivation===false));
assert.deepEqual(calls.find(c=>c.sql.startsWith('select plan_id,revision')).params,['featured-weekly','approved-v1']);
assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
assert.equal(calls.at(-1).sql,'commit');
for(const scenario of ['revoked','foreign','missingPrice','lateRevocation']){
 mode=scenario;reset();await assert.rejects(()=>readCatalog(token,actor,company));assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(releases,[true]);assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
}
mode='normal';
console.log('PASS integrated read-only employer catalog, approved revision selection, no unpublished pricing, ownership and revocation checks');


// Publication-backed catalogs and writes use the same current decision under
// the same plan locks; withdrawn and unselected revisions are unavailable.
const publicationOptions={...config,enabled:true,commercialEnabled:true,usePublicationDecisions:true};
const publishedCatalog=createIntegratedEmployerCatalog(publicationOptions);
const publishedStore=createIntegratedEmployerService(publicationOptions);
assert.throws(()=>createIntegratedEmployerCatalog({...publicationOptions,approvedRevisions:[{planId:'featured-weekly',revision:'approved-v1'}]}));
publication={plan_id:'featured-weekly',revision:'approved-v1',decision:'publish',amount:'12.50',currency:'USD'};
reset();let page=await publishedCatalog(token,actor,company);
assert.equal(page.plans[2].status,'quote_review');assert.equal(page.plans[2].price.revision,'approved-v1');
assert.deepEqual(calls.filter(c=>c.sql.startsWith('select pg_advisory_xact_lock')).map(c=>c.params[0]),['pkaajobs:business-price:featured-single','pkaajobs:business-price:featured-weekly','pkaajobs:business-price:sponsorship-monthly']);
reset();result=await publishedStore(token,actor,paid);assert.equal(result.price.revision,'approved-v1');assert.equal(result.paymentCollected,false);
for(const decision of ['withdraw','invalid']){
 publication={...publication,decision};reset();
 if(decision==='withdraw'){page=await publishedCatalog(token,actor,company);assert.equal(page.plans[2].status,'unavailable');assert.equal(page.plans[2].price,null);}
 else await assert.rejects(()=>publishedCatalog(token,actor,company));
 reset();await assert.rejects(()=>publishedStore(token,actor,paid));assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
}
publication=null;reset();page=await publishedCatalog(token,actor,company);assert.equal(page.plans[2].price,null);
publication={plan_id:'featured-weekly',revision:'approved-v2',decision:'publish',amount:'12.50',currency:'USD'};
reset();await assert.rejects(()=>publishedStore(token,actor,paid));assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
reset();page=await createIntegratedEmployerCatalog({...publicationOptions,commercialEnabled:false})(token,actor,company);assert.equal(page.plans[2].price,null);assert.ok(!calls.some(c=>c.sql.startsWith('select h.plan_id')));
console.log('PASS publication-backed employer catalog and quotes, withdrawal, stale revision rejection and disabled commercial gate');

const subscriptionReview=createIntegratedEmployerSubscriptionReview(publicationOptions);
const reviewInput={companyId:company,requestId};
publication={plan_id:'featured-weekly',revision:'approved-v1',decision:'publish',amount:'12.50',currency:'USD'};
reset();let readiness=await subscriptionReview(token,actor,reviewInput);
assert.equal(readiness.readiness,'manual_review_required');assert.equal(readiness.subscriptionCreated,false);assert.equal(readiness.paymentCollected,false);assert.equal(readiness.autoRenewalEnabled,false);assert.equal(calls.at(-1).sql,'commit');assert.ok(!calls.some(c=>/^(insert|update|delete) /i.test(c.sql)));
mode='cancelledQuote';reset();assert.equal((await subscriptionReview(token,actor,reviewInput)).readiness,'cancelled');mode='normal';
publication={...publication,revision:'approved-v2'};reset();assert.equal((await subscriptionReview(token,actor,reviewInput)).readiness,'price_changed');
publication={...publication,revision:'approved-v1',amount:'13.50'};reset();assert.equal((await subscriptionReview(token,actor,reviewInput)).readiness,'price_changed');
publication={...publication,amount:'12.50',currency:'KHR'};reset();assert.equal((await subscriptionReview(token,actor,reviewInput)).readiness,'price_changed');
publication={...publication,currency:'USD',decision:'withdraw'};reset();assert.equal((await subscriptionReview(token,actor,reviewInput)).readiness,'service_unavailable');
for(const scenario of ['missingQuote','foreignQuote','wrongRequest','wrongCompany','revoked','foreign','lateRevocation']){
 mode=scenario;reset();await assert.rejects(()=>subscriptionReview(token,actor,reviewInput));assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(releases,[true]);
}
mode='normal';const previousConnections=connections;await assert.rejects(()=>subscriptionReview(token,actor,{...reviewInput,amount:'0.01'}));assert.equal(connections,previousConnections);
console.log('PASS integrated subscription readiness, owner-scoped quote, trusted current price, cancellation and no activation');
