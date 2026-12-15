import assert from 'node:assert/strict';
import {createFounderPublicationStore} from '../server/proposals/founder-publication-store.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),session=id(2),event=id(3),token='synthetic.fixture.token',now=()=>Date.parse('2026-12-03T12:00:00Z');
const input={planId:'featured-weekly',revision:'v1',expectedAmount:'12.50',expectedCurrency:'USD',eventId:event,expectedPreviousEventId:null,decision:'publish',confirmed:true};
let mode='normal',head=null,calls=[],connections=0,checks=0,releases=[];
const config={founderId:founder,now,verifyCredential:async()=>({sub:founder,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push({sql,p});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config')||sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founder,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select plan_id,revision'))return {rows:[{plan_id:p[0],revision:p[1],amount:mode==='changed'?'13.50':'12.50',currency:'USD'}]};
 if(sql.startsWith('select h.event_id'))return {rows:head?[head]:[]};
 if(sql.startsWith('insert into private.business_price_publication_events')){if(mode==='duplicate')throw Error('Conflict');return {rows:[{event_id:p[0],plan_id:p[1],revision:p[2],previous_event_id:p[3],actor_id:p[4],decision:p[5]}]};}
 if(sql.startsWith('insert into private.business_price_publication_heads')||sql.startsWith('update private.business_price_publication_heads'))return {rows:mode==='pointerFailure'?[]:[{plan_id:p[0],event_id:p[1]}]};
 throw Error('Unexpected SQL');
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createFounderPublicationStore(config)(token,founder,input));assert.equal(connections,0);
const decide=createFounderPublicationStore({...config,enabled:true});
await assert.rejects(()=>decide(token,id(9),input));await assert.rejects(()=>decide(token,founder,{...input,confirmed:false}));assert.equal(connections,0);
let result=await decide(token,founder,input);assert.equal(result.selectedForQuotation,true);assert.equal(result.publicLaunchEnabled,false);assert.equal(result.paymentActionsEnabled,false);assert.equal(result.entitlementGranted,false);assert.equal(calls.at(-1).sql,'commit');assert.equal(releases.at(-1),false);
head={event_id:event,revision:'v1',decision:'publish'};
await assert.rejects(()=>decide(token,founder,{...input,eventId:id(4)}));
await assert.rejects(()=>decide(token,founder,{...input,eventId:id(4),expectedPreviousEventId:event}));
result=await decide(token,founder,{...input,eventId:id(4),expectedPreviousEventId:event,decision:'withdraw'});assert.equal(result.selectedForQuotation,false);
for(const failure of ['changed','duplicate','pointerFailure','denied','revoked']){head=null;mode=failure;calls=[];checks=0;await assert.rejects(()=>decide(token,founder,input));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);}
console.log('PASS founder publication consent, exact price and predecessor checks, audit and pointer atomicity, withdrawal, role protection and payment isolation');
