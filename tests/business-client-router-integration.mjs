import assert from 'node:assert/strict';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
import {createBusinessAdminClient} from '../client/proposals/business-admin-client.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),company=id(2),payment=id(3),origin='https://fixture.example.invalid',token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z');
const timestamp='2026-12-03T11:00:00.000001Z';
const service={id:id(4),company_id:company,plan_id:'featured-weekly',price_revision:'fixture',status:'quote_review',created_at:timestamp,amount:'12.50',currency:'USD'};
const audit={request_id:id(5),payment_id:payment,decision:'acknowledged',disposition:'recorded_paid_match',created_at:timestamp};
const records=[{id:payment,provider:'fixture',reference:'PRIVATE-REF',currency:'USD',amount:'12.50',status:'paid'}],statements=[{provider:'fixture',reference:'PRIVATE-REF',currency:'USD',amount:'12.50',status:'settled'}];
let mode='normal',connections=0,reads=0,session={owner:actor,generation:1,verifiedAdmin:true,accessToken:token};
const config={origin,now:()=>clock,features:{services:true,history:true,overview:true},verifyCredential:async supplied=>{assert.equal(supplied,token);return {sub:actor,session_id:id(9),role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params=[])=>{
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:mode!=='denied'}]};
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[actor]);return {rows:[{id:actor}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[id(9),actor]);return {rows:[{id:id(9)}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:mode!=='limited'}]};
 if(sql.startsWith('select r.id')){reads++;assert.equal(params[1],company);return {rows:[service]};}
 if(sql.startsWith('select request_id')){reads++;assert.equal(params[0],payment);return {rows:[audit]};}
 throw Error('Unexpected query');
 },release:async()=>{}};},loadReviewScope:async()=>({complete:mode!=='incomplete',records,statements})};
let router=createBusinessAdministrationRouter(config);
const client=createBusinessAdminClient({enabled:true,origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{const headers=new Headers(options.headers);headers.set('origin',origin);return router(new Request(url,{...options,headers}));}});
await assert.rejects(()=>client('overview'));assert.equal(connections,0);
router=createBusinessAdministrationRouter({...config,enabled:true});
const services=await client('services',{companyId:company,status:'quote_review'});assert.equal(services.records[0].requestId,service.id);assert.equal(services.records[0].amount,'12.50');
const history=await client('audit',{paymentId:payment,decision:'acknowledged'});assert.equal(history.records[0].requestId,audit.request_id);assert.equal(reads,2);
const overview=await client('overview');assert.equal(overview.financial.recordCount,1);assert.equal(overview.reviewWorkload.matchedRecords,1);assert.equal(overview.paymentActionsEnabled,false);
const report=await client('export');assert.equal(report.filename,'pkaajobs-business-review.csv');assert.ok(report.content.includes('recorded_payment_status,USD,paid,1,12.50'));assert.ok(!report.content.includes('PRIVATE-REF'));
for(const failure of ['denied','limited','incomplete']){mode=failure;await assert.rejects(()=>client('overview'));}mode='normal';
const before=connections;session={...session,verifiedAdmin:false};await assert.rejects(()=>client('audit'));assert.equal(connections,before);
console.log('PASS integrated browser API client to protected business router: service directory, financial history, overview, CSV and authorization failures (synthetic database)');
