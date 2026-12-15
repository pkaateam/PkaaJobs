import assert from 'node:assert/strict';
import {createPrivacyReviewStore} from '../server/proposals/privacy-review-store.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),owner=id(2),requestId=id(3),eventId=id(4),clock=Date.parse('2026-12-03T12:00:00Z');
const token='synthetic.fixture.token',input={ownerId:owner,requestId,eventId,priorState:'pending_review',nextState:'under_review',reasonCode:'review_started'};
let state='pending_review',events=[],snapshot,mode='normal',checks=0,connections=0,releases=[],writes=0;
const config={enabled:true,now:()=>clock,verifyCredential:async t=>{assert.equal(t,token);return {sub:actor,session_id:id(9),role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;checks=0;return {query:async(sql,p=[])=>{
 if(sql==='begin'){snapshot={state,events:structuredClone(events)};return {command:'BEGIN'};}
 if(sql==='commit')return {command:'COMMIT'};
 if(sql==='rollback'){state=snapshot.state;events=snapshot.events;return {command:'ROLLBACK'};}
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users')){assert.deepEqual(p,[actor]);return {rows:[{id:actor}]};}
 if(sql.startsWith('select id from auth.sessions')){assert.deepEqual(p,[id(9),actor]);return {rows:mode==='revoked'?[]:[{id:id(9)}]};}
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='late-denial'&&++checks>=3)}]};
 if(sql.startsWith('select owner_id'))return {rows:mode==='missing'?[]:[{owner_id:p[0],request_id:p[1],state}]};
 if(sql.startsWith('select event_id'))return {rows:events.filter(e=>e.event_id===p[0])};
 if(sql.startsWith('update private.privacy_review_requests')){assert.equal(p[3],state);state=p[2];writes++;return {rows:[{owner_id:p[0],request_id:p[1],state}]};}
 if(sql.startsWith('insert into private.privacy_review_events')){if(mode==='audit-failure')throw Error('fixture');const row={event_id:p[0],owner_id:p[1],request_id:p[2],reviewer_id:p[3],prior_state:p[4],next_state:p[5],reason_code:p[6]};events.push(row);return {rows:[row]};}
 throw Error('Unexpected fixture SQL');
 },release:async discard=>releases.push(discard)};}};
const run=createPrivacyReviewStore(config);
await assert.rejects(()=>createPrivacyReviewStore({...config,enabled:false})(token,actor,input));assert.equal(connections,0);
await assert.rejects(()=>run(token,actor,{...input,ownerId:actor}));await assert.rejects(()=>run(token,actor,{...input,nextState:'deleted'}));assert.equal(connections,0);
for(const failure of ['denied','revoked','missing','audit-failure','late-denial']){
 mode=failure;await assert.rejects(()=>run(token,actor,input));assert.equal(state,'pending_review');assert.equal(events.length,0);assert.equal(releases.at(-1),true);
}
mode='normal';const result=await run(token,actor,input);assert.deepEqual(result,{eventId,requestId,reviewState:'under_review',accountDeleted:false,outcome:'created'});assert.equal(events.length,1);assert.equal(state,'under_review');assert.equal(releases.at(-1),false);
const before=writes;assert.equal((await run(token,actor,input)).outcome,'existing');assert.equal(writes,before);assert.equal(events.length,1);
await assert.rejects(()=>run(token,actor,{...input,reasonCode:'withdrawn',nextState:'closed_without_action'}));assert.equal(events.length,1);
const close={...input,eventId:id(5),priorState:'under_review',nextState:'closed_without_action',reasonCode:'withdrawn'};
assert.equal((await run(token,actor,close)).reviewState,'closed_without_action');assert.equal(events.length,2);assert.equal(state,'closed_without_action');
await assert.rejects(()=>run(token,actor,{...input,eventId:id(6)}));assert.equal(events.length,2);
console.log('PASS privacy review transaction, authorization, audit rollback, stale state and idempotent replay (synthetic connection)');
