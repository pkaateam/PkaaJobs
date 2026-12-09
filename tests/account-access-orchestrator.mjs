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

const {withAccountTargetLock,createJournalAdapter}=await import('../server/proposals/account-access-journal-adapter.mjs');
let acquired=true,released=true,lockCalls=[],releasedClients=[];
const lockClient={query:async(sql,params)=>{lockCalls.push({sql,params});return {rows:[sql.includes('try_advisory')?{acquired}:{released}]};},release:async destroy=>releasedClients.push(destroy)};
assert.equal(await withAccountTargetLock(async()=>lockClient,target,async c=>{assert.equal(c,lockClient);return 42;}),42);
assert.deepEqual(releasedClients,[false]);assert.equal(lockCalls[0].params[0],lockCalls[1].params[0]);
acquired=false;
await assert.rejects(withAccountTargetLock(async()=>lockClient,target,async()=>assert.fail('Busy lock must not execute')),/busy/);
assert.deepEqual(releasedClients,[false,false]);
acquired=true;released=false;
await assert.rejects(withAccountTargetLock(async()=>lockClient,target,async()=>42),/release unconfirmed/);
assert.equal(releasedClients.at(-1),true);
released=true;
await assert.rejects(withAccountTargetLock(async()=>lockClient,target,async()=>{throw Error('work failed');}),/work failed/);
assert.equal(releasedClients.at(-1),false);
let dbCalls=[],dbPhase='begin',dbActor=actor;
const dbClient={query:async(sql,params)=>{dbCalls.push({sql,params});if(sql.includes('assert_account'))return {rows:[{}]};return {rows:[{request_id:request.requestId,target_user_id:target,actor_id:dbActor,action:'suspend',expected_revision:'0',reason:request.reason,phase:dbPhase}]};}};
const journalAdapter=createJournalAdapter({client:dbClient,credential:'fixture',actorId:actor,targetId:target,runVerifiedTransaction:async(c,credential,id,fn)=>{assert.equal(c,dbClient);assert.equal(credential,'fixture');assert.equal(id,actor);return fn(c);}});
const begun=await journalAdapter.beginOrResume(request,actor);
assert.deepEqual(begun,{...request,actorId:actor,phase:'begin'});
assert.equal(dbCalls[0].params[4],request.reason);
assert.ok(!dbCalls[0].sql.includes(request.reason));
await journalAdapter.assertOrdinaryTarget(begun);
dbPhase='gate_closed';
const closed=await journalAdapter.closeGateAndAdvance(begun,'gate_closed');
assert.equal(closed.phase,'gate_closed');
await assert.rejects(journalAdapter.advancePhase(closed,'complete'),/transition/);
await assert.rejects(journalAdapter.advancePhase({...closed,targetId:actor},'auth_banned'),/scope/);
dbActor=target;
await assert.rejects(journalAdapter.beginOrResume(request,actor),/scope/);
console.log('PASS account lock lifecycle, parameterized journal calls and response scope validation (mock only)');

