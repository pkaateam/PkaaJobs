import assert from 'node:assert/strict';
import {createTelegramAccountAuthContext as create} from '../server/proposals/telegram-account-auth-context.mjs';
const now=1796256000000,ownerId='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const token='synthetic.fixture.signature';
const claims={sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:now/1000+3600};
const evidence={ownerId,sessionId,role:'candidate',active:true,reauthenticationVerified:true,reauthenticatedAt:now-1000};
const opts={enabled:true,now:()=>now,verifyCredential:async t=>{assert.equal(t,token);return claims;},readRoles:async()=>({ownerId,roles:['candidate']}),readSessionEvidence:async scope=>{assert.deepEqual(scope,{credential:token,ownerId,sessionId,role:'candidate'});return evidence;}};
const reject=async patch=>assert.rejects(()=>create({...opts,...patch})(token),/Telegram account authorization unavailable/);
const result=await create(opts)(token);
assert.deepEqual(result,{userId:ownerId,sessionId,role:'candidate',verified:true,active:true,reauthenticated:true});assert.ok(Object.isFrozen(result));
await reject({enabled:false});await reject({readSessionEvidence:null});
for(const patch of [{active:false},{reauthenticationVerified:false},{reauthenticatedAt:now-300001},{reauthenticatedAt:now+1},{reauthenticatedAt:null},{sessionId:other},{ownerId:other},{role:'employer'}])await reject({readSessionEvidence:async()=>({...evidence,...patch})});
for(const roles of [['admin'],['candidate','employer'],[]])await reject({readRoles:async()=>({ownerId,roles})});
await reject({verifyCredential:async()=>({...claims,exp:now/1000})});
await reject({verifyCredential:async()=>({...claims,is_anonymous:true})});
let calls=0;await reject({verifyCredential:async()=>++calls>2?{...claims,session_id:other}:claims});
let reads=0;await reject({readRoles:async()=>({ownerId,roles:[++reads===1?'candidate':'employer']})});
await reject({readSessionEvidence:async()=>{throw Error('private fixture detail');}});
const employer=await create({...opts,readRoles:async()=>({ownerId,roles:['employer']}),readSessionEvidence:async()=>({...evidence,role:'employer'})})(token);
assert.equal(employer.role,'employer');
console.log('PASS Telegram account authorization synthetic reauthentication and session boundaries');


import {telegramOperationDigest as digest} from '../server/proposals/telegram-operation-digest.mjs';
{
 const scope={userId:ownerId,sessionId,role:'candidate'};
 const unlink={...scope,operation:'unlink'};
 const link={...scope,operation:'link',telegramUserId:'9007199254740991',replayKey:'a'.repeat(64),authDate:1796256000};
 const preferences={...scope,operation:'preferences',enabled:false,locale:'km'};
 // Independent SHA-256 vectors for the exact v1 newline-framed UTF-8 format.
 assert.equal(digest(unlink),'051ef97048a9b14d3a3635cf4383e7dd25f6d8143d95002dfeb39c280a8aeafa');
 assert.equal(digest(link),'be8d470a05d4af3d1c033996e0f004e68f9da5692dc2710bac3cac7a97c6da9a');
 assert.equal(digest(preferences),'1af67c9f36cc4ec79fc755440ab36bd9f108c159697b0263773d6d50567dbae0');
 assert.equal(digest(Object.fromEntries(Object.entries(link).reverse())),digest(link));
 for(const patch of [{userId:other},{sessionId:other},{role:'employer'},{telegramUserId:'1'},{replayKey:'b'.repeat(64)},{authDate:0}])assert.notEqual(digest({...link,...patch}),digest(link));
 for(const patch of [{enabled:true},{locale:'zh'}])assert.notEqual(digest({...preferences,...patch}),digest(preferences));
 assert.equal(new Set([digest(unlink),digest(link),digest(preferences)]).size,3);
 for(const input of [null,[],{...unlink,role:'admin'},{...unlink,operation:'link'},{...unlink,enabled:false},{...unlink,extra:undefined},{...unlink,[Symbol('extra')]:true},{...link,telegramUserId:'9007199254740992'},{...link,telegramUserId:'01'},{...link,telegramUserId:1},{...link,replayKey:'A'.repeat(64)},{...link,authDate:-1},{...link,authDate:1.5},{...link,authDate:1000000000000},{...preferences,enabled:'false'},{...preferences,locale:'en\nkm'}])assert.throws(()=>digest(input));
}
console.log('PASS Telegram account operation digest fixed vectors, identity binding and strict argument boundaries');


