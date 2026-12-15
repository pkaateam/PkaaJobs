import assert from 'node:assert/strict';
import {createFounderSubscriptionReviewDirectory} from '../server/proposals/founder-subscription-review-directory.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),session=id(2),company=id(3),request=id(4),token='synthetic.fixture.token',now=()=>Date.parse('2026-12-03T12:00:00Z'),ts='2026-12-03T11:00:00.000001Z',planId='featured-weekly';
const row=(n,previous,extra={})=>({event_id:id(n),request_id:request,company_id:company,plan_id:planId,price_revision:'v1',previous_event_id:previous===null?null:id(previous),decision:'defer',reason:'Synthetic review decision',created_at:ts,actor_id:founder,...extra});
let current=row(7,6),rows=[current,row(6,5),row(5,null)],mode='normal',checks=0,calls=[],connections=0,releases=[];
const config={founderId:founder,now,verifyCredential:async()=>({sub:founder,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push({sql,p});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founder,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select id,verification_status'))return {rows:[{id:company,verification_status:'verified'}]};
 if(sql.startsWith('select id,company_id'))return {rows:[{id:request,company_id:mode==='foreign'?id(99):company,plan_id:planId,price_revision:'v1',status:'quote_review'}]};
 if(sql.startsWith('select plan_id,revision'))return {rows:[{plan_id:planId,revision:'v1',amount:'12.50',currency:'USD'}]};
 if(sql.includes('not exists(select 1'))return {rows:current?[current]:[]};
 if(sql.includes('from private.business_subscription_review_events e'))return {rows};
 throw Error('Unexpected query');
 },release:async destroy=>releases.push(destroy)};}};
const filter={requestId:request,companyId:company};
await assert.rejects(()=>createFounderSubscriptionReviewDirectory(config)(token,founder,filter));
const list=createFounderSubscriptionReviewDirectory({...config,enabled:true});
await assert.rejects(()=>list(token,id(99),filter));assert.equal(connections,0);
let page=await list(token,founder,{...filter,limit:2});assert.equal(page.current.eventId,id(7));assert.equal(page.quote.amount,'12.50');assert.deepEqual(page.records.map(r=>r.eventId),[id(7),id(6)]);assert.deepEqual(page.nextCursor,{event_id:id(6),created_at:ts});assert.ok(!Object.hasOwn(page.current,'actor_id'));
for(const key of ['subscriptionCreated','paymentCollected','entitlementGranted','autoRenewalEnabled','activationEnabled'])assert.equal(page[key],false);
rows=[row(5,null)];page=await list(token,founder,{...filter,cursor:{event_id:id(6),created_at:ts},limit:2});assert.equal(page.records[0].eventId,id(5));
page=await list(token,founder,{...filter,eventId:id(5),limit:1});assert.equal(page.current.eventId,id(7));assert.equal(page.records[0].eventId,id(5));
rows=[];page=await list(token,founder,{...filter,eventId:id(9),limit:1});assert.equal(page.records.length,0);
for(const bad of [[row(7,6,{reason:'Different review reason'})],[]]){rows=bad;await assert.rejects(()=>list(token,founder,{...filter,eventId:id(7)}));}
rows=[current];for(const failure of ['foreign','denied','revoked']){mode=failure;checks=0;calls=[];await assert.rejects(()=>list(token,founder,filter));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);}
console.log('PASS subscription review directory exact quote, event lookup, pagination, privacy and role isolation');