const {createVerifiedTransaction}=await import('../server/proposals/verified-admin-transaction.mjs');
const sessionId='44444444-4444-4444-8444-444444444444';
let transactionClaims={sub:actor,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+3600};
let txCalls=[],txActive=true,txAdmin=true,txActor=actor;
const txClient={query:async(sql,params)=>{txCalls.push({sql,params});return {command:sql.toUpperCase(),rows:[{actor:txActor,active:txActive,administrator:txAdmin}]};}};
const transaction=createVerifiedTransaction({verifyCredential:async credential=>{assert.equal(credential,'fixture');return transactionClaims;},now:()=>clock});
assert.equal(await transaction(txClient,'fixture',actor,async c=>{assert.equal(c,txClient);return 123;}),123);
assert.equal(txCalls[0].sql,'begin');assert.equal(txCalls.at(-1).sql,'commit');
assert.deepEqual(JSON.parse(txCalls[1].params[0]),{sub:actor,session_id:sessionId,role:'authenticated',is_anonymous:false});
assert.ok(!txCalls[1].params.includes('fixture'));
txCalls=[];txAdmin=false;
await assert.rejects(transaction(txClient,'fixture',actor,async()=>assert.fail('Unauthorized work')),/unconfirmed/);
assert.equal(txCalls.at(-1).sql,'rollback');
txAdmin=true;txActive=false;txCalls=[];
await assert.rejects(transaction(txClient,'fixture',actor,async()=>assert.fail('Inactive session')),/unconfirmed/);
assert.equal(txCalls.at(-1).sql,'rollback');
txActive=true;
for(const invalid of [{...transactionClaims,sub:target},{...transactionClaims,session_id:'invalid'},{...transactionClaims,exp:clock/1000},{...transactionClaims,is_anonymous:true},{...transactionClaims,role:'anon'}]){
 const valid=transactionClaims;transactionClaims=invalid;txCalls=[];
 await assert.rejects(transaction(txClient,'fixture',actor,async()=>assert.fail('Invalid credential')),/identity unconfirmed/);
 assert.equal(txCalls.length,0);transactionClaims=valid;
}
txCalls=[];
await assert.rejects(transaction(txClient,'fixture',actor,async()=>{throw Error('fixture failure');}),/unconfirmed/);
assert.equal(txCalls.at(-1).sql,'rollback');
console.log('PASS verified administrator transaction contract, minimal claims, authorization and rollback (mock only)');

const {isTransactionConnectionPoisoned}=await import('../server/proposals/verified-admin-transaction.mjs');
function uncertainClient(failAt){
 const calls=[],releases=[];
 const client={query:async(sql,params)=>{
  calls.push(sql);
  if(sql===failAt)throw Error('fixture transport failure');
  if(sql.includes('try_advisory'))return {rows:[{acquired:true}]};
  if(sql.includes('advisory_unlock'))return {rows:[{released:true}]};
  return {command:sql.toUpperCase(),rows:[{actor,active:true,administrator:true}]};
 },release:async destroy=>releases.push(destroy)};
 return {client,calls,releases};
}
for(const failure of ['begin','commit','rollback']){
 const u=uncertainClient(failure);
 await withAccountTargetLock(async()=>u.client,target,async c=>{
  await assert.rejects(transaction(c,'fixture',actor,async()=>{if(failure==='rollback')throw Error('fixture operation failure');return 1;}),/unconfirmed/);
  assert.equal(isTransactionConnectionPoisoned(c),true);
  const prior=u.calls.length;
  await assert.rejects(transaction(c,'fixture',actor,async()=>assert.fail('Poisoned connection reused')),/unusable/);
  assert.equal(u.calls.length,prior);
 });
 assert.deepEqual(u.releases,[true]);
 assert.ok(!u.calls.some(sql=>sql.includes('advisory_unlock')));
}
const clean=uncertainClient('');
await withAccountTargetLock(async()=>clean.client,target,async c=>{
 await assert.rejects(transaction(c,'fixture',actor,async()=>{throw Error('ordinary failure');}),/unconfirmed/);
 assert.equal(isTransactionConnectionPoisoned(c),false);
});
assert.deepEqual(clean.releases,[false]);
console.log('PASS uncertain transaction quarantine and physical connection disposal, including caught errors (mock only)');