import {createTelegramProofIssuer} from '../server/proposals/telegram-proof-issuer.mjs';
{
 const confirmationId='00000000-0000-4000-8000-000000000010',eventId='00000000-0000-4000-8000-000000000011';
 const scope={userId:ownerId,sessionId,role:'candidate',operation:'preferences'};
 const operationDigest=digest({...scope,enabled:true,locale:'km'});
 const bound={...scope,operationDigest};
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const confirmation={...bound,confirmationId,confirmed:true,revoked:false,consumed:false};
 const provider={...bound,eventId,verified:true,revoked:false,consumed:false,source:'provider-reauthentication',reauthenticatedAt:now-1000};
 const input={credential:token,operation:'preferences',confirmationId,enabled:true,locale:'km'};
 let calls=0;
 const used=new Set();
 const settings={enabled:true,now:()=>now,verifySession:async c=>{assert.equal(c,token);return actor;},readConfirmation:async v=>{assert.deepEqual(v,{...bound,confirmationId});return confirmation;},readProviderEvidence:async v=>{assert.deepEqual(v,{...bound,credential:token});return provider;},store:{issueAtomic:async v=>{
  calls++;assert.ok(Object.isFrozen(v));assert.match(v.proofId,/^[0-9a-f-]{36}$/);
  assert.deepEqual({...v,proofId:null},{...bound,proofId:null,confirmationId,eventId,reauthenticatedAt:now-1000,issuedAt:now,expiresAt:now+299000});
  if(used.has(v.eventId)||used.has(v.confirmationId))return {status:'denied'};
  used.add(v.eventId);used.add(v.confirmationId);return {status:'issued',proofId:v.proofId,expiresAt:now+60000};
 }}};
 const run=(patch={},request=input)=>createTelegramProofIssuer({...settings,...patch})(request);
 assert.deepEqual(await run({enabled:false}),{status:'unavailable'});
 assert.deepEqual(await run({store:null}),{status:'unavailable'});
 for(const request of [{...input,confirmation:true},{...input,locale:'zh'},{...input,enabled:'true'},{...input,operation:'unlink'},{...input,confirmationId:'invalid'}])assert.deepEqual(await run({},request),{status:'denied'});
 for(const patch of [{confirmed:false},{revoked:true},{consumed:true},{operationDigest:'b'.repeat(64)},{confirmationId:other}])assert.deepEqual(await run({readConfirmation:async()=>({...confirmation,...patch})}),{status:'denied'});
 for(const patch of [{verified:false},{revoked:true},{consumed:true},{source:'token-refresh'},{eventId:'invalid'},{reauthenticatedAt:now-300000},{reauthenticatedAt:now+1},{sessionId:other}])assert.deepEqual(await run({readProviderEvidence:async()=>({...provider,...patch})}),{status:'denied'});
 let reads=0;
 assert.deepEqual(await run({verifySession:async()=>++reads===1?actor:{...actor,sessionId:other}}),{status:'denied'});
 let ticks=0;
 assert.deepEqual(await run({now:()=>++ticks===1?now:now+299000}),{status:'denied'});
 assert.equal(calls,0);
 const issued=await run();assert.equal(issued.status,'issued');assert.equal(issued.expiresAt,now+60000);assert.deepEqual(Object.keys(issued).sort(),['expiresAt','proofId','status']);
 assert.deepEqual(await run(),{status:'denied'});assert.equal(calls,2);
 for(const store of [{issueAtomic:async()=>{throw Error('private storage detail');}},{issueAtomic:async()=>({status:'issued',proofId:other})},{issueAtomic:async()=>({status:'uncertain'})}])assert.deepEqual(await run({store}),{status:'denied'});

 for(const expiry of [undefined,null,'1796256060000',NaN,Infinity,now,now-1,now+299001,now+1.5]){
  assert.deepEqual(await run({store:{issueAtomic:async v=>({status:'issued',proofId:v.proofId,expiresAt:expiry})}}),{status:'denied'});
 }
 const databaseExpiry=now+5000;
 let responseTicks=0;
 assert.deepEqual(await run({now:()=>++responseTicks<=2?now:databaseExpiry,store:{issueAtomic:async v=>({status:'issued',proofId:v.proofId,expiresAt:databaseExpiry})}}),{status:'denied'});
 responseTicks=0;
 assert.deepEqual(await run({now:()=>++responseTicks<=2?now:now-1,store:{issueAtomic:async v=>({status:'issued',proofId:v.proofId,expiresAt:databaseExpiry})}}),{status:'denied'});
 const atCap=await run({store:{issueAtomic:async v=>({status:'issued',proofId:v.proofId,expiresAt:now+299000,private:'hidden'})}});
 assert.equal(atCap.expiresAt,now+299000);assert.deepEqual(Object.keys(atCap).sort(),['expiresAt','proofId','status']);

}
console.log('PASS Telegram proof issuer: exact confirmation and provider evidence, expiry, identity recheck, synthetic replay denial and ambiguous persistence');


