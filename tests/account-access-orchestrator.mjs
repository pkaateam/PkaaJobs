import assert from 'node:assert/strict';
import {runAccountAccessOperation as run} from '../server/proposals/account-access-orchestrator.mjs';
const actor='11111111-1111-4111-8111-111111111111',target='22222222-2222-4222-8222-222222222222';
const request={requestId:'33333333-3333-4333-8333-333333333333',targetId:target,action:'suspend',expectedRevision:0,reason:'Synthetic test'};
function fixture({closed=false,banned=false,failAt='',protectedTarget=false}={}){
 let journal=null,gate=closed,ban=banned,sessions=2,fail=failAt;
 const calls=[];
 const hit=name=>{calls.push(name);if(fail===name){fail='';throw Error('Synthetic provider failure');}};
 const advance=(op,phase)=>{assert.equal(journal.phase,op.phase);journal={...op,phase};return {...journal};};
 const adapter={
  authorizeAdministrator:async credential=>{if(credential!=='fixture')throw Error('Denied');return actor;},
  withTargetLock:async(id,fn)=>{assert.equal(id,target);return fn();},
  assertActiveAdministrator:async()=>hit('authorize'),
  beginOrResume:async(req,id)=>{if(protectedTarget)throw Error('Protected target');if(!journal)journal={...req,actorId:id,phase:'begin'};return {...journal};},
  assertOrdinaryTarget:async()=>{if(protectedTarget)throw Error('Protected target');},
  closeGateAndAdvance:async(op,next)=>{hit('close');gate=true;return advance(op,next);},
  assertGateClosed:async()=>assert.equal(gate,true),
  ensureAuthBanned:async()=>{hit('ban');ban=true;},
  assertAuthBanned:async()=>assert.equal(ban,true),
  revokeAndVerifySessions:async()=>{hit('revoke');sessions=0;},
  assertSessionsRevoked:async()=>assert.equal(sessions,0),
  advancePhase:async(op,next)=>{hit('advance:'+next);return advance(op,next);},
  ensureAuthUnbanned:async()=>{hit('unban');ban=false;},
  assertAuthUnbanned:async()=>assert.equal(ban,false),
  openGateAndComplete:async(op,next)=>{hit('open');assert.equal(ban,false);assert.equal(sessions,0);gate=false;return advance(op,next);}
 };
 return {adapter,calls,state:()=>({gate,ban,sessions,phase:journal?.phase})};
}
const restore={...request,action:'restore',expectedRevision:1};
let f=fixture();
assert.equal((await run(f.adapter,'fixture',request)).status,'complete');
assert.deepEqual(f.state(),{gate:true,ban:true,sessions:0,phase:'complete'});
assert.ok(f.calls.indexOf('close')<f.calls.indexOf('ban')&&f.calls.indexOf('ban')<f.calls.indexOf('revoke'));
const oldCount=f.calls.filter(x=>x==='close').length;
assert.equal((await run(f.adapter,'fixture',request)).status,'complete');
assert.equal(f.calls.filter(x=>x==='close').length,oldCount);
for(const stage of ['ban','revoke','advance:auth_banned','advance:complete']){
 f=fixture({failAt:stage});
 assert.equal((await run(f.adapter,'fixture',request)).status,'unconfirmed',stage);
 assert.equal(f.state().gate,true,stage);
 assert.equal((await run(f.adapter,'fixture',request)).status,'complete',stage);
 assert.deepEqual(f.state(),{gate:true,ban:true,sessions:0,phase:'complete'});
}
for(const stage of ['revoke','unban','advance:auth_unbanned','open']){
 f=fixture({closed:true,banned:true,failAt:stage});
 assert.equal((await run(f.adapter,'fixture',restore)).status,'unconfirmed',stage);
 assert.equal(f.state().gate,true,stage);
 assert.equal((await run(f.adapter,'fixture',restore)).status,'complete',stage);
 assert.deepEqual(f.state(),{gate:false,ban:false,sessions:0,phase:'complete'});
 assert.ok(f.calls.indexOf('revoke')<f.calls.indexOf('unban')&&f.calls.indexOf('unban')<f.calls.indexOf('open'));
}
f=fixture();
await assert.rejects(run(f.adapter,'wrong',request),/Denied/);
await assert.rejects(run(f.adapter,'fixture',{...request,targetId:actor}),/Protected/);
await assert.rejects(run(f.adapter,'fixture',{...request,reason:' '}),/Invalid/);
await assert.rejects(run(f.adapter,'fixture',{...request,expectedRevision:-1}),/Invalid/);
f=fixture({protectedTarget:true});
await assert.rejects(run(f.adapter,'fixture',request),/Protected/);
f=fixture();
await run(f.adapter,'fixture',request);
await assert.rejects(run(f.adapter,'fixture',{...request,reason:'Changed'}),/Invalid operation journal/);
console.log('PASS account access orchestration ordering, partial failures, retries and protected targets (mock adapter only)');