const {createSupabaseCredentialVerifier}=await import('../server/proposals/supabase-credential-verifier.mjs');
const issuer='https://fixture.supabase.co/auth/v1',token='fixture.claims.signature';
const baseClaims={iss:issuer,aud:'authenticated',sub:actor,session_id:sessionId,role:'authenticated',is_anonymous:false,iat:clock/1000-60,exp:clock/1000+3600,user_metadata:{role:'admin'}};
let verifiedClaims={...baseClaims},verifiedUser={id:actor,role:'authenticated',is_anonymous:false},claimError=null,userError=null,authCalls=[];
const verifier=createSupabaseCredentialVerifier({issuer,now:()=>clock,auth:{
 getClaims:async jwt=>{authCalls.push(['claims',jwt]);return {data:{claims:verifiedClaims},error:claimError};},
 getUser:async jwt=>{authCalls.push(['user',jwt]);return {data:{user:verifiedUser},error:userError};}
}});
assert.deepEqual(await verifier(token),{sub:actor,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:baseClaims.exp});
assert.deepEqual(authCalls,[['claims',token],['user',token]]);
for(const invalid of [{iss:'https://other.supabase.co/auth/v1'},{aud:'anon'},{aud:['authenticated','other']},{role:'service_role'},{is_anonymous:true},{sub:'invalid'},{session_id:'invalid'},{exp:clock/1000},{iat:clock/1000+600}]){
 verifiedClaims={...baseClaims,...invalid};authCalls=[];
 await assert.rejects(verifier(token),/verification failed/);
 assert.equal(authCalls.length,1);
}
verifiedClaims={...baseClaims};verifiedUser={id:target,role:'authenticated',is_anonymous:false};
await assert.rejects(verifier(token),/verification failed/);
verifiedUser={id:actor,role:'authenticated',is_anonymous:false,banned_until:'2126-12-03T00:00:00Z'};
await assert.rejects(verifier(token),/verification failed/);
verifiedUser={id:actor,role:'authenticated',is_anonymous:false};
claimError=new Error('private provider detail');
await assert.rejects(verifier(token),{message:'Credential verification failed'});
claimError=null;userError=new Error('private provider detail');
await assert.rejects(verifier(token),{message:'Credential verification failed'});
userError=null;
authCalls=[];await assert.rejects(verifier('not-a-token'),/Invalid credential/);assert.equal(authCalls.length,0);
console.log('PASS project-pinned credential verification, claims, Auth identity, ban and redaction (mock provider only)');

