import assert from 'node:assert/strict';
import {createFounderSubscriptionReviewStore} from '../server/proposals/founder-subscription-review-store.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),session=id(2),owner=id(3),company=id(4),request=id(5),event=id(6),token='synthetic.fixture.token',now=()=>Date.parse('2026-12-03T12:00:00Z');
const input={eventId:event,requestId:request,companyId:company,planId:'featured-weekly',priceRevision:'v1',expectedAmount:'12.50',expectedCurrency:'USD',expectedStatus:'quote_review',expectedPreviousEventId:null,decision:'eligible_for_review',reason:'Synthetic review decision',confirmed:true};
let mode='normal',head=null,calls=[],checks=0,connections=0,releases=[];
const config={founderId:founder,now,verifyCredential:async()=>({sub:founder,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push({sql,p});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config')||sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founder,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select id,owner_id'))return {rows:[{id:company,owner_id:owner,verification_status:mode==='unverified'?'pending':'verified'}]};
 if(sql.startsWith('select id,company_id'))return {rows:[{id:request,company_id:mode==='foreign'?id(99):company,requested_by:owner,plan_id:input.planId,price_revision:'v1',status:mode==='cancelled'?'cancelled':'quote_review'}]};
 if(sql.startsWith('select plan_id,revision'))return {rows:[{plan_id:input.planId,revision:'v1',amount:mode==='priceChanged'?'13.50':'12.50',currency:'USD'}]};
 if(sql.startsWith('select user_id'))return {rows:mode==='roleMissing'?[]:[{user_id:owner}]};
 if(sql.startsWith('select e.revision'))return {rows:[{revision:'v1',decision:mode==='withdrawn'?'withdraw':'publish'}]};
 if(sql.startsWith('select e.event_id'))return {rows:head?[head]:[]};
 if(sql.startsWith('insert into private.business_subscription_review_events'))return {rows:mode==='writeFailed'?[]:[{event_id:p[0],request_id:p[1],company_id:p[2],plan_id:p[3],price_revision:p[4],actor_id:p[5],previous_event_id:p[6],decision:p[7],reason:p[8]}]};
 throw Error('Unexpected query');
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createFounderSubscriptionReviewStore(config)(token,founder,input));
const decide=createFounderSubscriptionReviewStore({...config,enabled:true});
await assert.rejects(()=>decide(token,id(99),input));await assert.rejects(()=>decide(token,founder,{...input,confirmed:false}));assert.equal(connections,0);
let result=await decide(token,founder,input);assert.equal(result.recorded,true);for(const key of ['subscriptionCreated','paymentCollected','entitlementGranted','autoRenewalEnabled','activationEnabled'])assert.equal(result[key],false);assert.equal(calls.at(-1).sql,'commit');
for(const failure of ['foreign','unverified','roleMissing','cancelled','priceChanged','withdrawn','denied','revoked','writeFailed']){
 mode=failure;calls=[];checks=0;await assert.rejects(()=>decide(token,founder,input));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);
 if(!['revoked','writeFailed'].includes(failure))assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
}
mode='normal';head={event_id:event,decision:'eligible_for_review'};checks=0;
await assert.rejects(()=>decide(token,founder,{...input,eventId:id(7)}));
result=await decide(token,founder,{...input,eventId:id(7),expectedPreviousEventId:event,decision:'defer'});
assert.equal(result.previousEventId,event);assert.equal(result.decision,'defer');assert.equal(result.activationEnabled,false);
console.log('PASS founder subscription review exact quote, decision history, authorization and no activation');