const {createAuthBanAdapter}=await import('../server/proposals/supabase-auth-ban-adapter.mjs');
const clock=Date.parse('2026-12-03T00:00:00Z');
let until=null,writes=[],allowed=true,readWrong=false,writeIgnored=false;
const admin={
 getUserById:async id=>({data:{user:{id:readWrong?actor:id,banned_until:until}},error:null}),
 updateUserById:async(id,attributes)=>{writes.push({id,attributes});if(!writeIgnored)until=attributes.ban_duration==='none'?null:'2126-12-03T00:00:00Z';return {data:{user:{id}},error:null};}
};
const authAdapter=createAuthBanAdapter({admin,guard:async()=>allowed,now:()=>clock});
const suspendOp={...request,actorId:actor,phase:'gate_closed'};
const restoreOp={...restore,actorId:actor,phase:'sessions_revoked'};
await authAdapter.ensureAuthBanned(suspendOp);
assert.equal(writes.length,1);
assert.equal(writes[0].attributes.ban_duration,'876000h');
await authAdapter.ensureAuthBanned(suspendOp);
assert.equal(writes.length,1,'Already confirmed ban must not be repeated');
await authAdapter.ensureAuthUnbanned(restoreOp);
assert.equal(writes[1].attributes.ban_duration,'none');
await authAdapter.ensureAuthUnbanned(restoreOp);
assert.equal(writes.length,2);
allowed=false;
await assert.rejects(authAdapter.ensureAuthBanned(suspendOp),/denied/);
assert.equal(writes.length,2);
allowed=true;
await assert.rejects(authAdapter.ensureAuthBanned({...suspendOp,targetId:actor}),/Invalid target/);
await assert.rejects(authAdapter.ensureAuthBanned({...suspendOp,phase:'begin'}),/Invalid Auth phase/);
readWrong=true;
await assert.rejects(authAdapter.ensureAuthBanned(suspendOp),/unconfirmed/);
assert.equal(writes.length,2);
readWrong=false;writeIgnored=true;
await assert.rejects(authAdapter.ensureAuthBanned(suspendOp),/unconfirmed/);
assert.equal(writes.length,3);
console.log('PASS mock Supabase Auth adapter phase validation, authorization, retry and provider read-back');

const {createSessionVerificationAdapter}=await import('../server/proposals/session-verification-adapter.mjs');
let remainingSessions=2,sessionGuard=true,observedTarget=target,revokeCalls=0;
const observe=async id=>({targetId:observedTarget,remainingSessions});
const guard=async()=>sessionGuard;
const phaseOp={...suspendOp,phase:'auth_banned'};
const readOnly=createSessionVerificationAdapter({observe,guard});
await assert.rejects(readOnly.revokeAndVerifySessions(phaseOp),/unavailable/);
remainingSessions=0;
await readOnly.revokeAndVerifySessions(phaseOp);
await readOnly.assertSessionsRevoked(phaseOp);
remainingSessions=1;
await assert.rejects(readOnly.assertSessionsRevoked(phaseOp),/unconfirmed/);
const sessionAdapter=createSessionVerificationAdapter({observe,guard,revoke:async id=>{assert.equal(id,target);revokeCalls++;remainingSessions=0;}});
await sessionAdapter.revokeAndVerifySessions(phaseOp);
assert.equal(revokeCalls,1);
await sessionAdapter.revokeAndVerifySessions(phaseOp);
assert.equal(revokeCalls,1);
for(const invalid of [-1,NaN,1.5,'0']){remainingSessions=invalid;await assert.rejects(sessionAdapter.assertSessionsRevoked(phaseOp),/unconfirmed/);}
remainingSessions=0;observedTarget=actor;
await assert.rejects(sessionAdapter.assertSessionsRevoked(phaseOp),/unconfirmed/);
observedTarget=target;sessionGuard=false;
await assert.rejects(sessionAdapter.revokeAndVerifySessions(phaseOp),/denied/);
sessionGuard=true;
await assert.rejects(sessionAdapter.revokeAndVerifySessions(suspendOp),/Invalid session phase/);
await assert.rejects(sessionAdapter.assertSessionsRevoked({...phaseOp,targetId:actor}),/denied/);
const ignoredRevocation=createSessionVerificationAdapter({observe,guard,revoke:async()=>{}});
remainingSessions=1;
await assert.rejects(ignoredRevocation.revokeAndVerifySessions(phaseOp),/unconfirmed/);
console.log('PASS session observation, unsupported revocation rejection and verified provider-adapter contract (mock only)');