const {createAccountAccessService}=await import('../server/proposals/account-access-service.mjs');
function integratedServiceFixture({permitBan=true,revocationWorks=true,uncertainWrite=false,initialBan=false,revokerAvailable=true,initialSessions=2}={}){
 let op=null,closed=false,banned=initialBan,remaining=initialSessions,revision=0,provenance=null;
 const calls=[],releases=[];
 const db={query:async(sql,p=[])=>{
  if(sql.startsWith('select id from auth.users where')){assert.deepEqual(p,[actor]);return {rows:[{id:actor}]};}
  if(sql.startsWith('select id from auth.sessions where')){assert.deepEqual(p,[sessionId,actor]);return {rows:[{id:sessionId}]};}
  if(sql.includes('try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.includes('advisory_unlock'))return {rows:[{released:true}]};
  if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:true}]};
  if(sql.includes('begin_account_access_operation')){
   if(!op||op.request_id!==p[0]){
    assert.equal(p[3],revision);op={request_id:p[0],target_user_id:p[1],actor_id:actor,action:p[2],expected_revision:p[3],reason:p[4],phase:'begin'};
   }
   return {rows:[{...op}]};
  }
  if(sql.includes('advance_account_access_operation')){
   assert.equal(op.request_id,p[0]);assert.equal(op.phase,p[1]);op.phase=p[2];
   if(op.phase==='gate_closed'){closed=true;revision++;}
   if(op.phase==='complete'&&op.action==='restore'){assert.equal(remaining,0);assert.equal(banned,false);closed=false;revision++;}
   calls.push(op.phase);return {rows:[{...op}]};
  }
  if(sql.includes('from private.account_access_ban_provenance where'))return {rows:provenance?[{...provenance}]:[]};
  if(sql.includes('advance_account_ban_provenance')){
   assert.equal(p[0],op.request_id);assert.equal(p[1],target);
   if(p[2]==='prepare_ban')provenance={target_user_id:target,state:'pending',suspend_request_id:p[0],observed_until:null};
   if(p[2]==='confirm_ban')provenance={...provenance,state:'confirmed',observed_until:p[3]};
   if(p[2]==='prepare_release')provenance={...provenance,state:'release_pending',restore_request_id:p[0]};
   if(p[2]==='confirm_release')provenance={...provenance,state:'released'};
   calls.push(p[2]);return {rows:[{advanced:true}]};
  }
  if(sql.includes('account_access_operations o join'))return {rows:[{allowed:closed&&p[0]===op.request_id&&p[1]===actor&&p[2]===target&&p[4]===op.phase}]};
  if(sql.includes('count(*)::text as remaining'))return {rows:[{remaining:String(remaining)}]};
  return {command:sql.toUpperCase(),rows:[{}]};
 },release:async destroy=>releases.push(destroy)};
 const service=createAccountAccessService({connect:async()=>db,verifyCredential:async()=>({sub:actor,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+3600}),now:()=>clock,
 admin:{getUserById:async id=>({data:{user:{id,banned_until:banned?'2126-12-03T00:00:00Z':null}}}),updateUserById:async(id,attrs)=>{assert.equal(id,target);banned=attrs.ban_duration!=='none';calls.push(banned?'provider-ban':'provider-unban');if(uncertainWrite)throw Error('fixture transport failure');return {data:{user:{id}}};}},
 authorizeBanOwnership:async()=>permitBan,...(revokerAvailable?{revokeSessions:async id=>{assert.equal(id,target);calls.push('provider-revoke');if(revocationWorks)remaining=0;}}:{})
 });
 return {service,calls,releases,state:()=>({closed,banned,remaining,revision,phase:op?.phase})};
}
let integrated=integratedServiceFixture();
assert.equal((await integrated.service('fixture',request)).status,'complete');
assert.deepEqual(integrated.state(),{closed:true,banned:true,remaining:0,revision:1,phase:'complete'});
assert.ok(integrated.calls.indexOf('gate_closed')<integrated.calls.indexOf('provider-ban'));
const restoreIntegrated={...restore,requestId:'55555555-5555-4555-8555-555555555555'};
assert.equal((await integrated.service('fixture',restoreIntegrated)).status,'complete');
assert.deepEqual(integrated.state(),{closed:false,banned:false,remaining:0,revision:2,phase:'complete'});
assert.deepEqual(integrated.releases,[false,false]);
integrated=integratedServiceFixture({permitBan:false});
assert.equal((await integrated.service('fixture',request)).status,'unconfirmed');
assert.equal(integrated.state().closed,true);assert.ok(!integrated.calls.includes('provider-ban'));
integrated=integratedServiceFixture({revocationWorks:false});
assert.equal((await integrated.service('fixture',request)).status,'unconfirmed');
assert.equal(integrated.state().phase,'auth_banned');assert.equal(integrated.state().closed,true);
integrated=integratedServiceFixture({initialBan:true});
assert.equal((await integrated.service('fixture',request)).status,'unconfirmed');
assert.ok(!integrated.calls.includes('provider-ban'));
integrated=integratedServiceFixture({uncertainWrite:true});
assert.equal((await integrated.service('fixture',request)).status,'unconfirmed');
assert.equal((await integrated.service('fixture',request)).status,'unconfirmed');
assert.equal(integrated.calls.filter(x=>x==='provider-ban').length,1);
assert.equal(integrated.state().closed,true);
integrated=integratedServiceFixture({revokerAvailable:false});
assert.equal((await integrated.service('fixture',request)).status,'unconfirmed');
assert.equal((await integrated.service('fixture',request)).status,'unconfirmed');
assert.deepEqual(integrated.state(),{closed:true,banned:true,remaining:2,revision:1,phase:'auth_banned'});
assert.equal(integrated.calls.filter(x=>x==='provider-ban').length,1);
assert.ok(!integrated.calls.includes('provider-revoke'));
integrated=integratedServiceFixture({revokerAvailable:false,initialSessions:0});
assert.equal((await integrated.service('fixture',request)).status,'complete');
assert.equal((await integrated.service('fixture',restoreIntegrated)).status,'complete');
assert.deepEqual(integrated.state(),{closed:false,banned:false,remaining:0,revision:2,phase:'complete'});
assert.ok(!integrated.calls.includes('provider-revoke'));
assert.throws(()=>createAccountAccessService({}),/dependencies incomplete/);
console.log('PASS composed account access service, provider guard, suspension/restoration and fail-closed dependency contract (mock only)');