import {guardTelegramAccountConnection} from '../server/proposals/telegram-account-connection-guard.mjs';
{
 const expectedLogin='pkaa_fixture_telegram_account_login';
 const identity={capability:'pkaa_telegram_account',login:expectedLogin,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit']){
  identity['capability_'+flag]=false;identity['login_'+flag]=false;
 }
 let checkouts=0,discarded=0,queries=0;
 const connect=async(rows=[identity])=>{
  checkouts++;
  return {query:async q=>{queries++;assert.match(q,/current_user/);assert.match(q,/session_user/);assert.match(q,/request.jwt.claims/);return {rows};},release:async discard=>{assert.equal(discard,true);discarded++;}};
 };
 const guard=(rows,patch={})=>guardTelegramAccountConnection({enabled:true,expectedLogin,connect:()=>connect(rows),...patch});
 await assert.rejects(guard([identity],{enabled:false}),/Telegram account connection unavailable/);
 await assert.rejects(guard([identity],{expectedLogin:'pkaa_telegram_account'}),/Telegram account connection unavailable/);
 assert.equal(checkouts,0);
 const accepted=await guard([identity])();assert.equal(typeof accepted.query,'function');assert.equal(discarded,0);
 const invalid=[[],[identity,identity],...[{capability:'pkaa_tg_account_owner'},{capability:'pkaa_telegram_founder_bot'},{login:'unexpected_login'},{capability_login:true},{login_enabled:false},{member:false},{extra_login_memberships:true},{extra_capability_memberships:true},{database_owner:true},{clean_context:false},{clean_context:undefined}].map(p=>[{...identity,...p}])];
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])invalid.push([{...identity,[prefix+flag]:true}]);
 for(const rows of invalid)await assert.rejects(guard(rows),/Telegram account connection unavailable/);
 assert.equal(discarded,invalid.length);assert.equal(queries,invalid.length+1);
 let released=false;
 await assert.rejects(guard([], {connect:async()=>({query:async()=>{throw Error('private database error');},release:async discard=>{released=discard;}})}),/Telegram account connection unavailable/);
 assert.equal(released,true);
 await assert.rejects(guard([],{connect:async()=>{throw Error('private checkout error');}}),/Telegram account connection unavailable/);
}
console.log('PASS Telegram account connection guard: exact login and capability, clean context, elevated-role denial and discard on failure');

import {createTelegramAccountTransactionStore} from '../server/proposals/telegram-account-transaction-store.mjs';
{
 const expectedLogin='pkaa_fixture_telegram_account_login';
 const identity={capability:'pkaa_telegram_account',login:expectedLogin,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit']){
  identity['capability_'+flag]=false;identity['login_'+flag]=false;
 }
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const request={credential:token,proofId:other,operation:'unlink'};
 for(const scenario of [
  {accepted:true,expected:'unlinked',commit:'ok',discard:false},
  {accepted:false,expected:'denied',commit:'ok',discard:false},
  {accepted:true,expected:'uncertain',commit:'throw',discard:true},
  {accepted:true,expected:'uncertain',commit:'throw',releaseFails:true,discard:true},
  {accepted:true,expected:'uncertain',commit:'invalid',releaseFails:true,discard:true},
  {accepted:true,expected:'uncertain',commit:'ok',releaseFails:true,discard:false},
  {accepted:true,expected:'denied',mutationFails:true,releaseFails:true,discard:true}
 ]){
  let mutations=0,commits=0,rollbacks=0,checkouts=0;
  const releases=[];
  const store=createTelegramAccountTransactionStore({enabled:true,expectedLogin,verifySession:async()=>actor,now:()=>now,connect:async()=>{
   checkouts++;
   return {query:async(q,params)=>{
    if(q.includes('current_user'))return {rows:[identity]};
    if(q.startsWith('select private.telegram_unlink_account_with_proof')){
     mutations++;assert.deepEqual(params,[other,sessionId,'candidate']);
     if(scenario.mutationFails)throw Error('synthetic mutation failure');
     return {rows:[{accepted:scenario.accepted}]};
    }
    if(q==='commit'){
     commits++;
     if(scenario.commit==='throw')throw Error('synthetic lost commit acknowledgment');
     return {command:scenario.commit==='invalid'?'ROLLBACK':'COMMIT'};
    }
    if(q==='rollback')rollbacks++;
    return {rows:[]};
   },release:async discard=>{releases.push(discard);if(scenario.releaseFails)throw Error('synthetic connection disposal failure');}};
  }});
  assert.deepEqual(await store(request),{status:scenario.expected});
  assert.equal(checkouts,1);assert.equal(mutations,1);
  assert.equal(commits,scenario.mutationFails?0:1);
  assert.equal(rollbacks,scenario.mutationFails||scenario.commit!=='ok'?1:0);
  assert.deepEqual(releases,[scenario.discard]);
 }
}
console.log('PASS Telegram account transaction commit uncertainty survives connection disposal failure without retry');
