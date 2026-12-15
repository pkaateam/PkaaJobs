import assert from 'node:assert/strict';
import {createUserPrivacyStore,consumePrivacyIntakeQuota} from '../server/proposals/user-privacy-store.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),sessionId=id(2),requestId=id(3),other=id(4),credential='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z'),created='2026-12-03T11:00:00.000Z',updated='2026-12-03T11:30:00.000Z';
const input={ownerId:owner,sessionId,requestId,credential,type:'data-access-review'};
let rows=[],snapshot,mode='normal',checks=0,connections=0,quota=0,writes=0,releases=[];
const cfg={enabled:true,now:()=>clock,verifyCredential:async()=>({sub:mode==='wrong-owner'?other:owner,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+60}),admit:async(db,op)=>{assert.deepEqual(op,{ownerId:owner,sessionId,operation:'privacy-submit'});quota++;return mode!=='limited';},connect:async()=>{connections++;checks=0;return {query:async(sql,p=[])=>{
 if(sql==='begin'){snapshot=structuredClone(rows);return {command:mode==='begin-unconfirmed'?'UNKNOWN':'BEGIN'};}
 if(sql==='commit')return {command:'COMMIT'};
 if(sql==='rollback'){rows=snapshot;return {command:'ROLLBACK'};}
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:owner}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='revoked'?[]:[{id:sessionId}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor:owner,active:mode!=='inactive'&&!(mode==='late-denial'&&++checks>1),eligible:mode!=='ineligible',session:true}]};
 if(sql.startsWith('select owner_id,request_id')){assert.deepEqual(p,[owner,requestId]);return {rows:rows.filter(r=>r.owner_id===p[0]&&r.request_id===p[1])};}
 if(sql.startsWith('insert into private.privacy_review_requests')){assert.deepEqual(p,[owner,requestId,input.type]);writes++;const row={owner_id:p[0],request_id:p[1],request_type:p[2],state:'pending_review',created_at:created,updated_at:created};rows.push(row);return {rows:[row]};}
 if(sql.startsWith('select r.owner_id')){assert.deepEqual(p,[owner,requestId]);return {rows:rows.filter(r=>r.owner_id===p[0]&&r.request_id===p[1])};}
 throw Error('Unexpected fixture SQL');
 },release:async discard=>releases.push(discard)};}};
const store=createUserPrivacyStore(cfg);
await assert.rejects(createUserPrivacyStore({...cfg,enabled:false}).submitReview(input));assert.equal(connections,0);
mode='wrong-owner';await assert.rejects(store.submitReview(input));assert.equal(connections,0);
mode='begin-unconfirmed';const beforeBegin=[writes,quota];await assert.rejects(store.submitReview(input));assert.deepEqual([writes,quota],beforeBegin);assert.equal(rows.length,0);assert.equal(releases.at(-1),true);await assert.rejects(store.readStatus(input));assert.equal(releases.at(-1),true);
for(const failure of ['revoked','inactive','ineligible','late-denial']){mode=failure;await assert.rejects(store.submitReview(input));assert.equal(rows.length,0);assert.equal(releases.at(-1),true);}
mode='limited';assert.deepEqual(await store.submitReview(input),{outcome:'rate_limited'});assert.equal(rows.length,0);
mode='normal';assert.deepEqual(await store.submitReview(input),{outcome:'created',ownerId:owner,requestId,type:input.type,state:'pending_review'});assert.equal(rows.length,1);assert.equal(releases.at(-1),false);
const before=[writes,quota];assert.equal((await store.submitReview(input)).outcome,'existing');assert.deepEqual([writes,quota],before);
assert.deepEqual(await store.submitReview({...input,type:'data-correction-review'}),{outcome:'conflict'});
rows[0].state='closed_without_action';rows[0].updated_at=updated;
assert.equal((await store.submitReview(input)).outcome,'existing');assert.equal(rows[0].state,'closed_without_action');
assert.deepEqual(await store.readStatus(input),{ownerId:owner,requestId,type:input.type,state:'closed',createdAt:created,updatedAt:updated});
rows[0].owner_id=other;assert.equal(await store.readStatus(input),null);
const quotaInput={ownerId:owner,sessionId,operation:'privacy-submit'};
for(const allowed of [true,false]){
 const db={query:async(sql,p)=>{assert.equal(sql,'select private.consume_privacy_intake_quota($1::uuid) as allowed');assert.deepEqual(p,[owner]);return {rows:[{allowed}]};}};
 assert.equal(await consumePrivacyIntakeQuota(db,quotaInput),allowed);
}
await assert.rejects(consumePrivacyIntakeQuota({query:async()=>{throw Error('must not query');}},{...quotaInput,operation:'privacy-status'}));
await assert.rejects(consumePrivacyIntakeQuota({query:async()=>({rows:[{allowed:'true'}]})},quotaInput));
console.log('PASS user privacy persistence: owner and session locks, atomic admission, replay, conflict, rollback and status mapping (synthetic connection)');