const {createAccountAccessHandler}=await import('../server/proposals/account-access-http-handler.mjs');
const apiOrigin='https://fixture.example.invalid',apiToken='fixture.claims.signature';
let apiCalls=0,authorizeCalls=0,rateAllowed=true,apiActor=actor,apiReply='complete',apiError=false;
const apiConfig={origin:apiOrigin,authorizeRequest:async token=>{assert.equal(token,apiToken);authorizeCalls++;return {actorId:apiActor,allowed:rateAllowed};},execute:async(token,input)=>{assert.equal(token,apiToken);apiCalls++;assert.deepEqual(input,request);if(apiError)throw Error('confidential provider error');return {requestId:input.requestId,status:apiReply,private:'not exposed'};}};
const makeApiRequest=(body=JSON.stringify(request),headers={},method='POST')=>new Request(apiOrigin+'/admin/account-access',{method,headers:{origin:apiOrigin,'content-type':'application/json',authorization:'Bearer '+apiToken,...headers},...(method==='POST'?{body}:{})});
const disabledApi=createAccountAccessHandler(apiConfig);
assert.equal((await disabledApi(makeApiRequest())).status,503);
assert.equal(authorizeCalls,0);assert.equal(apiCalls,0);
const enabledApi=createAccountAccessHandler({...apiConfig,enabled:true});
let apiResponse=await enabledApi(makeApiRequest());
assert.equal(apiResponse.status,200);
assert.equal(apiResponse.headers.get('cache-control'),'no-store');
assert.deepEqual(await apiResponse.json(),{requestId:request.requestId,status:'complete'});
for(const [req,expected] of [
 [makeApiRequest('',{},'GET'),405],
 [makeApiRequest(undefined,{origin:'https://attacker.invalid'}),403],
 [makeApiRequest(undefined,{'content-type':'text/plain'}),415],
 [makeApiRequest(undefined,{authorization:'Bearer invalid'}),401],
 [makeApiRequest('{'),400],
 [makeApiRequest(JSON.stringify({...request,actorId:actor})),400],
 [makeApiRequest(JSON.stringify({...request,targetId:actor})),400],
 [makeApiRequest(JSON.stringify({...request,expectedRevision:-1})),400],
 [makeApiRequest('x'.repeat(17000)),413]
]){
 assert.equal((await enabledApi(req)).status,expected);
}
assert.equal(apiCalls,1);
rateAllowed=false;assert.equal((await enabledApi(makeApiRequest())).status,429);
rateAllowed=true;apiActor=null;assert.equal((await enabledApi(makeApiRequest())).status,403);
apiActor=actor;apiReply='unconfirmed';
apiResponse=await enabledApi(makeApiRequest());assert.equal(apiResponse.status,409);assert.equal((await apiResponse.json()).status,'unconfirmed');
apiError=true;apiResponse=await enabledApi(makeApiRequest());assert.equal(apiResponse.status,409);assert.deepEqual(await apiResponse.json(),{requestId:request.requestId,status:'unconfirmed'});
console.log('PASS disabled-by-default HTTP boundary, origin, credential, rate limit, strict input and confidential result handling (mock only)');

const {createAdministratorRequestAuthorizer}=await import('../server/proposals/administrator-request-authorizer.mjs');
let admissionAllowed=true,admissionActive=true,admissionSession=true,admissionLostAfterDebit=false,admissionCalls=[],admissionReleased=[];
const admissionClient={query:async(sql,p)=>{
 admissionCalls.push({sql,p});
 if(sql.startsWith('select id from auth.users where')){assert.deepEqual(p,[actor]);return {rows:[{id:actor}]};}
 if(sql.startsWith('select id from auth.sessions where')){assert.deepEqual(p,[sessionId,actor]);return {rows:admissionSession?[{id:sessionId}]:[]};}
 if(sql.includes('try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.includes('advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:admissionActive,administrator:true}]};
 if(sql.includes('consume_account_access_rate_limit')){if(admissionLostAfterDebit)admissionSession=false;return {rows:[{allowed:admissionAllowed}]};}
 return {command:sql.toUpperCase(),rows:[{}]};
},release:async destroy=>admissionReleased.push(destroy)};
const admission=createAdministratorRequestAuthorizer({connect:async()=>admissionClient,verifyCredential:async t=>{assert.equal(t,apiToken);return {sub:actor,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+3600};},now:()=>clock});
assert.deepEqual(await admission(apiToken),{actorId:actor,allowed:true});
admissionAllowed=false;
assert.deepEqual(await admission(apiToken),{actorId:actor,allowed:false});
assert.equal(admissionCalls.filter(c=>c.sql.includes('consume_account_access_rate_limit')).length,2);
admissionActive=false;
await assert.rejects(admission(apiToken),/unconfirmed/);
assert.equal(admissionCalls.filter(c=>c.sql.includes('consume_account_access_rate_limit')).length,2);
assert.deepEqual(admissionReleased,[false,false,false]);
admissionActive=true;admissionSession=false;
await assert.rejects(admission(apiToken),/unconfirmed/);
assert.equal(admissionCalls.filter(c=>c.sql.includes('consume_account_access_rate_limit')).length,2);
admissionSession=true;admissionAllowed=true;admissionLostAfterDebit=true;
await assert.rejects(admission(apiToken),/unconfirmed/);
assert.ok(admissionCalls.some(c=>c.sql==='rollback'));
assert.equal(admissionCalls.filter(c=>c.sql.includes('consume_account_access_rate_limit')).length,3);
assert.equal(admissionCalls.filter(c=>c.sql==='commit').length,2);
console.log('PASS strict admission denies missing session and rolls back debit on lost session (mock only)');
assert.equal((await createAccountAccessHandler({...apiConfig,enabled:'true'})(makeApiRequest())).status,503);
console.log('PASS credential-bound API admission, durable limiter contract and strict activation flag (mock only)');

