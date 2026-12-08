import assert from 'node:assert/strict';
import {createFounderPricingHandler} from '../server/proposals/founder-pricing-http.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),other=id(2),session=id(3),origin='https://fixture.example.invalid',token='synthetic.fixture.token',now=()=>Date.parse('2026-12-03T12:00:00Z');
const price={planId:'featured-weekly',revision:'fixture-v1',amount:'12.50',currency:'USD'},ts='2026-12-03T11:00:00.000001Z';
const history='/business-admin/price-revisions',record='/business-admin/price-record';
let actor=founder,mode='normal',calls=[],connections=0,admissions=0;
const config={origin,founderId:founder,now,authorizeRequest:async()=>{admissions++;return {actorId:actor,allowed:mode!=='limited'};},verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,params=[])=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:mode!=='notAdmin'}]};
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[actor]);return {rows:[{id:actor}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[session,actor]);return {rows:[{id:session}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:mode!=='limited'}]};
 if(sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select plan_id,revision'))return {rows:[{plan_id:price.planId,revision:price.revision,amount:price.amount,currency:price.currency,approved_at:ts,approved_by:other}]};
 if(sql.startsWith('insert into private.business_service_prices')){if(mode==='duplicate')throw Error('Private conflict');return {rows:[{plan_id:price.planId,revision:price.revision,amount:price.amount,currency:price.currency,approved_by:actor}]};}
 throw Error('Unexpected query');
 },release:async()=>{}};}};
const req=(path,body,headers={},method='POST')=>new Request(origin+path,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},body:method==='POST'?JSON.stringify(body):undefined});
assert.throws(()=>createFounderPricingHandler({...config,founderId:undefined}));
const disabled=createFounderPricingHandler(config);assert.equal((await disabled(req(history,{planId:price.planId}))).status,503);assert.equal(admissions,0);
const handler=createFounderPricingHandler({...config,enabled:true,allowRead:true,allowRecord:true});
assert.equal((await handler(req(history,{planId:price.planId},{origin:'https://foreign.invalid'}))).status,403);
const admissionsBeforeForeignURL=admissions;
assert.equal((await handler(new Request('https://foreign.invalid'+history,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({planId:price.planId})}))).status,403);
assert.equal(admissions,admissionsBeforeForeignURL);
assert.equal((await handler(req(record+'?publish=true',{...price,confirmed:true}))).status,400);
actor=other;assert.equal((await handler(req(record,{...price,confirmed:true}))).status,403);assert.equal(connections,0);actor=founder;
mode='limited';assert.equal((await handler(req(record,{...price,confirmed:true}))).status,429);mode='normal';
for(const data of [{...price,confirmed:false},{...price,confirmed:true,publish:true},{...price,confirmed:true,amount:'0'},{...price,confirmed:true,currency:'EUR'}])assert.equal((await handler(req(record,data))).status,400);
assert.equal(connections,0);
let response=await handler(req(history,{planId:price.planId,revision:price.revision}));assert.equal(response.status,200);let body=await response.json();assert.equal(body.page.records[0].amount,price.amount);assert.equal(body.page.publicationActionsEnabled,false);assert.ok(!JSON.stringify(body).includes(other));
response=await handler(req(record,{...price,confirmed:true}));assert.equal(response.status,201);body=await response.json();assert.equal(body.price.published,false);assert.equal(body.price.checkoutEnabled,false);assert.equal(body.price.entitlementGranted,false);assert.equal(calls.at(-1).sql,'commit');
mode='duplicate';response=await handler(req(record,{...price,confirmed:true}));assert.equal(response.status,503);assert.equal(calls.at(-1).sql,'rollback');mode='normal';
const router=createBusinessAdministrationRouter({...config,enabled:true,features:{priceHistory:true}});
assert.equal((await router(req(record,{...price,confirmed:true}))).status,503);assert.equal((await router(req(history,{planId:price.planId}))).status,200);
assert.equal((await router(req('/business-admin/price-publish',price))).status,404);
console.log('PASS founder-bound pricing API, explicit consent, immutable record, private history, separate release gates and no publication');
