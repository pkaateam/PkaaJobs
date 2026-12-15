import assert from 'node:assert/strict';
import {createEmployerServiceCancellation} from '../server/proposals/employer-service-cancellation.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),actor=id(1),company=id(2),session=id(3),requestId=id(4),eventId=id(5),token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z'),ts='2026-12-03T11:00:00.000001Z';
const input={companyId:company,requestId,eventId,reason:'No longer required'};
let mode='normal',calls=[],connections=0,releases=[],checks=0;
const row={id:requestId,company_id:company,requested_by:actor,status:'quote_review'};
const config={now:()=>clock,verifyCredential:async t=>{assert.equal(t,token);return {sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params)=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:actor}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='revoked'?[]:[{id:session}]};
 if(sql.startsWith('select user_id'))return {rows:[{user_id:actor}]};
 if(sql.startsWith('select id from public.companies'))return {rows:mode==='foreign'?[]:[{id:company}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,employer:true,session:true,company:!(mode==='lateRevocation'&&checks===2)}]};}
 if(sql.startsWith('select id,company_id'))return {rows:mode==='missing'?[]:[{...row,status:mode==='cancelled'?'cancelled':'quote_review'}]};
 if(sql.startsWith('update private.business_service_requests'))return {rows:mode==='stale'?[]:[{...row,status:'cancelled'}]};
 if(sql.startsWith('insert into private.business_service_cancellations')){if(mode==='auditFailure')throw Error('Duplicate event');return {rows:[{request_id:requestId,event_id:eventId,actor_id:actor,created_at:ts}]};}
 throw Error('Unexpected query');
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createEmployerServiceCancellation(config)(token,actor,input));assert.equal(connections,0);
const cancel=createEmployerServiceCancellation({...config,enabled:true});
const result=await cancel(token,actor,input);assert.deepEqual(result,{requestId,companyId:company,eventId,status:'cancelled',createdAt:ts,paymentChanged:false,entitlementGranted:false});assert.equal(calls.at(-1).sql,'commit');assert.deepEqual(releases,[false]);assert.deepEqual(calls.find(c=>c.sql.startsWith('insert into')).params,[requestId,eventId,actor,input.reason]);assert.ok(!calls.some(c=>c.sql.includes('sponsor_payments')));
for(const bad of [{...input,reason:'short'},{...input,reason:'invalid\nreason'},{...input,eventId:'bad'},{...input,actorId:actor}]){const before=connections;await assert.rejects(()=>cancel(token,actor,bad));assert.equal(connections,before);}
for(const failure of ['foreign','revoked','missing','cancelled','stale','auditFailure','lateRevocation']){mode=failure;calls=[];releases=[];checks=0;await assert.rejects(()=>cancel(token,actor,input));assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(releases,[true]);if(['foreign','revoked','missing','cancelled'].includes(failure))assert.ok(!calls.some(c=>c.sql.startsWith('update private')));}
console.log('PASS atomic owner quote cancellation, durable audit, stale and duplicate rejection, revocation and rollback');