const {createBanProvenanceAdapter}=await import('../server/proposals/ban-provenance-adapter.mjs');
function provenanceFixture({initialBan=null,failWrite=false,permit=true}={}){
 let row=null,until=initialBan,writes=0;
 const adapter=createBanProvenanceAdapter({now:()=>clock,guard:async()=>permit,
 readRecord:async()=>row?{...row}:null,readProvider:async id=>({targetId:id,bannedUntil:until}),
 advance:async(op,step,observed)=>{
  if(step==='prepare_ban')row={targetId:target,state:'pending',suspendRequestId:op.requestId};
  if(step==='confirm_ban')row={...row,state:'confirmed',observedUntil:observed};
  if(step==='prepare_release')row={...row,state:'release_pending',restoreRequestId:op.requestId};
  if(step==='confirm_release')row={...row,state:'released'};
  return true;
 },
 writeProvider:async(id,ban)=>{assert.equal(id,target);writes++;until=ban?'2126-12-03T00:00:00Z':null;if(failWrite)throw Error('uncertain fixture write');return true;}});
 return {adapter,state:()=>({row,until,writes}),changeExpiry:value=>until=value};
}
let prov=provenanceFixture();
const provSuspend={...request,actorId:actor,phase:'gate_closed'};
const provRestore={...restoreIntegrated,actorId:actor,phase:'sessions_revoked'};
await prov.adapter.ensureAuthBanned(provSuspend);
assert.equal(prov.state().row.state,'confirmed');
await prov.adapter.ensureAuthBanned(provSuspend);
assert.equal(prov.state().writes,1);
await prov.adapter.assertAuthBanned({...provSuspend,phase:'sessions_revoked'});
prov.changeExpiry('2126-12-04T00:00:00Z');
await assert.rejects(prov.adapter.ensureAuthUnbanned(provRestore),/External ban protected/);
assert.equal(prov.state().writes,1);
prov.changeExpiry('2126-12-03T00:00:00Z');
await prov.adapter.ensureAuthUnbanned(provRestore);
assert.equal(prov.state().row.state,'released');
await prov.adapter.ensureAuthUnbanned(provRestore);
assert.equal(prov.state().writes,2);
prov=provenanceFixture({initialBan:'2126-12-03T00:00:00Z'});
await assert.rejects(prov.adapter.ensureAuthBanned(provSuspend),/External ban protected/);
assert.equal(prov.state().writes,0);
prov=provenanceFixture({failWrite:true});
await assert.rejects(prov.adapter.ensureAuthBanned(provSuspend),/uncertain fixture write/);
assert.equal(prov.state().row.state,'pending');
await assert.rejects(prov.adapter.ensureAuthBanned(provSuspend),/reconciliation required/);
assert.equal(prov.state().writes,1);
prov=provenanceFixture({permit:false});
await assert.rejects(prov.adapter.ensureAuthBanned(provSuspend),/authority unconfirmed/);
assert.equal(prov.state().writes,0);
console.log('PASS durable provenance adapter, external ban protection and ambiguous write replay denial (mock only)');

