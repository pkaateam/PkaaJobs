import assert from 'node:assert/strict';
import {createFounderPublicationDirectory} from '../server/proposals/founder-publication-directory.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),session=id(2),token='synthetic.fixture.token',now=()=>Date.parse('2026-12-03T12:00:00Z'),planId='featured-weekly',ts='2026-12-03T11:00:00.000001Z';
const row=(n,previous,decision='publish',extra={})=>({event_id:id(n),plan_id:planId,revision:'v1',previous_event_id:previous===null?null:id(previous),decision,created_at:ts,amount:'12.50',currency:'USD',actor_id:id(99),...extra});
let current=row(6,5,'withdraw'),rows=[current,row(5,4),row(4,null)],mode='normal',calls=[],connections=0,checks=0,releases=[];
const config={founderId:founder,now,verifyCredential:async()=>({sub:founder,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push({sql,p});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config')||sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founder,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.includes('from private.business_price_publication_heads h'))return {rows:current?[current]:[]};
 if(sql.includes('from private.business_price_publication_events e'))return {rows};
 throw Error('Unexpected SQL');
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createFounderPublicationDirectory(config)(token,founder,{planId}));assert.equal(connections,0);
const list=createFounderPublicationDirectory({...config,enabled:true});
await assert.rejects(()=>list(token,id(9),{planId}));assert.equal(connections,0);
let result=await list(token,founder,{planId,limit:2});
assert.equal(result.current.selectedForQuotation,false);assert.deepEqual(result.records.map(r=>r.eventId),[id(6),id(5)]);assert.deepEqual(result.nextCursor,{event_id:id(5),created_at:ts});assert.equal(result.publicLaunchEnabled,false);assert.equal(result.paymentActionsEnabled,false);assert.ok(!JSON.stringify(result).includes(id(99)));assert.equal(releases.at(-1),false);
rows=[row(4,null)];result=await list(token,founder,{planId,cursor:{event_id:id(5),created_at:ts},limit:2});assert.equal(result.records[0].eventId,id(4));assert.equal(result.nextCursor,null);
result=await list(token,founder,{planId,eventId:id(4)});assert.equal(result.current.eventId,id(6));assert.equal(result.records[0].eventId,id(4));
current=null;rows=[];assert.deepEqual((await list(token,founder,{planId})).current,null);
for(const filter of [{planId:'free-employer'},{planId,limit:51},{planId,eventId:'invalid'},{planId,eventId:id(4),cursor:{event_id:id(5),created_at:ts}}]){const before=connections;await assert.rejects(()=>list(token,founder,filter));assert.equal(connections,before);}
rows=[row(4,null)];await assert.rejects(()=>list(token,founder,{planId}));
current=row(6,5,'withdraw');
for(const invalid of [[row(4,null),row(4,null)],[row(4,null),row(5,4)],[row(4,null,'withdraw')],[row(4,null,'publish',{currency:'EUR'})]]){rows=invalid;await assert.rejects(()=>list(token,founder,{planId}));assert.equal(calls.at(-1).sql,'rollback');}
rows=[row(4,null)];for(const failure of ['denied','revoked']){mode=failure;checks=0;calls=[];await assert.rejects(()=>list(token,founder,{planId}));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);}
console.log('PASS founder publication history, current decision, exact event lookup, paging, privacy and role checks');
