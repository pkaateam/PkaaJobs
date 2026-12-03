import assert from 'node:assert/strict';
import {createPrivacyRouter} from '../server/proposals/privacy-router.mjs';
// Synthetic DB connection: exercises actual router, authorization and store composition.
// No hosted credentials, provider calls or live database changes.
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),other=id(2),admin=id(3),requestId=id(4),eventId=id(5),closeId=id(6),origin='https://fixture.invalid',time='2026-12-03T12:00:00.000Z',clock=Date.parse(time);
const tokens=new Map([['owner.fixture.token',owner],['other.fixture.token',other],['admin.fixture.token',admin]]);
const sessionId=who=>who===owner?id(11):who===other?id(12):id(13);
let rows=[],events=[],revoked=false,failAudit=false;
const claims=t=>{const sub=tokens.get(t);return sub?{sub,session_id:sessionId(sub),role:'authenticated',is_anonymous:false,exp:clock/1000+60}:null;};
const router=createPrivacyRouter({enabled:true,features:{intake:true,status:true,admin:true},origin,now:()=>clock,verifyCredential:async t=>claims(t),verifySession:async t=>{const c=claims(t);return c?{verified:true,anonymous:false,ownerId:c.sub,sessionId:c.session_id}:null;},admitRead:async scope=>tokens.get(scope.credential)===scope.ownerId&&scope.sessionId===sessionId(scope.ownerId),connect:async()=>{
 let actor=null,snapshot;
 return {query:async(sql,p=[])=>{
  if(sql==='begin'){snapshot=structuredClone({rows,events});return {command:'BEGIN'};}
  if(sql==='commit')return {command:'COMMIT'};
  if(sql==='rollback'){({rows,events}=snapshot);return {command:'ROLLBACK'};}
  if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
  if(sql.startsWith('select set_config')){actor=p[1];assert.equal(JSON.parse(p[0]).sub,actor);return {rows:[{}]};}
  if(sql.startsWith('select id from auth.users'))return {rows:[{id:p[0]}]};
  if(sql.startsWith('select id from auth.sessions'))return {rows:revoked?[]:[{id:p[0]}]};
  if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,eligible:actor!==admin,session:!revoked,administrator:actor===admin}]};
  if(sql.startsWith('select private.consume_'))return {rows:[{allowed:true}]};
  if(sql.startsWith('select owner_id,request_id,request_type,state,to_char'))return {rows:rows.filter(r=>r.owner_id!==actor&&(!p[0]||r.state===p[0])&&(!p[2]||r.owner_id===p[2])).map(r=>({...r,created_at:time.replace('.000Z','.000000Z')}))};
  if(sql.startsWith('select owner_id,request_id'))return {rows:rows.filter(r=>r.owner_id===p[0]&&r.request_id===p[1])};
  if(sql.startsWith('insert into private.privacy_review_requests')){assert.equal(actor,p[0]);const row={owner_id:p[0],request_id:p[1],request_type:p[2],state:'pending_review',created_at:time,updated_at:time};rows.push(row);return {rows:[row]};}
  if(sql.startsWith('select r.owner_id')){assert.equal(actor,p[0]);return {rows:rows.filter(r=>r.owner_id===p[0]&&r.request_id===p[1])};}
  if(sql.startsWith('select event_id'))return {rows:events.filter(e=>e.event_id===p[0])};
  if(sql.startsWith('update private.privacy_review_requests')){assert.equal(actor,admin);const row=rows.find(r=>r.owner_id===p[0]&&r.request_id===p[1]&&r.state===p[3]);if(!row)return {rows:[]};row.state=p[2];return {rows:[row]};}
  if(sql.startsWith('insert into private.privacy_review_events')){if(failAudit)throw Error('synthetic audit failure');const row={event_id:p[0],owner_id:p[1],request_id:p[2],reviewer_id:p[3],prior_state:p[4],next_state:p[5],reason_code:p[6]};events.push(row);return {rows:[row]};}
  throw Error('Unexpected synthetic query');
 },release:async()=>{}};
}});
const send=(path,token,body)=>router(new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)}));
const a='owner.fixture.token',b='other.fixture.token',c='admin.fixture.token';
const input={requestId,type:'account-erasure-review',confirmation:true};
assert.equal((await send('/privacy/requests',a,input)).status,202);
assert.equal((await send('/privacy/request-status',b,{requestId})).status,404);
assert.equal((await send('/privacy-admin/requests',a,{})).status,403);
const list=await send('/privacy-admin/requests',c,{});assert.equal(list.status,200);assert.equal((await list.json()).page.records[0].ownerId,owner);
const start={ownerId:owner,requestId,eventId,priorState:'pending_review',nextState:'under_review',reasonCode:'review_started',confirmation:true};
assert.equal((await send('/privacy-admin/decisions',a,start)).status,403);
assert.equal((await send('/privacy-admin/decisions',c,{...start,confirmation:false})).status,400);
failAudit=true;assert.equal((await send('/privacy-admin/decisions',c,start)).status,503);assert.equal(rows[0].state,'pending_review');assert.equal(events.length,0);
failAudit=false;assert.equal((await send('/privacy-admin/decisions',c,start)).status,201);
assert.equal((await send('/privacy-admin/decisions',c,start)).status,200);assert.equal(events.length,1);
assert.equal((await (await send('/privacy/request-status',a,{requestId})).json()).reviewState,'under_review');
const close={...start,eventId:closeId,priorState:'under_review',nextState:'closed_without_action',reasonCode:'withdrawn'};
const receipt=await send('/privacy-admin/decisions',c,close);assert.equal(receipt.status,201);assert.equal((await receipt.json()).accountDeleted,false);
assert.equal((await (await send('/privacy/request-status',a,{requestId})).json()).reviewState,'closed');
assert.equal((await send('/privacy/request-status',b,{requestId})).status,404);
assert.equal((await send('/privacy/delete',a,{})).status,404);
revoked=true;assert.equal((await send('/privacy/request-status',a,{requestId})).status,503);
assert.equal(rows.length,1);assert.equal(events.length,2);
console.log('PASS composed privacy workflow: owner intake, foreign-account denial, administrator authorization, audit rollback, replay, status synchronization and no deletion');