const {createReconciliationService}=await import('../server/proposals/account-access-reconciliation-service.mjs');
const baselineSnapshot={requestId:request.requestId,action:'suspend',phase:'gate_closed',status:'ban_reconciliation_required',gateClosed:true,revision:1,provenanceState:'pending',providerBanActive:false,remainingSessions:2,observedAt:'2026-12-03T00:00:00Z'};
let reconciliationSnapshot={...baselineSnapshot,reason:'private reason',targetId:target,token:'private'};
let reconciliationActive=true,reconciliationSession=true,reconciliationLostAfterRead=false,reconciliationCalls=[],reconciliationReleased=[];
const reconciliationClient={query:async(sql,p)=>{
 reconciliationCalls.push({sql,p});
 if(sql.startsWith('select id from auth.users where')){assert.deepEqual(p,[actor]);return {rows:[{id:actor}]};}
 if(sql.startsWith('select id from auth.sessions where')){assert.deepEqual(p,[sessionId,actor]);return {rows:reconciliationSession?[{id:sessionId}]:[]};}
 if(sql.includes('try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.includes('advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:reconciliationActive,administrator:true}]};
 if(sql.includes('account_access_reconciliation_status')){if(reconciliationLostAfterRead)reconciliationSession=false;return {rows:[{snapshot:reconciliationSnapshot}]};}
 return {command:sql.toUpperCase(),rows:[{}]};
},release:async destroy=>reconciliationReleased.push(destroy)};
const reconciliationService=createReconciliationService({connect:async()=>reconciliationClient,verifyCredential:async t=>{assert.equal(t,apiToken);return {sub:actor,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+3600};},now:()=>clock});
assert.deepEqual(await reconciliationService(apiToken,request.requestId),baselineSnapshot);
assert.deepEqual(reconciliationCalls.find(c=>c.sql.includes('account_access_reconciliation_status')).p,[request.requestId]);
reconciliationSnapshot={status:'not_found',secret:'not exposed'};
assert.deepEqual(await reconciliationService(apiToken,request.requestId),{status:'not_found'});
for(const invalid of [{requestId:target},{remainingSessions:-1},{phase:'invalid'},{status:'complete'},{observedAt:'invalid'},{provenanceState:'unknown'}]){
 reconciliationSnapshot={...baselineSnapshot,...invalid};
 await assert.rejects(reconciliationService(apiToken,request.requestId),/unconfirmed/);
}
reconciliationActive=false;
const beforeDenied=reconciliationCalls.filter(c=>c.sql.includes('account_access_reconciliation_status')).length;
await assert.rejects(reconciliationService(apiToken,request.requestId),/unconfirmed/);
assert.equal(reconciliationCalls.filter(c=>c.sql.includes('account_access_reconciliation_status')).length,beforeDenied);
await assert.rejects(reconciliationService(apiToken,'invalid'),/Invalid request identifier/);
assert.ok(reconciliationReleased.every(x=>x===false));
assert.ok(!reconciliationCalls.some(c=>/\b(update|delete|insert)\b/i.test(c.sql.replace(/\bfor update\b/ig,''))));
reconciliationActive=true;reconciliationSnapshot=baselineSnapshot;reconciliationSession=false;
const statusReads=()=>reconciliationCalls.filter(c=>c.sql.includes('account_access_reconciliation_status')).length;
const readsBefore=statusReads();
await assert.rejects(reconciliationService(apiToken,request.requestId),/unconfirmed/);
assert.equal(statusReads(),readsBefore);
reconciliationSession=true;reconciliationLostAfterRead=true;
const committedBefore=reconciliationCalls.filter(c=>c.sql==='commit').length;
await assert.rejects(reconciliationService(apiToken,request.requestId),/unconfirmed/);
assert.equal(statusReads(),readsBefore+1);
assert.equal(reconciliationCalls.filter(c=>c.sql==='commit').length,committedBefore);
assert.ok(reconciliationReleased.every(x=>x===false));
console.log('PASS strict reconciliation withholds snapshot if live session is absent or lost (mock only)');
console.log('PASS reconciliation service response validation, identity, redaction and read-only contract (mock only)');

const {createReconciliationHandler}=await import('../server/proposals/account-access-reconciliation-http.mjs');
let reconciliationHttpCalls=0, reconciliationHttpAllowed=true, reconciliationHttpSnapshot={...baselineSnapshot,reason:'private'};
const reconciliationHttpConfig={origin:apiOrigin,authorizeRequest:async t=>{assert.equal(t,apiToken);return {actorId:actor,allowed:reconciliationHttpAllowed};},readStatus:async(t,id)=>{assert.equal(t,apiToken);assert.equal(id,request.requestId);reconciliationHttpCalls++;return reconciliationHttpSnapshot;}};
const makeReconciliationRequest=(body=JSON.stringify({requestId:request.requestId}),headers={},method='POST')=>new Request(apiOrigin+'/admin/account-access/status',{method,headers:{origin:apiOrigin,'content-type':'application/json',authorization:'Bearer '+apiToken,...headers},...(method==='POST'?{body}:{})});
assert.equal((await createReconciliationHandler(reconciliationHttpConfig)(makeReconciliationRequest())).status,503);
assert.equal(reconciliationHttpCalls,0);
const reconciliationHttp=createReconciliationHandler({...reconciliationHttpConfig,enabled:true});
let reconciliationHttpResponse=await reconciliationHttp(makeReconciliationRequest());
assert.equal(reconciliationHttpResponse.status,200);
assert.equal(reconciliationHttpResponse.headers.get('cache-control'),'no-store');
assert.deepEqual(await reconciliationHttpResponse.json(),baselineSnapshot);
for(const [req,status] of [
 [makeReconciliationRequest('',{},'GET'),405],
 [makeReconciliationRequest(undefined,{origin:'https://attacker.invalid'}),403],
 [makeReconciliationRequest(undefined,{authorization:'Bearer invalid'}),401],
 [makeReconciliationRequest(undefined,{'content-type':'text/plain'}),415],
 [makeReconciliationRequest('{'),400],
 [makeReconciliationRequest(JSON.stringify({requestId:request.requestId,action:'restore'})),400],
 [makeReconciliationRequest('x'.repeat(1025)),413]
])assert.equal((await reconciliationHttp(req)).status,status);
assert.equal(reconciliationHttpCalls,1);
reconciliationHttpAllowed=false;
assert.equal((await reconciliationHttp(makeReconciliationRequest())).status,429);
reconciliationHttpAllowed=true;reconciliationHttpSnapshot={status:'not_found',private:'hidden'};
reconciliationHttpResponse=await reconciliationHttp(makeReconciliationRequest());
assert.equal(reconciliationHttpResponse.status,404);
assert.deepEqual(await reconciliationHttpResponse.json(),{status:'not_found'});
reconciliationHttpSnapshot={...baselineSnapshot,requestId:target};
assert.equal((await reconciliationHttp(makeReconciliationRequest())).status,503);
console.log('PASS read-only reconciliation HTTP boundary, admission, input limits, privacy and snapshot validation (mock only)');

const {createAccountAccessRecoveryHandlers}=await import('../server/proposals/account-access-recovery-handlers.mjs');
assert.throws(()=>createAccountAccessRecoveryHandlers({}),/dependencies/);
assert.throws(()=>createAccountAccessRecoveryHandlers({enabled:'true'}),/Invalid recovery configuration/);
const disabledRecovery=createAccountAccessRecoveryHandlers({origin:apiOrigin,connect:async()=>assert.fail('Disabled composition connected'),verifyCredential:async()=>assert.fail('Disabled composition verified credential'),admin:{getUserById:async()=>assert.fail('Disabled composition provider read'),updateUserById:async()=>assert.fail('Disabled composition provider write')},authorizeBanOwnership:async()=>assert.fail('Disabled composition ownership')});
assert.equal((await disabledRecovery.reconciliation(makeReconciliationRequest())).status,503);
assert.equal((await disabledRecovery.mutation(makeApiRequest())).status,503);
console.log('PASS inactive account access recovery composition default denial (mock only)');
