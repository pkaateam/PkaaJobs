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
    if(q.startsWith('select private.telegram_execute_foundation_unlink')){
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

{
 const expectedLogin='pkaa_fixture_telegram_account_login';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_account',login:expectedLogin,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 const request={credential:token,proofId:other,operation:'preferences',enabled:true,locale:'km'};
 async function exercise({input=request,enabled=true,accepted=true,malformed=false,changedAt=0,wrongRole=false,mutateInput=false}={}){
  const log=[],releases=[];let checks=0,checkouts=0;
  const store=createTelegramAccountTransactionStore({enabled,expectedLogin,now:()=>now,verifySession:async c=>{assert.equal(c,token);if(mutateInput&&checks===0){input.enabled=false;input.locale='zh';}return ++checks===changedAt?{...actor,sessionId:other}:actor;},connect:async()=>{
   checkouts++;
   return {query:async(q,args)=>{
    log.push({q,args});
    if(q.includes('current_user'))return {rows:[wrongRole?{...identity,capability:'pkaa_tg_account_owner'}:identity]};
    if(q.startsWith('select private.telegram_execute_foundation_'))return {rows:malformed?[]:[{accepted}]};
    if(q==='commit')return {command:'COMMIT'};
    return {rows:[]};
   },release:async discard=>{releases.push(discard);}};
  }});
  return {result:await store(input),log,releases,checks,checkouts};
 }
 const ok=await exercise();
 assert.deepEqual(ok.result,{status:'updated'});assert.equal(ok.checks,3);assert.deepEqual(ok.releases,[false]);
 const mutation=ok.log.filter(v=>v.q.startsWith('select private.telegram_execute_foundation_'));assert.equal(mutation.length,1);
 assert.equal(mutation[0].q,'select private.telegram_execute_foundation_preferences($1::uuid,$2::uuid,$3::text,$4::boolean,$5::text) as accepted');
 assert.deepEqual(mutation[0].args,[other,sessionId,'candidate',true,'km']);
 const claims=ok.log.find(v=>v.q.includes('set_config'));assert.deepEqual(JSON.parse(claims.args[0]),{sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false});
 assert.equal(ok.log.at(-1).q,'commit');assert.ok(!JSON.stringify(ok.log).includes(token));
 const mutable={...request};
 const snapshotted=await exercise({input:mutable,mutateInput:true});
 assert.deepEqual(snapshotted.result,{status:'updated'});
 assert.equal(mutable.locale,'zh');
 assert.deepEqual(snapshotted.log.filter(v=>v.q.startsWith('select private.telegram_execute_foundation_')).map(v=>v.args),[[other,sessionId,'candidate',true,'km']],'Mutable request must not substitute consent after verification begins');
 for(const input of [{...request,role:'admin'},{...request,enabled:'true'},{...request,locale:'invalid'},{...request,proofId:'invalid'},{credential:token,proofId:other,operation:'link',initData:'invalid'}]){
  const invalid=await exercise({input});assert.deepEqual(invalid.result,{status:'denied'});assert.equal(invalid.checkouts,0);
 }
 const disabled=await exercise({enabled:false});assert.deepEqual(disabled.result,{status:'unavailable'});assert.equal(disabled.checkouts,0);
 const elevated=await exercise({wrongRole:true});assert.deepEqual(elevated.result,{status:'denied'});assert.deepEqual(elevated.releases,[true]);assert.equal(elevated.log.length,1);
 for(const scenario of [{malformed:true},{changedAt:2},{changedAt:3}]){
  const r=await exercise(scenario);assert.deepEqual(r.result,{status:'denied'});assert.deepEqual(r.releases,[true]);assert.equal(r.log.at(-1).q,'rollback');assert.equal(r.log.some(v=>v.q==='commit'),false);
  assert.equal(r.log.filter(v=>v.q.startsWith('select private.telegram_execute_foundation_')).length,scenario.changedAt===2?0:1);
 }
}
console.log('PASS Telegram preference transaction scope: verified local claims, parameter binding, malformed response rejection and session-change rollback');


import {createHmac as fixtureHmac} from 'node:crypto';
{
 const expectedLogin='pkaa_fixture_telegram_account_login';
 const botToken='synthetic-fixture-bot-token-not-live';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_account',login:expectedLogin,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 function signed({date=now/1000,user={id:123456789,language_code:'km'},secret=botToken}={}){
  const fields=new URLSearchParams({auth_date:String(date),user:JSON.stringify(user)});
  const key=fixtureHmac('sha256','WebAppData').update(secret).digest();
  const hash=fixtureHmac('sha256',key).update('auth_date='+fields.get('auth_date')+'\nuser='+fields.get('user')).digest('hex');
  fields.set('hash',hash);
  return {raw:fields.toString(),hash,date};
 }
 const good=signed();
 async function exercise(raw,sessionActor=actor,mutateInput=false){
  const input={credential:token,proofId:other,operation:'link',initData:raw};
  let checkouts=0;const mutations=[],releases=[];
  const store=createTelegramAccountTransactionStore({enabled:true,expectedLogin,userBotToken:botToken,now:()=>now,verifySession:async()=>{if(mutateInput)input.initData=signed({user:{id:987654321}}).raw;return sessionActor;},connect:async()=>{
   checkouts++;
   return {query:async(q,args)=>{
    if(q.includes('current_user'))return {rows:[identity]};
    if(q.startsWith('select private.telegram_execute_foundation_')){mutations.push({q,args});return {rows:[{accepted:true}]};}
    if(q==='commit')return {command:'COMMIT'};
    return {rows:[]};
   },release:async discard=>{releases.push(discard);}};
  }});
  return {result:await store(input),checkouts,mutations,releases};
 }
 const success=await exercise(good.raw);
 assert.deepEqual(success.result,{status:'linked'});assert.equal(success.checkouts,1);assert.deepEqual(success.releases,[false]);
 assert.deepEqual(success.mutations,[{q:'select private.telegram_execute_foundation_link($1::uuid,$2::uuid,$3::text,$4::bigint,$5::text,$6::bigint) as accepted',args:[other,sessionId,'candidate','123456789',good.hash,good.date]}]);
 const mutableLink=await exercise(good.raw,actor,true);
 assert.deepEqual(mutableLink.result,{status:'linked'});
 assert.deepEqual(mutableLink.mutations,success.mutations,'Signed link request must remain bound to its original identity during session verification');
 const employerLink=await exercise(good.raw,{...actor,role:'employer'});
 assert.deepEqual(employerLink.result,{status:'linked'});assert.equal(employerLink.checkouts,1);assert.deepEqual(employerLink.releases,[false]);
 assert.deepEqual(employerLink.mutations,[{q:success.mutations[0].q,args:[other,sessionId,'employer','123456789',good.hash,good.date]}]);
 for(const invalidActor of [null,{...actor,role:'admin'},{...actor,active:false},{...actor,verified:false},{...actor,sessionId:'invalid'},{...actor,userId:'invalid'}]){
  const rejected=await exercise(good.raw,invalidActor);assert.deepEqual(rejected.result,{status:'denied'});assert.equal(rejected.checkouts,0);assert.deepEqual(rejected.mutations,[]);assert.deepEqual(rejected.releases,[]);
 }
 for(const date of [now/1000-300,now/1000+30]){
  const boundary=signed({date});const linked=await exercise(boundary.raw);
  assert.deepEqual(linked.result,{status:'linked'});assert.equal(linked.checkouts,1);assert.equal(linked.mutations.length,1);assert.deepEqual(linked.mutations[0].args,[other,sessionId,'candidate','123456789',boundary.hash,date]);
 }
 const tampered=new URLSearchParams(good.raw);tampered.set('user',JSON.stringify({id:987654321}));
 for(const raw of [tampered.toString(),signed({secret:'synthetic-wrong-bot-token'}).raw,signed({date:now/1000-301}).raw,signed({date:now/1000+31}).raw,signed({user:{id:123456789,is_bot:true}}).raw,good.raw+'&auth_date='+good.date]){
  const rejected=await exercise(raw);
  assert.deepEqual(rejected.result,{status:'denied'});assert.equal(rejected.checkouts,0);assert.deepEqual(rejected.mutations,[]);assert.deepEqual(rejected.releases,[]);
 }
}
console.log('PASS Telegram link transaction signed identity, exact proof-bound parameters and invalid identity rejection before checkout');


import {createTelegramProofIssuanceStore} from '../server/proposals/telegram-proof-issuance-store.mjs';
{
 const expectedLogin='pkaa_fixture_telegram_issuer_login';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_proof_issuer',login:expectedLogin,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 const input={userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),proofId:other,confirmationId:'00000000-0000-4000-8000-000000000030',eventId:'00000000-0000-4000-8000-000000000031',reauthenticatedAt:now-1000,issuedAt:now,expiresAt:now+299000};
 async function exercise({value=input,credential=token,enabled=true,receipt={status:'issued',proofId:other,expiresAt:now+60000},changedAt=0,wrongRole=false,commitFails=false,releaseFails=false}={}){
  const log=[],releases=[];let checks=0,checkouts=0;
  const store=createTelegramProofIssuanceStore({enabled,expectedLogin,now:()=>now,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},connect:async()=>{
   checkouts++;return {query:async(q,args)=>{
    log.push({q,args});
    if(q.includes('current_user'))return {rows:[wrongRole?{...identity,capability:'pkaa_telegram_account'}:identity]};
    if(q.includes('telegram_issue_reauthentication_proof'))return {rows:[{receipt}]};
    if(q==='commit'){if(commitFails)throw Error('private commit error');return {command:'COMMIT'};}
    return {rows:[]};
   },release:async discard=>{releases.push(discard);if(releaseFails)throw Error('private release error');}};
  }});
  return {result:await store.issueAtomic(value,credential),log,releases,checks,checkouts};
 }
 const ok=await exercise();assert.deepEqual(ok.result,{status:'issued',proofId:other,expiresAt:now+60000});assert.equal(ok.checks,3);assert.deepEqual(ok.releases,[false]);
 const query=ok.log.find(x=>x.q.includes('telegram_issue_reauthentication_proof'));
 assert.deepEqual(query.args,[other,sessionId,'candidate','unlink',input.operationDigest,input.eventId,input.confirmationId]);
 assert.ok(!JSON.stringify(ok.log).includes(token));
 assert.equal(ok.log.at(-1).q,'commit');
 const businessDenial=await exercise({receipt:{status:'denied'}});assert.deepEqual(businessDenial.result,{status:'denied'});assert.equal(businessDenial.log.at(-1).q,'commit');
 for(const value of [{...input,extra:true},{...input,role:'admin'},{...input,expiresAt:now+299001},{...input,operationDigest:'invalid'}]){
  const r=await exercise({value});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.checkouts,0);
 }
 const noCredential=await exercise({credential:null});assert.equal(noCredential.checkouts,0);assert.deepEqual(noCredential.result,{status:'denied'});
 const disabled=await exercise({enabled:false});assert.equal(disabled.checkouts,0);assert.deepEqual(disabled.result,{status:'unavailable'});
 const wrong=await exercise({wrongRole:true});assert.deepEqual(wrong.result,{status:'denied'});assert.deepEqual(wrong.releases,[true]);assert.equal(wrong.log.length,1);
 for(const receipt of [null,{status:'issued',proofId:other,expiresAt:now},{status:'issued',proofId:other,expiresAt:now+299001},{status:'issued',proofId:ownerId,expiresAt:now+60000}]){
  const r=await exercise({receipt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');
 }
 for(const changedAt of [2,3]){const r=await exercise({changedAt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');assert.ok(!r.log.some(x=>x.q==='commit'));}
 for(const scenario of [{commitFails:true},{commitFails:true,releaseFails:true},{releaseFails:true}]){
  const r=await exercise(scenario);assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.log.filter(x=>x.q.includes('telegram_issue_reauthentication_proof')).length,1);assert.equal(r.log.filter(x=>x.q==='commit').length,1);
 }
}
console.log('PASS Telegram dedicated proof issuance store: scoped credentials, authoritative receipt, rollback, role isolation and no automatic retry');


import {createTelegramProviderEvidenceAdapter} from '../server/proposals/telegram-provider-evidence-adapter.mjs';
{
 const eventReference='00000000-0000-4000-8000-000000000041',eventId='00000000-0000-4000-8000-000000000042';
 const scope={userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'})};
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const event={...scope,eventReference,eventId,verified:true,completed:true,revoked:false,source:'provider-reauthentication',reauthenticatedAt:now-1000};
 const request={credential:token,eventReference,operation:scope.operation,operationDigest:scope.operationDigest};
 let writes=0;
 const settings={enabled:true,now:()=>now,verifySession:async c=>{assert.equal(c,token);return actor;},verifyProviderEvent:async (v,c)=>{assert.equal(c,token);assert.deepEqual(v,{...scope,eventReference});return event;},recordEvidence:async (v,c)=>{
  writes++;assert.equal(c,token);assert.deepEqual(v,{...scope,eventId,reauthenticatedAt:now-1000});assert.ok(Object.isFrozen(v));return {status:writes===1?'recorded':'denied',eventId};
 }};
 const run=(patch={},input=request)=>createTelegramProviderEvidenceAdapter({...settings,...patch})(input);
 assert.deepEqual(await run({enabled:false}),{status:'unavailable'});
 assert.deepEqual(await run({verifyProviderEvent:null}),{status:'unavailable'});
 for(const input of [{...request,verified:true},{...request,eventReference:'invalid'},{...request,operation:'admin'},{...request,operationDigest:'invalid'}])assert.deepEqual(await run({},input),{status:'denied'});
 for(const patch of [{verified:false},{completed:false},{revoked:true},{source:'token-refresh'},{source:'jwt-iat'},{eventId:null},{eventReference:other},{userId:other},{sessionId:other},{role:'employer'},{operation:'link'},{operationDigest:'d'.repeat(64)},{reauthenticatedAt:now-300000},{reauthenticatedAt:now+1}])assert.deepEqual(await run({verifyProviderEvent:async()=>({...event,...patch})}),{status:'denied'});
 let reads=0;assert.deepEqual(await run({verifySession:async()=>++reads===1?actor:{...actor,sessionId:other}}),{status:'denied'});
 let ticks=0;assert.deepEqual(await run({now:()=>++ticks===1?now:now+299000}),{status:'denied'});
 assert.equal(writes,0);
 assert.deepEqual(await run(),{status:'recorded'});assert.deepEqual(await run(),{status:'denied'});assert.equal(writes,2);
 for(const recordEvidence of [async()=>({status:'uncertain',eventId}),async()=>({status:'recorded',eventId:other}),async()=>{throw Error('private provider error');}])assert.deepEqual(await run({recordEvidence}),{status:'denied'});
}
console.log('PASS Telegram provider evidence boundary: genuine event source, exact scope, freshness, session recheck and confirmed persistence');


import {createTelegramConfirmationChallenge} from '../server/proposals/telegram-confirmation-challenge.mjs';
{
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const approvalReference='00000000-0000-4000-8000-000000000051';
 const request={credential:token,operation:'preferences',enabled:true,locale:'km'};
 const scope={userId:ownerId,sessionId,role:'candidate',operation:'preferences'};
 const operationDigest=digest({...scope,enabled:true,locale:'km'});
 const challenges=new Map(),usedApprovals=new Set();
 const store={
  createAtomic:async(v,c)=>{assert.equal(c,token);assert.ok(Object.isFrozen(v));challenges.set(v.challengeId,v);return {status:'created',challengeId:v.challengeId,expiresAt:v.expiresAt};},
  confirmAtomic:async(v,c)=>{assert.equal(c,token);const row=challenges.get(v.challengeId);
   if(!row||row.expiresAt<=now||v.approvedAt<row.issuedAt||usedApprovals.has(v.approvalReference)||!['userId','sessionId','role','operation','operationDigest'].every(k=>row[k]===v[k]))return {status:'denied'};
   challenges.delete(v.challengeId);usedApprovals.add(v.approvalReference);
   return {status:'confirmed',challengeId:v.challengeId,confirmationId:other,expiresAt:now+60000};
  }
 };
 let approvalPatch={};
 const settings={enabled:true,now:()=>now,verifySession:async c=>{assert.equal(c,token);return actor;},verifyApproval:async(v,c)=>{assert.equal(c,token);return {...v,verified:true,approved:true,revoked:false,source:'explicit-operation-confirmation',approvedAt:now,...approvalPatch};},store};
 const flow=createTelegramConfirmationChallenge(settings);
 const issued=await flow.prepare(request);
 assert.equal(issued.status,'challenge');assert.deepEqual(issued.details,{operation:'preferences',enabled:true,locale:'km'});assert.equal(issued.expiresAt,now+300000);
 assert.equal(challenges.get(issued.challengeId).operationDigest,operationDigest);
 const confirm={...request,challengeId:issued.challengeId,approvalReference};
 for(const invalid of [{...confirm,approved:true},{...confirm,operationDigest},{...confirm,locale:'zh'},{...confirm,enabled:false},{...confirm,challengeId:other}])assert.deepEqual(await flow.confirm(invalid),{status:'denied'});
 for(const patch of [{verified:false},{approved:false},{revoked:true},{source:'browser-boolean'},{operationDigest:'d'.repeat(64)},{sessionId:other},{approvalReference:other},{approvedAt:now-300000},{approvedAt:now+1}]){
  approvalPatch=patch;assert.deepEqual(await flow.confirm(confirm),{status:'denied'});
 }
 approvalPatch={};
 assert.deepEqual(await flow.confirm(confirm),{status:'confirmed',confirmationId:other,expiresAt:now+60000});
 assert.deepEqual(await flow.confirm(confirm),{status:'denied'});
 const second=await flow.prepare(request);assert.deepEqual(await flow.confirm({...confirm,challengeId:second.challengeId}),{status:'denied'});
 assert.deepEqual(await createTelegramConfirmationChallenge({...settings,enabled:false}).prepare(request),{status:'unavailable'});
 assert.deepEqual(await flow.prepare({...request,enabled:'true'}),{status:'denied'});
 assert.deepEqual(await flow.prepare({credential:token,operation:'link',initData:'invalid'}),{status:'denied'});
 let checks=0;
 const changing=createTelegramConfirmationChallenge({...settings,verifySession:async()=>++checks===1?actor:{...actor,sessionId:other}});
 assert.deepEqual(await changing.prepare(request),{status:'denied'});
 const uncertain=createTelegramConfirmationChallenge({...settings,store:{...store,createAtomic:async()=>({status:'uncertain'})}});
 assert.deepEqual(await uncertain.prepare(request),{status:'uncertain'});
 // An ambiguous confirmation commit must propagate uncertainty, never denial
 // or success, and must not retry the atomic write.
 let uncertainConfirmationCalls=0;
 const uncertainConfirmation=createTelegramConfirmationChallenge({...settings,store:{...store,confirmAtomic:async(v,c)=>{
  uncertainConfirmationCalls++;assert.equal(c,token);assert.equal(v.challengeId,second.challengeId);assert.equal(v.operationDigest,operationDigest);
  return {status:'uncertain'};
 }}});
 assert.deepEqual(await uncertainConfirmation.confirm({...confirm,challengeId:second.challengeId}),{status:'uncertain'});
 assert.equal(uncertainConfirmationCalls,1);
 // A mutable verifier result must not change the approved timestamp while
 // the independently verified session is checked again.
 let mutableApproval,sessionChecks=0,confirmationWrites=0;
 const snapshotFlow=createTelegramConfirmationChallenge({...settings,
  verifyApproval:async v=>(mutableApproval={...v,verified:true,approved:true,revoked:false,source:'explicit-operation-confirmation',approvedAt:now}),
  verifySession:async()=>{if(++sessionChecks===2)mutableApproval.approvedAt=now+1;return actor;},
  store:{...store,confirmAtomic:async v=>{confirmationWrites++;assert.equal(v.approvedAt,now);return {status:'confirmed',challengeId:v.challengeId,confirmationId:other,expiresAt:now+60000};}}
 });
 assert.deepEqual(await snapshotFlow.confirm({...confirm,challengeId:second.challengeId}),{status:'confirmed',confirmationId:other,expiresAt:now+60000});
 assert.equal(confirmationWrites,1);
}
console.log('PASS Telegram confirmation challenge: exact operation binding, explicit approval provenance, replay rejection and session recheck');


import {createTelegramConfirmationChallengeStore} from '../server/proposals/telegram-confirmation-challenge-store.mjs';
{
 const expectedLogin='pkaa_fixture_telegram_challenge_login';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_confirmation_challenge',login:expectedLogin,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 const scope={userId:ownerId,sessionId,role:'candidate',operation:'unlink',challengeId:other,operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'})};
 const prepare={...scope,issuedAt:now-1000,expiresAt:now+299000};
 const confirm={...scope,approvalReference:'00000000-0000-4000-8000-000000000061',approvedAt:now-1000};
 async function exercise({kind='prepare',input,receipt,changedAt=0,wrongRole=false,commitFails=false,releaseFails=false,enabled=true,clock=()=>now}={}){
  const log=[],releases=[];let checks=0,checkouts=0;
  const store=createTelegramConfirmationChallengeStore({enabled,expectedLogin,now:clock,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},connect:async()=>{
   checkouts++;return {query:async(q,args)=>{
    log.push({q,args});
    if(q.includes('current_user'))return {rows:[wrongRole?{...identity,capability:'pkaa_telegram_account'}:identity]};
    if(q.includes('private.telegram_'))return {rows:[{receipt:receipt===undefined?{status:kind==='prepare'?'created':'confirmed',challengeId:other,...(kind==='prepare'?{}:{confirmationId:other}),expiresAt:now+60000}:receipt}]};
    if(q==='commit'){if(commitFails)throw Error('private commit error');return {command:'COMMIT'};}
    return {rows:[]};
   },release:async discard=>{releases.push(discard);if(releaseFails)throw Error('private release error');}};
  }});
  return {result:await (kind==='prepare'?store.createAtomic:store.confirmAtomic)(input??(kind==='prepare'?prepare:confirm),token),log,releases,checks,checkouts};
 }
 for(const kind of ['prepare','confirm']){
  const ok=await exercise({kind});assert.deepEqual(ok.result,{status:kind==='prepare'?'created':'confirmed',challengeId:other,...(kind==='prepare'?{}:{confirmationId:other}),expiresAt:now+60000});
  assert.equal(ok.checks,3);assert.deepEqual(ok.releases,[false]);assert.equal(ok.log.at(-1).q,'commit');
  assert.ok(!JSON.stringify(ok.log).includes(token));
  const query=ok.log.find(x=>x.q.includes('private.telegram_'));
  assert.match(query.q,kind==='prepare'?/telegram_prepare_account_confirmation/:/telegram_consume_account_confirmation/);
  assert.deepEqual(query.args,[other,sessionId,'candidate','unlink',scope.operationDigest,...(kind==='prepare'?[new Date(prepare.issuedAt).toISOString(),new Date(prepare.expiresAt).toISOString()]:[confirm.approvalReference,new Date(confirm.approvedAt).toISOString()])]);
  const denied=await exercise({kind,receipt:{status:'denied'}});assert.deepEqual(denied.result,{status:'denied'});assert.equal(denied.log.at(-1).q,'commit');
  for(const changedAt of [2,3]){const r=await exercise({kind,changedAt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');assert.ok(!r.log.some(x=>x.q==='commit'));}
  for(const options of [{commitFails:true},{commitFails:true,releaseFails:true},{releaseFails:true}]){
   const r=await exercise({kind,...options});assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.log.filter(x=>x.q.includes('private.telegram_')).length,1);assert.equal(r.log.filter(x=>x.q==='commit').length,1);
  }
  for(const receipt of [null,{status:kind==='prepare'?'created':'confirmed',challengeId:ownerId,confirmationId:other,expiresAt:now+60000},{status:kind==='prepare'?'created':'confirmed',challengeId:other,confirmationId:ownerId,expiresAt:now+300000}]){
   const r=await exercise({kind,receipt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');
  }
 }
 const wrong=await exercise({wrongRole:true});assert.deepEqual(wrong.result,{status:'denied'});assert.deepEqual(wrong.releases,[true]);assert.equal(wrong.log.length,1);
 for(const input of [{...prepare,extra:true},{...prepare,role:'admin'},{...prepare,expiresAt:now+300000},{...prepare,issuedAt:now+1},{...prepare,operationDigest:'invalid'}]){
  const r=await exercise({input});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.checkouts,0);
 }
 const wrongConfirmation=await exercise({kind:'confirm',receipt:{status:'confirmed',challengeId:other,confirmationId:ownerId,expiresAt:now+60000}});
 assert.deepEqual(wrongConfirmation.result,{status:'denied'});assert.equal(wrongConfirmation.log.at(-1).q,'rollback');
 const disabled=await exercise({enabled:false});assert.deepEqual(disabled.result,{status:'unavailable'});assert.equal(disabled.checkouts,0);
}
console.log('PASS Telegram guarded confirmation challenge store: dedicated role, scoped parameters, authoritative receipts, rollback and no automatic retry');


import {createTelegramProviderEvidenceStore} from '../server/proposals/telegram-provider-evidence-store.mjs';
{
 const login='pkaa_fixture_provider_evidence_login';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_provider_evidence',login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 const input={userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),eventId:other,reauthenticatedAt:now-1000};
 async function exercise({v=input,receipt=true,identityPatch={},changedAt=0,commitFails=false,releaseFails=false,enabled=true,clock=()=>now}={}){
  const log=[],releases=[];let checks=0,checkouts=0;
  const record=createTelegramProviderEvidenceStore({enabled,expectedLogin:login,now:clock,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},connect:async()=>{
   checkouts++;return {query:async(q,args)=>{
    log.push({q,args});
    if(q.includes('current_user'))return {rows:[{...identity,...identityPatch}]};
    if(q.includes('private.telegram_'))return {rows:[{recorded:receipt}]};
    if(q==='commit'){if(commitFails)throw Error('private commit error');return {command:'COMMIT'};}
    return {rows:[]};
   },release:async discard=>{releases.push(discard);if(releaseFails)throw Error('private release error');}};
  }});
  return {result:await record(v,token),log,releases,checks,checkouts};
 }
 const ok=await exercise();assert.deepEqual(ok.result,{status:'recorded',eventId:other});assert.equal(ok.checks,3);assert.deepEqual(ok.releases,[false]);assert.equal(ok.log.at(-1).q,'commit');
 const mutation=ok.log.find(x=>x.q.includes('private.telegram_'));
 assert.match(mutation.q,/telegram_write_provider_evidence/);
 assert.deepEqual(mutation.args,[other,sessionId,'candidate','unlink',input.operationDigest,new Date(input.reauthenticatedAt).toISOString()]);
 assert.ok(!JSON.stringify(ok.log).includes(token));
 const duplicate=await exercise({receipt:false});assert.deepEqual(duplicate.result,{status:'denied'});assert.equal(duplicate.log.at(-1).q,'commit');
 for(const receipt of [null,'true',1]){const r=await exercise({receipt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');}
 for(const changedAt of [2,3]){const r=await exercise({changedAt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');}
 for(const opts of [{commitFails:true},{releaseFails:true},{commitFails:true,releaseFails:true}]){
  const r=await exercise(opts);assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.log.filter(x=>x.q.includes('private.telegram_')).length,1);assert.equal(r.log.filter(x=>x.q==='commit').length,1);
 }
 for(const identityPatch of [{capability:'pkaa_telegram_account'},{capability:'pkaa_tg_provider_writer_owner'},{clean_context:false},{extra_login_memberships:true}]){
  const r=await exercise({identityPatch});assert.deepEqual(r.result,{status:'denied'});assert.deepEqual(r.releases,[true]);assert.equal(r.log.length,1);
 }
 for(const v of [{...input,extra:true},{...input,role:'admin'},{...input,eventId:'invalid'},{...input,operationDigest:'invalid'},{...input,reauthenticatedAt:now+1},{...input,reauthenticatedAt:now-300000}]){
  const r=await exercise({v});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.checkouts,0);
 }
 const disabled=await exercise({enabled:false});assert.deepEqual(disabled.result,{status:'unavailable'});assert.equal(disabled.checkouts,0);
}
console.log('PASS Telegram provider evidence store: dedicated checkout, exact parameters, freshness, session recheck, commit uncertainty and no retry');


import {createTelegramConfirmationView} from '../client/proposals/telegram-confirmation-view.mjs';
{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.attributes={};this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,f){this.events[k]=f;}
  set innerHTML(v){throw Error('Unsafe HTML');}
 }
 const root=new Element('main'),document={createElement:t=>new Element(t)},all=(n=root)=>[n,...n.children.flatMap(c=>all(c))],find=(tag,t)=>all().find(x=>x.tag===tag&&x.textContent===t);
 let session={owner:ownerId,role:'candidate',verified:true,generation:1},locale='en',time=now,mode='normal',prepares=0,approvals=0,held;
 const challenge={status:'challenge',challengeId:other,expiresAt:now+60000,details:{operation:'preferences',enabled:false,locale:'km'}};
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(k,opts,fn)=>fn({name:k})};
 const config={enabled:true,root,document,getSession:()=>session,getLocale:()=>locale,now:()=>time,getStorage:()=>storage,getLocks:()=>locks,makeId:()=>other,prepare:async v=>{
  prepares++;assert.ok(Object.isFrozen(v));
  if(mode==='hold')return new Promise(r=>held=r);
  return mode==='mismatch'?{...challenge,details:{...challenge.details,enabled:true}}:mode==='uncertain'?{status:'uncertain'}:challenge;
 },approve:async v=>{
  approvals++;assert.deepEqual(v,{operation:'preferences',enabled:false,locale:'km',challengeId:other});
  return {status:mode==='uncertain'?'uncertain':'confirmed',confirmationId:other,expiresAt:now+30000};
 }};
 const draft={operation:'preferences',enabled:false,locale:'km'};
 const disabled=createTelegramConfirmationView({...config,enabled:false});assert.equal(await disabled.review(draft),false);assert.equal(prepares,0);
 const view=createTelegramConfirmationView(config);
 assert.equal(await view.review({...draft,approved:true}),false);assert.equal(prepares,0);
 assert.equal(await view.review(draft),true);assert.equal(approvals,0);
 assert.ok(find('p','Notifications off'));assert.ok(find('p','Notification language: km'));
 const stale=find('button','Confirm this exact operation');await find('button','Cancel').events.click();await stale.events.click();assert.equal(approvals,0);
 mode='mismatch';assert.equal(await view.review(draft),false);assert.equal(find('button','Confirm this exact operation'),undefined);
 mode='normal';assert.equal(await view.review(draft),true);
 time=now+60000;await find('button','Confirm this exact operation').events.click();assert.equal(approvals,0);assert.ok(find('p','Confirmation expired. Review the operation again.'));
 // Fresh mount and clock for the remaining synthetic scenarios.
 view.destroy();time=now;const v=createTelegramConfirmationView(config);
 assert.equal(await v.review(draft),true);locale='km';v.sync();assert.ok(find('h3','ការបញ្ជាក់គណនី Telegram'));locale='zh-Hans';v.sync();assert.ok(find('h3','Telegram 账户确认'));locale='en';v.sync();
 const button=find('button','Confirm this exact operation');await button.events.click();await button.events.click();assert.equal(approvals,1);assert.ok(find('p','Confirmation recorded. Account change not yet performed.'));
 assert.equal(await v.review(draft),true);mode='uncertain';await find('button','Confirm this exact operation').events.click();assert.ok(find('p','Outcome unconfirmed. Do not resubmit.'));
 const count=prepares;session={...session,generation:2};v.sync();assert.equal(await v.review(draft),false);assert.equal(prepares,count);
 const saved=[...data.values()];assert.equal(saved.length,1);assert.deepEqual(JSON.parse(saved[0]),{attemptId:other,phase:'confirm',challengeId:other});
 const remount=createTelegramConfirmationView(config);assert.equal(await remount.review(draft),false);assert.equal(prepares,count);remount.destroy();
 session={owner:other,role:'employer',verified:true,generation:3};mode='hold';const pending=v.review(draft);await new Promise(r=>setImmediate(r));assert.equal(typeof held,'function');
 const tabRoot=new Element('main'),tab=createTelegramConfirmationView({...config,root:tabRoot});const before=prepares;assert.equal(await tab.review(draft),false);assert.equal(prepares,before);tab.destroy();
 session=null;v.sync();held(challenge);assert.equal(await pending,false);assert.equal(root.children.length,0);
 assert.equal(data.size,2);assert.ok([...data.values()].some(v=>JSON.parse(v).phase==='prepare'));
 session={owner:other,role:'employer',verified:true,generation:4};const reopened=createTelegramConfirmationView(config);assert.equal(await reopened.review(draft),false);reopened.destroy();
 v.destroy();assert.equal(v.sync(),false);
}
console.log('PASS Telegram confirmation view: explicit operation review, cancellation, expiry, multilingual status, stale control denial and durable uncertain outcome block');


import {createTelegramConfirmationRecovery} from '../client/proposals/telegram-confirmation-recovery.mjs';
{
 const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 let held=false,lockDenied=false,active=true;
 const locks={request:async(k,o,fn)=>{assert.equal(o.mode,'exclusive');assert.equal(o.ifAvailable,true);if(held||lockDenied)return fn(null);held=true;try{return fn({name:k});}finally{held=false;}}};
 const options={getStorage:()=>storage,getLocks:()=>locks,makeId:()=>other},fresh=()=>active;
 const a=createTelegramConfirmationRecovery(options),b=createTelegramConfirmationRecovery(options);
 const results=await Promise.allSettled([a.reserve(ownerId,'confirm',sessionId,fresh),b.reserve(ownerId,'prepare',null,fresh)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const ref=a.read(ownerId);assert.ok(ref);assert.deepEqual(b.read(ownerId),ref);assert.equal(values.size,1);
 await assert.rejects(()=>b.clearConfirmed(ownerId,{...ref,attemptId:ownerId},fresh));assert.deepEqual(a.read(ownerId),ref);
 active=false;await assert.rejects(()=>a.clearConfirmed(ownerId,ref,fresh));assert.deepEqual(a.read(ownerId),ref);
 active=true;lockDenied=true;await assert.rejects(()=>a.clearConfirmed(ownerId,ref,fresh));assert.deepEqual(a.read(ownerId),ref);
 lockDenied=false;await a.clearConfirmed(ownerId,ref,fresh);assert.equal(b.read(ownerId),null);
 const bad=createTelegramConfirmationRecovery({...options,getLocks:()=>null});await assert.rejects(()=>bad.reserve(ownerId,'prepare',null,fresh));assert.equal(values.size,0);
 const key='pkaajobs:telegram-confirmation-pending:v1:'+ownerId;values.set(key,'not-json');assert.throws(()=>a.read(ownerId));await assert.rejects(()=>a.reserve(ownerId,'prepare',null,fresh));assert.equal(values.get(key),'not-json');
 values.delete(key);
 // A storage adapter can silently ignore a write or removal. Never report a
 // durable reservation or successful release without exact read-back.
 const silentStorageWrite=createTelegramConfirmationRecovery({...options,getStorage:()=>({...storage,setItem:()=>{}})});
 await assert.rejects(()=>silentStorageWrite.reserve(ownerId,'prepare',null,fresh));
 assert.equal(a.read(ownerId),null);
 const ownerRef=await a.reserve(ownerId,'confirm',sessionId,fresh);
 const silentStorageRemoval=createTelegramConfirmationRecovery({...options,getStorage:()=>({...storage,removeItem:()=>{}})});
 await assert.rejects(()=>silentStorageRemoval.clearConfirmed(ownerId,ownerRef,fresh));
 assert.deepEqual(a.read(ownerId),ownerRef);
 // Recovery remains scoped to the verified account even if attempt IDs match.
 const separateRef=await b.reserve(other,'prepare',null,fresh);
 assert.deepEqual(a.read(ownerId),ownerRef);assert.deepEqual(b.read(other),separateRef);
 await assert.rejects(()=>b.clearConfirmed(other,ownerRef,fresh));
 await b.clearConfirmed(other,separateRef,fresh);
 assert.deepEqual(a.read(ownerId),ownerRef);
 await a.clearConfirmed(ownerId,ownerRef,fresh);
 assert.equal(values.size,0);
}
console.log('PASS durable Telegram confirmation recovery: cross-tab reservation, exact-reference clearing, corrupt storage and lock failure denial');


import {createTelegramConfirmationReceiptStore} from '../server/proposals/telegram-confirmation-receipt-store.mjs';
{
 const login='pkaa_fixture_confirmation_receipt_login';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_confirmation_receipt',login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 const positive={status:'confirmation-recorded',challengeId:other,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 async function exercise({input={challengeId:other},credential=token,receipt=positive,enabled=true,identityPatch={},changedAt=0,rollbackFails=false,releaseFails=false}={}){
  const log=[],releases=[];let checks=0,checkouts=0;
  const lookup=createTelegramConfirmationReceiptStore({enabled,expectedLogin:login,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},connect:async()=>{
   checkouts++;return {query:async(q,args)=>{
    log.push({q,args});
    if(q.includes('current_user'))return {rows:[{...identity,...identityPatch}]};
    if(q.includes('private.telegram_'))return {rows:[{receipt}]};
    if(q==='rollback'){if(rollbackFails)throw Error('private rollback error');return {command:'ROLLBACK'};}
    return {rows:[]};
   },release:async discard=>{releases.push(discard);if(releaseFails)throw Error('private release error');}};
  }});
  return {result:await lookup(input,credential),log,releases,checks,checkouts};
 }
 const ok=await exercise();assert.deepEqual(ok.result,positive);assert.ok(Object.isFrozen(ok.result));assert.equal(ok.checks,4);assert.deepEqual(ok.releases,[false]);assert.equal(ok.log.at(-1).q,'rollback');
 const query=ok.log.find(x=>x.q.includes('private.telegram_'));assert.match(query.q,/telegram_read_confirmation_receipt/);assert.deepEqual(query.args,[sessionId,'candidate',other]);
 assert.ok(!JSON.stringify(ok.log).includes(token));assert.ok(!ok.log.some(x=>x.q==='commit'));
 assert.deepEqual((await exercise({receipt:{...positive,status:'unconfirmed'}})).result,{...positive,status:'unconfirmed'});
 assert.deepEqual((await exercise({receipt:{status:'unavailable'}})).result,{status:'unavailable'});
 for(const receipt of [null,{...positive,retryAuthorized:true},{...positive,accountChangeConfirmed:true},{...positive,historicalOnly:false},{...positive,challengeId:ownerId},{...positive,proofId:other},{...positive,status:'confirmed'}]){
  const r=await exercise({receipt});assert.deepEqual(r.result,{status:'unavailable'});assert.equal(r.log.at(-1).q,'rollback');assert.deepEqual(r.releases,[true]);
 }
 for(const changedAt of [2,3,4]){
  const r=await exercise({changedAt});assert.deepEqual(r.result,{status:'unavailable'});assert.equal(r.log.at(-1).q,'rollback');assert.ok(!r.log.some(x=>x.q==='commit'));
 }
 for(const identityPatch of [{capability:'pkaa_telegram_account'},{capability:'pkaa_tg_confirmation_receipt_owner'},{clean_context:false},{extra_capability_memberships:true}]){
  const r=await exercise({identityPatch});assert.deepEqual(r.result,{status:'unavailable'});assert.deepEqual(r.releases,[true]);assert.equal(r.log.length,1);
 }
 for(const input of [{challengeId:other,sessionId},{challengeId:'invalid'},{}]){
  const r=await exercise({input});assert.deepEqual(r.result,{status:'unavailable'});assert.equal(r.checkouts,0);
 }
 for(const options of [{rollbackFails:true},{releaseFails:true},{enabled:false}]){
  const r=await exercise(options);assert.deepEqual(r.result,{status:'unavailable'});assert.ok(!r.log.some(x=>x.q==='commit'));
  if(options.rollbackFails)assert.deepEqual(r.releases,[true]);
  if(options.enabled===false)assert.equal(r.checkouts,0);
 }
}
console.log('PASS Telegram historical receipt store: exact projection, guarded checkout, live session rechecks, rollback-only closure and no retry authority');


import {createTelegramConfirmationReceiptHandler,createTelegramPreparationReceiptHandler} from '../server/proposals/telegram-confirmation-receipt-http.mjs';
{
 const origin='https://fixture.invalid',path='/telegram/confirmation-receipt';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const positive={status:'confirmation-recorded',challengeId:other,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 async function exercise({enabled=true,method='POST',url=origin+path,headers={},body=JSON.stringify({challengeId:other}),actorPatch={},changedAt=0,admitted=true,receipt=positive}={}){
  let checks=0,admissions=0,lookups=0;
  const handler=createTelegramConfirmationReceiptHandler({enabled,origin,verifySession:async c=>{assert.equal(c,token);return {...actor,...actorPatch,...(++checks===changedAt?{sessionId:other}:{})};},admit:async s=>{admissions++;assert.deepEqual(s,{userId:ownerId,sessionId,role:'candidate',operation:'telegram-confirmation-receipt-read'});return admitted;},lookupReceipt:async (v,c)=>{lookups++;assert.deepEqual(v,{challengeId:other});assert.equal(c,token);return receipt;}});
  const response=await handler(new Request(url,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},...(method==='GET'||method==='HEAD'?{}:{body})}));
  return {status:response.status,headers:response.headers,data:await response.json(),checks,admissions,lookups};
 }
 const ok=await exercise();assert.equal(ok.status,200);assert.deepEqual(ok.data,positive);assert.equal(ok.lookups,1);assert.equal(ok.admissions,1);assert.equal(ok.checks,4);
 assert.equal(ok.headers.get('cache-control'),'no-store, private');assert.equal(ok.headers.get('access-control-allow-origin'),null);
 assert.deepEqual((await exercise({receipt:{...positive,status:'unconfirmed'}})).data,{...positive,status:'unconfirmed'});
 for(const [options,expected] of [[{enabled:false},503],[{method:'GET'},405],[{url:origin+'/telegram/other'},404],[{url:origin+path+'?id=x'},400],[{headers:{origin:'https://foreign.invalid'}},403],[{headers:{authorization:'Bearer invalid'}},401],[{headers:{'content-type':'text/plain'}},400],[{body:'{}'},400],[{body:JSON.stringify({challengeId:other,userId:ownerId})},400],[{body:' '.repeat(513)},400],[{actorPatch:{role:'admin'}},403],[{actorPatch:{active:false}},403],[{admitted:false},429]]){
  const r=await exercise(options);assert.equal(r.status,expected);assert.equal(r.lookups,0);
 }
 for(const changedAt of [2,3,4]){
  const r=await exercise({changedAt});assert.equal(r.status,403);assert.equal(r.lookups,changedAt===4?1:0);
 }
 for(const receipt of [{...positive,retryAuthorized:true},{...positive,accountChangeConfirmed:true},{...positive,historicalOnly:false},{...positive,challengeId:ownerId},{...positive,proofId:other},{status:'unavailable'}]){
  const r=await exercise({receipt});assert.equal(r.status,503);assert.deepEqual(r.data,{status:'unavailable'});
 }
}
console.log('PASS Telegram confirmation receipt HTTP: strict origin and input, durable admission dependency, session rechecks and historical-only response');


import {createTelegramConfirmationReceiptClient} from '../client/proposals/telegram-confirmation-receipt-client.mjs';
{
 const origin='https://fixture.invalid';
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const positive={status:'confirmation-recorded',challengeId:other,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json; charset=utf-8'}});
 let current={...session},calls=[],response=()=>json(positive),refresh=async()=>{};
 const config={enabled:true,origin,getSession:()=>current,ensureSession:()=>refresh(),fetchImpl:async(url,options)=>{calls.push({url,options});return response();}};
 const client=createTelegramConfirmationReceiptClient(config);
 const unavailable={status:'unavailable'};
 assert.deepEqual(await createTelegramConfirmationReceiptClient({...config,enabled:false}).lookup({challengeId:other}),unavailable);assert.equal(calls.length,0);
 for(const input of [{},{challengeId:'invalid'},{challengeId:other,userId:ownerId}]){
  assert.deepEqual(await client.lookup(input),unavailable);
 }
 assert.equal(calls.length,0);
 const receipt=await client.lookup({challengeId:other});assert.deepEqual(receipt,positive);assert.ok(Object.isFrozen(receipt));
 assert.equal(calls[0].url,origin+'/telegram/confirmation-receipt');assert.equal(calls[0].options.method,'POST');
 assert.equal(calls[0].options.headers.Authorization,'Bearer '+token);assert.deepEqual(JSON.parse(calls[0].options.body),{challengeId:other});
 assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.cache,'no-store');
 response=()=>json({...positive,status:'unconfirmed'});assert.deepEqual(await client.lookup({challengeId:other}),{...positive,status:'unconfirmed'});
 for(const v of [{...positive,retryAuthorized:true},{...positive,accountChangeConfirmed:true},{...positive,historicalOnly:false},{...positive,challengeId:ownerId},{...positive,proofId:other},{status:'unavailable'}]){
  response=()=>json(v);assert.deepEqual(await client.lookup({challengeId:other}),unavailable);
 }
 for(const status of [403,429,503]){
  response=()=>json({status:'unavailable'},status);assert.deepEqual(await client.lookup({challengeId:other}),unavailable);
 }
 response=()=>new Response(' '.repeat(1025),{headers:{'content-type':'application/json'}});assert.deepEqual(await client.lookup({challengeId:other}),unavailable);
 response=()=>new Response(JSON.stringify(positive),{headers:{'content-type':'text/plain'}});assert.deepEqual(await client.lookup({challengeId:other}),unavailable);
 response=()=>json(positive);refresh=async()=>{current={...session,sessionId:other};};const before=calls.length;assert.deepEqual(await client.lookup({challengeId:other}),unavailable);assert.equal(calls.length,before);
 refresh=async()=>{};current={...session};
 let complete;response=()=>new Promise(r=>complete=r);
 const pending=client.lookup({challengeId:other});await new Promise(r=>setImmediate(r));assert.equal(typeof complete,'function');
 assert.deepEqual(await client.lookup({challengeId:other}),unavailable);
 current={...session,generation:2};client.sync();complete(json(positive));assert.deepEqual(await pending,unavailable);assert.equal(calls.at(-1).options.signal.aborted,true);
 current={...session};const cancel=new AbortController();const aborted=client.lookup({challengeId:other},cancel.signal);await new Promise(r=>setImmediate(r));cancel.abort();complete(json(positive));assert.deepEqual(await aborted,unavailable);assert.equal(calls.at(-1).options.signal.aborted,true);
 response=()=>json(positive);client.destroy();assert.equal(client.sync(),false);assert.deepEqual(await client.lookup({challengeId:other}),unavailable);
}
console.log('PASS Telegram receipt browser client: exact historical projection, no-store request, session binding, cancellation and malformed response rejection');


{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.attributes={};this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,f){this.events[k]=f;}
  set innerHTML(v){throw Error('Unsafe HTML');}
 }
 const root=new Element('main'),document={createElement:t=>new Element(t)},all=(n=root)=>[n,...n.children.flatMap(c=>all(c))],find=(tag,t)=>all().find(x=>x.tag===tag&&x.textContent===t);
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const key='pkaajobs:telegram-confirmation-pending:v1:'+ownerId,ref={attemptId:sessionId,phase:'confirm',challengeId:other};
 const values=new Map([[key,JSON.stringify(ref)]]);
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const positive={status:'confirmation-recorded',challengeId:other,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 const json=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
 let current={...session},locale='en',calls=0,mutations=0,reply=()=>json(positive);
 const config={enabled:true,allowReceipt:true,origin:'https://fixture.invalid',document,root,getSession:()=>current,getLocale:()=>locale,ensureSession:async()=>{},now:()=>now,getStorage:()=>storage,getLocks:()=>({request:async(k,o,fn)=>fn({name:k})}),prepare:async()=>{mutations++;throw Error('Forbidden');},approve:async()=>{mutations++;throw Error('Forbidden');},fetchImpl:async(url,opts)=>{calls++;assert.equal(url,'https://fixture.invalid/telegram/confirmation-receipt');assert.deepEqual(JSON.parse(opts.body),{challengeId:other});return reply();}};
 const disabledReceiptView=createTelegramConfirmationView({...config,allowReceipt:false});
 assert.equal(find('button','Check historical confirmation receipt'),undefined);
 assert.equal(await disabledReceiptView.review({operation:'unlink'}),false);
 assert.equal(calls,0);assert.equal(mutations,0);assert.equal(values.get(key),JSON.stringify(ref));
 disabledReceiptView.destroy();
 const view=createTelegramConfirmationView(config);
 const button=()=>find('button','Check historical confirmation receipt');
 assert.ok(button());assert.ok(find('p','Outcome unconfirmed. Do not resubmit.'));
 await button().events.click();
 assert.ok(find('p','Historical confirmation recorded. Account change and retry are not authorized by this receipt.'));
 assert.equal(values.get(key),JSON.stringify(ref));
 assert.equal(await view.review({operation:'unlink'}),false);assert.equal(mutations,0);
 reply=()=>json({...positive,status:'unconfirmed'});await button().events.click();assert.ok(find('p','No confirmation receipt observed. Do not resubmit.'));
 reply=()=>json({...positive,retryAuthorized:true});await button().events.click();assert.ok(find('p','Historical receipt unavailable. Recovery remains blocked.'));
 assert.equal(values.get(key),JSON.stringify(ref));
 locale='km';view.sync();assert.ok(find('button','ពិនិត្យបង្កាន់ដៃបញ្ជាក់ប្រវត្តិ'));locale='zh-Hans';view.sync();assert.ok(find('button','查询历史确认回执'));locale='en';view.sync();
 const stale=button();values.set(key,JSON.stringify({...ref,attemptId:ownerId}));const before=calls;await stale.events.click();assert.equal(calls,before);
 view.sync();assert.equal(find('p','Historical receipt unavailable. Recovery remains blocked.'),undefined);
 let resolve;reply=()=>new Promise(r=>resolve=r);const pending=button().events.click();await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,'function');
 current={...session,generation:2};view.sync();resolve(json(positive));await pending;
 assert.equal(find('p','Historical confirmation recorded. Account change and retry are not authorized by this receipt.'),undefined);
 assert.equal(values.size,1);
 values.set(key,JSON.stringify({attemptId:other,phase:'prepare',challengeId:null}));view.sync();assert.equal(button(),undefined);
 assert.equal(await view.review({operation:'unlink'}),false);assert.equal(mutations,0);
 view.destroy();assert.equal(root.children.length,0);
}
console.log('PASS Telegram recovery receipt interface: exact reference, authenticated lookup, localization, stale session denial and persistent lock preservation');


{
 const login='pkaa_fixture_challenge_attempt_login',attemptId='00000000-0000-4000-8000-000000000004';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_confirmation_challenge',login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 const v={...actor,operation:'unlink',operationDigest:'a'.repeat(64),challengeId:other,attemptId,issuedAt:now-1000,expiresAt:now+60000};
 delete v.verified;delete v.active;
 const positive={status:'created',challengeId:other,attemptId,expiresAt:now+30000};
 async function exercise({input=v,receipt=positive,commitFails=false,commitUnconfirmed=false,releaseFails=false,late=false,receiptExpired=false,changedAt=0,enabled=true}={}){
  const log=[],releases=[];let checks=0,checkouts=0,time=now;
  const store=createTelegramConfirmationChallengeStore({enabled,expectedLogin:login,now:()=>time,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},connect:async()=>{
   checkouts++;return {query:async(q,args)=>{
    log.push({q,args});
    if(q.includes('current_user'))return {rows:[identity]};
    if(q.includes('private.telegram_'))return {rows:[{receipt}]};
    if(q==='commit'){if(commitFails)throw Error('Unconfirmed');if(late)time=now+60000;if(receiptExpired)time=positive.expiresAt;return {command:commitUnconfirmed?'ROLLBACK':'COMMIT'};}
    return {rows:[]};
   },release:async d=>{releases.push(d);if(releaseFails)throw Error('Synthetic release failure');}};
  }});
  return {result:await store.createAttemptAtomic(input,token),log,releases,checkouts};
 }
 const ok=await exercise();assert.deepEqual(ok.result,positive);
 const call=ok.log.find(x=>x.q.includes('private.telegram_'));assert.match(call.q,/telegram_prepare_account_attempt/);
 assert.deepEqual(call.args,[attemptId,other,sessionId,'candidate','unlink',v.operationDigest,new Date(v.issuedAt).toISOString(),new Date(v.expiresAt).toISOString()]);
 assert.ok(!JSON.stringify(ok.log).includes(token));assert.deepEqual(ok.releases,[false]);
 for(const input of [{...v,attemptId:other},{...v,attemptId:'invalid'},{...v,extra:true}]){
  const r=await exercise({input});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.checkouts,0);
 }
 for(const receipt of [{...positive,attemptId:ownerId},{...positive,challengeId:ownerId},{...positive,extra:true}]){
  const r=await exercise({receipt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');
 }
 const denial=await exercise({receipt:{status:'denied'}});assert.deepEqual(denial.result,{status:'denied'});assert.equal(denial.log.at(-1).q,'commit');
 for(const opts of [{late:true},{receiptExpired:true},{commitFails:true},{commitUnconfirmed:true},{releaseFails:true}]){
  const r=await exercise(opts);assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.log.filter(x=>x.q==='commit').length,1);
  assert.equal(r.log.filter(x=>x.q.includes('private.telegram_')).length,1,'Uncertain preparation must not execute twice');
  assert.deepEqual(r.releases,[Boolean(opts.commitFails||opts.commitUnconfirmed)]);
 }
 for(const changedAt of [2,3]){const r=await exercise({changedAt});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.log.at(-1).q,'rollback');}
 assert.equal((await exercise({enabled:false})).checkouts,0);
}
console.log('PASS Telegram attempt-bound transaction adapter: exact durable attempt binding, rollback, session isolation and post-commit uncertainty');


{
 const attemptId='00000000-0000-4000-8000-000000000071';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const request={credential:token,operation:'preferences',enabled:true,locale:'km',attemptId};
 const expectedDigest=digest({userId:ownerId,sessionId,role:'candidate',operation:'preferences',enabled:true,locale:'km'});
 async function exercise({input=request,mode='ok',changedAt=0,enabled=true,missing=false,late=false}={}){
  let writes=0,legacy=0,checks=0,time=now,bound;
  const store={createAtomic:async()=>{legacy++;throw Error('Legacy forbidden');},confirmAtomic:async()=>{throw Error('Unexpected confirmation');}};
  if(!missing)store.createAttemptAtomic=async(v,c)=>{
   writes++;bound=v;assert.equal(c,token);assert.ok(Object.isFrozen(v));assert.equal(v.operationDigest,expectedDigest);
   if(mode==='throw')throw Error('Transport lost');
   if(mode==='denied')return {status:'denied'};
   if(mode==='uncertain')return {status:'uncertain'};
   if(mode==='malformed-denial')return {status:'denied',retryAuthorized:true};
   if(mode==='null-receipt')return null;
   if(mode==='future-expiry')return {status:'created',attemptId:v.attemptId,challengeId:v.challengeId,expiresAt:v.expiresAt+1};
   if(mode==='expired-receipt')return {status:'created',attemptId:v.attemptId,challengeId:v.challengeId,expiresAt:now};
   if(mode==='string-expiry')return {status:'created',attemptId:v.attemptId,challengeId:v.challengeId,expiresAt:String(v.expiresAt)};
   if(mode==='nonfinite-expiry')return {status:'created',attemptId:v.attemptId,challengeId:v.challengeId,expiresAt:Infinity};
   if(late)time=now+300000;
   return {status:'created',attemptId:mode==='wrong-attempt'?other:v.attemptId,challengeId:mode==='wrong-challenge'?other:v.challengeId,expiresAt:v.expiresAt,...(mode==='extra'?{secret:'invalid'}:{})};
  };
  const flow=createTelegramConfirmationChallenge({enabled,store,now:()=>time,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},verifyApproval:async()=>{throw Error('Unexpected approval');}});
  return {result:await flow.prepareAttempt(input),writes,legacy,bound,checks};
 }
 const ok=await exercise();assert.equal(ok.result.status,'challenge');assert.equal(ok.result.attemptId,attemptId);assert.equal(ok.result.challengeId,ok.bound.challengeId);assert.notEqual(ok.result.challengeId,attemptId);
 assert.deepEqual(ok.result.details,{operation:'preferences',enabled:true,locale:'km'});assert.equal(ok.writes,1);assert.equal(ok.legacy,0);assert.equal(ok.checks,3);
 assert.equal(ok.bound.attemptId,attemptId);assert.equal(ok.bound.userId,ownerId);assert.equal(ok.bound.sessionId,sessionId);assert.equal(ok.bound.expiresAt,now+300000);
 assert.ok(!JSON.stringify(ok.result).includes(token));assert.ok(!JSON.stringify(ok.bound).includes(token));
 for(const input of [{...request,attemptId:'invalid'},{...request,challengeId:other},{...request,approved:true},{credential:token,operation:'unlink'}]){
  const r=await exercise({input});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.writes,0);assert.equal(r.legacy,0);
 }
 for(const mode of ['throw','uncertain','wrong-attempt','wrong-challenge','extra','malformed-denial','null-receipt','future-expiry','expired-receipt','string-expiry','nonfinite-expiry']){
  const r=await exercise({mode});assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.writes,1);assert.equal(r.legacy,0);
 }
 const denied=await exercise({mode:'denied'});assert.deepEqual(denied.result,{status:'denied'});assert.equal(denied.writes,1);
 const before=await exercise({changedAt:2});assert.deepEqual(before.result,{status:'denied'});assert.equal(before.writes,0);
 for(const options of [{changedAt:3},{late:true}]){
  const r=await exercise(options);assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.writes,1);
 }
 for(const options of [{enabled:false},{missing:true}]){
  const r=await exercise(options);assert.deepEqual(r.result,{status:'unavailable'});assert.equal(r.writes,0);assert.equal(r.legacy,0);
 }
}
console.log('PASS Telegram attempt-bound preparation service: exact reference, independent challenge, no legacy fallback and post-dispatch uncertainty');


import {createTelegramPreparationReceiptStore} from '../server/proposals/telegram-confirmation-receipt-store.mjs';
{
 const origin='https://fixture.invalid',login='pkaa_fixture_preparation_receipt_login';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const identity={capability:'pkaa_telegram_confirmation_receipt',login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 const positive={status:'preparation-recorded',attemptId:other,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 async function exercise({body={attemptId:other},receipt=positive,admitted=true,path='/telegram/preparation-receipt',changedAt=0,enabled=true,rollbackFails=false,releaseFails=false}={}){
  let checks=0,admissions=0,checkouts=0;const queries=[],releases=[];
  const verifySession=async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;};
  const lookupReceipt=createTelegramPreparationReceiptStore({enabled,expectedLogin:login,verifySession,connect:async()=>{
   checkouts++;
   return {query:async(q,args)=>{
    queries.push({q,args});
    if(q.includes('current_user'))return {rows:[identity]};
    if(q.includes('private.telegram_'))return {rows:[{receipt}]};
    if(q==='rollback'){if(rollbackFails)throw Error('Rollback unconfirmed');return {command:'ROLLBACK'};}
    return {rows:[]};
   },release:async discard=>{releases.push(discard);if(releaseFails)throw Error('Synthetic preparation receipt release failure');}};
  }});
  const handler=createTelegramPreparationReceiptHandler({enabled,origin,verifySession,lookupReceipt,admit:async scope=>{
   admissions++;assert.deepEqual(scope,{userId:ownerId,sessionId,role:'candidate',operation:'telegram-preparation-receipt-read'});return admitted;
  }});
  const res=await handler(new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)}));
  return {status:res.status,data:await res.json(),headers:res.headers,queries,releases,checkouts,admissions};
 }
 const ok=await exercise();assert.equal(ok.status,200);assert.deepEqual(ok.data,positive);assert.equal(ok.checkouts,1);assert.equal(ok.admissions,1);
 const query=ok.queries.find(x=>x.q.includes('private.telegram_'));assert.match(query.q,/telegram_read_preparation_attempt/);assert.deepEqual(query.args,[sessionId,'candidate',other]);
 assert.equal(ok.queries.at(-1).q,'rollback');assert.deepEqual(ok.releases,[false]);assert.ok(!JSON.stringify(ok.queries).includes(token));assert.ok(!ok.queries.some(x=>x.q==='commit'));
 assert.equal(ok.headers.get('cache-control'),'no-store, private');
 assert.deepEqual((await exercise({receipt:{...positive,status:'unconfirmed'}})).data,{...positive,status:'unconfirmed'});
 for(const body of [{challengeId:other},{attemptId:other,challengeId:other},{attemptId:'invalid'},{attemptId:other,operation:'confirmation'}]){
  const r=await exercise({body});assert.equal(r.status,400);assert.equal(r.checkouts,0);
 }
 for(const [options,expected] of [[{enabled:false},503],[{admitted:false},429],[{path:'/telegram/confirmation-receipt'},404],[{changedAt:2},403],[{changedAt:3},403]]){
  const r=await exercise(options);assert.equal(r.status,expected);assert.equal(r.checkouts,0);
 }
 for(const receipt of [{...positive,status:'confirmation-recorded'},{...positive,challengeId:other},{...positive,attemptId:ownerId},{...positive,retryAuthorized:true},{...positive,accountChangeConfirmed:true},{...positive,historicalOnly:false}]){
  const r=await exercise({receipt});assert.equal(r.status,503);assert.deepEqual(r.data,{status:'unavailable'});assert.deepEqual(r.releases,[true]);
 }
 const failed=await exercise({rollbackFails:true});assert.equal(failed.status,503);assert.deepEqual(failed.releases,[true]);
 const releaseFailure=await exercise({releaseFails:true});assert.equal(releaseFailure.status,503);assert.deepEqual(releaseFailure.data,{status:'unavailable'});assert.equal(releaseFailure.queries.at(-1).q,'rollback');assert.deepEqual(releaseFailure.releases,[false]);assert.equal(releaseFailure.checkouts,1);
 // Session changes during the database lookup and after its closure.
 for(const changedAt of [4,5,6,7,8]){
  const r=await exercise({changedAt});assert.notEqual(r.status,200);assert.ok(!r.queries.some(x=>x.q==='commit'));
 }
}
console.log('PASS Telegram preparation receipt transport: fixed route and SQL, scoped admission, exact historical projection, rollback and session isolation');

{
 const origin='https://fixture.invalid',path='/telegram/preparation-receipt',attemptId=other;
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const positive={status:'preparation-recorded',attemptId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 async function exercise({enabled=true,url=origin+path,method='POST',body=JSON.stringify({attemptId}),headers={},changedAt=0,admitted=true,receipt=positive}={}){
  let checks=0,admissions=0,lookups=0;
  const handler=createTelegramPreparationReceiptHandler({enabled,origin,verifySession:async c=>{assert.equal(c,token);return {...actor,...(++checks===changedAt?{sessionId:other}:{})};},admit:async s=>{admissions++;assert.deepEqual(s,{userId:ownerId,sessionId,role:'candidate',operation:'telegram-preparation-receipt-read'});return admitted;},lookupReceipt:async(v,c)=>{lookups++;assert.deepEqual(v,{attemptId});assert.equal(c,token);return receipt;}});
  const response=await handler(new Request(url,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},...(method==='GET'?{}:{body})}));
  return {status:response.status,data:await response.json(),admissions,lookups,headers:response.headers};
 }
 const ok=await exercise();assert.equal(ok.status,200);assert.deepEqual(ok.data,positive);assert.equal(ok.admissions,1);assert.equal(ok.lookups,1);assert.equal(ok.headers.get('cache-control'),'no-store, private');
 assert.deepEqual((await exercise({receipt:{...positive,status:'unconfirmed'}})).data,{...positive,status:'unconfirmed'});
 for(const [options,expected] of [[{enabled:false},503],[{method:'GET'},405],[{url:origin+'/telegram/confirmation-receipt'},404],[{url:origin+path+'?id=x'},400],[{headers:{origin:'https://foreign.invalid'}},403],[{headers:{authorization:'Bearer invalid'}},401],[{body:JSON.stringify({challengeId:attemptId})},400],[{body:JSON.stringify({attemptId,challengeId:other})},400],[{body:' '.repeat(513)},400],[{admitted:false},429]]){
  const r=await exercise(options);assert.equal(r.status,expected);assert.equal(r.lookups,0);
 }
 for(const changedAt of [2,3,4]){const r=await exercise({changedAt});assert.equal(r.status,403);assert.equal(r.lookups,changedAt===4?1:0);}
 for(const receipt of [{...positive,status:'confirmation-recorded'},{...positive,attemptId:ownerId},{...positive,challengeId:other},{...positive,retryAuthorized:true},{...positive,accountChangeConfirmed:true},{...positive,historicalOnly:false}]){
  const r=await exercise({receipt});assert.equal(r.status,503);assert.deepEqual(r.data,{status:'unavailable'});
 }
}
console.log('PASS Telegram preparation receipt HTTP: fixed endpoint, scoped admission, historical-only response and stale session denial');


import {createTelegramPreparationReceiptClient} from '../client/proposals/telegram-confirmation-receipt-client.mjs';
{
 const origin='https://fixture.invalid';
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const positive={status:'preparation-recorded',attemptId:other,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
 let current={...session},calls=[],reply=()=>json(positive),refresh=async()=>{};
 const config={enabled:true,origin,getSession:()=>current,ensureSession:()=>refresh(),fetchImpl:async(url,opts)=>{calls.push({url,opts});return reply();}};
 const client=createTelegramPreparationReceiptClient(config),unavailable={status:'unavailable'};
 assert.deepEqual(await createTelegramPreparationReceiptClient({...config,enabled:false}).lookup({attemptId:other}),unavailable);
 for(const input of [{challengeId:other},{attemptId:other,challengeId:other},{attemptId:'invalid'},{attemptId:other,mode:'confirmation'}])assert.deepEqual(await client.lookup(input),unavailable);
 assert.equal(calls.length,0);
 const receipt=await client.lookup({attemptId:other});assert.deepEqual(receipt,positive);assert.ok(Object.isFrozen(receipt));
 assert.equal(calls[0].url,origin+'/telegram/preparation-receipt');assert.deepEqual(JSON.parse(calls[0].opts.body),{attemptId:other});
 assert.equal(calls[0].opts.headers.Authorization,'Bearer '+token);assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[0].opts.cache,'no-store');assert.equal(calls[0].opts.redirect,'error');
 reply=()=>json({...positive,status:'unconfirmed'});assert.deepEqual(await client.lookup({attemptId:other}),{...positive,status:'unconfirmed'});
 for(const v of [{...positive,status:'confirmation-recorded'},{...positive,challengeId:other},{...positive,attemptId:ownerId},{...positive,retryAuthorized:true},{...positive,accountChangeConfirmed:true},{...positive,historicalOnly:false}]){
  reply=()=>json(v);assert.deepEqual(await client.lookup({attemptId:other}),unavailable);
 }
 reply=()=>json({status:'unavailable'},429);assert.deepEqual(await client.lookup({attemptId:other}),unavailable);
 reply=()=>json(positive);refresh=async()=>{current={...session,sessionId:other};};const before=calls.length;assert.deepEqual(await client.lookup({attemptId:other}),unavailable);assert.equal(calls.length,before);
 current={...session};refresh=async()=>{};
 let resolve;reply=()=>new Promise(r=>resolve=r);const pending=client.lookup({attemptId:other});await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,'function');
 assert.deepEqual(await client.lookup({attemptId:other}),unavailable);current={...session,generation:2};client.sync();resolve(json(positive));assert.deepEqual(await pending,unavailable);assert.equal(calls.at(-1).opts.signal.aborted,true);
 current={...session};const cancel=new AbortController();const aborted=client.lookup({attemptId:other},cancel.signal);await new Promise(r=>setImmediate(r));cancel.abort();resolve(json(positive));assert.deepEqual(await aborted,unavailable);
 client.destroy();assert.deepEqual(await client.lookup({attemptId:other}),unavailable);
}
console.log('PASS Telegram preparation receipt browser transport: fixed route, exact opaque reference, historical-only result and session cancellation');


{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.attributes={};this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,f){this.events[k]=f;}
  set innerHTML(v){throw Error('Unsafe HTML');}
 }
 const attemptId='00000000-0000-4000-8000-000000000081';
 const key='pkaajobs:telegram-confirmation-pending:v1:'+ownerId;
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const positive={status:'preparation-recorded',attemptId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 const prepared={status:'challenge',attemptId,challengeId:other,expiresAt:now+60000,details:{operation:'unlink'}};
 const json=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
 function fixture(mode='success'){
  const root=new Element('main'),document={createElement:t=>new Element(t)},values=new Map();
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  let current={...session},locale='en',writes=0,legacy=0,lookups=0,approvals=0,reply=()=>json(positive),resolve;
  const config={enabled:true,requireAttemptBinding:true,allowPreparationReceipt:true,origin:'https://fixture.invalid',document,root,getSession:()=>current,getLocale:()=>locale,ensureSession:async()=>{},now:()=>now,getStorage:()=>storage,getLocks:()=>({request:async(k,o,fn)=>fn({name:k})}),makeId:()=>attemptId,
   prepare:async()=>{legacy++;throw Error('Legacy forbidden');},
   prepareAttempt:async(v)=>{writes++;assert.deepEqual(v,{operation:'unlink',attemptId});assert.equal(values.get(key),JSON.stringify({attemptId,phase:'prepare',challengeId:null}));
    if(mode==='uncertain')return {status:'uncertain'};
    if(mode==='denied')return {status:'denied'};
    if(mode==='wrong')return {...prepared,attemptId:ownerId};
    if(mode==='extra')return {...prepared,extra:true};
    if(mode==='expired')return {...prepared,expiresAt:now};
    if(mode==='details')return {...prepared,details:{operation:'preferences',enabled:false,locale:'en'}};
    if(mode==='hold')return new Promise(r=>resolve=r);
    return prepared;},
   approve:async()=>{approvals++;throw Error('Unexpected approval');},
   fetchImpl:async(url,opts)=>{lookups++;assert.equal(url,'https://fixture.invalid/telegram/preparation-receipt');assert.deepEqual(JSON.parse(opts.body),{attemptId});return reply();}};
  const all=(n=root)=>[n,...n.children.flatMap(c=>all(c))],find=(tag,t)=>all().find(x=>x.tag===tag&&x.textContent===t);
  return {config,root,values,find,counts:()=>({writes,legacy,lookups,approvals}),setSession:s=>{current=s;},setLocale:v=>{locale=v;},setReply:r=>{reply=r;},resolve:v=>resolve(v)};
 }
 const success=fixture();const view=createTelegramConfirmationView(success.config);
 assert.equal(await view.review({operation:'unlink'}),true);assert.equal(success.values.size,0);assert.ok(success.find('button','Confirm this exact operation'));assert.deepEqual(success.counts(),{writes:1,legacy:0,lookups:0,approvals:0});view.destroy();
 for(const mode of ['uncertain','denied','wrong','extra','expired','details']){
  const x=fixture(mode),v=createTelegramConfirmationView(x.config);
  assert.equal(await v.review({operation:'unlink'}),false);assert.equal(x.values.get(key),JSON.stringify({attemptId,phase:'prepare',challengeId:null}));
  assert.equal(await v.review({operation:'unlink'}),false);assert.equal(x.counts().writes,1);assert.equal(x.counts().legacy,0);
  assert.equal(x.find('button','Confirm this exact operation'),undefined);v.destroy();
 }
 const x=fixture('uncertain'),first=createTelegramConfirmationView(x.config);
 await first.review({operation:'unlink'});first.destroy();
 const recovery=createTelegramConfirmationView(x.config),button=()=>x.find('button','Check historical preparation receipt');
 assert.ok(button());await button().events.click();assert.ok(x.find('p','Historical preparation recorded. Recovery remains blocked; do not resubmit.'));
 assert.equal(x.values.size,1);assert.equal(await recovery.review({operation:'unlink'}),false);
 x.setReply(()=>json({...positive,status:'unconfirmed'}));await button().events.click();assert.ok(x.find('p','No preparation receipt observed. Do not resubmit.'));
 x.setReply(()=>json({...positive,retryAuthorized:true}));await button().events.click();assert.ok(x.find('p','Historical receipt unavailable. Recovery remains blocked.'));
 x.setLocale('km');recovery.sync();assert.ok(x.find('button','ពិនិត្យបង្កាន់ដៃរៀបចំប្រវត្តិ'));x.setLocale('zh-Hans');recovery.sync();assert.ok(x.find('button','查询历史准备回执'));
 x.setLocale('en');recovery.sync();const stale=button();x.values.set(key,JSON.stringify({attemptId:ownerId,phase:'prepare',challengeId:null}));const before=x.counts().lookups;await stale.events.click();assert.equal(x.counts().lookups,before);
 assert.equal(x.counts().writes,1);assert.equal(x.counts().approvals,0);recovery.destroy();
 const held=fixture('hold'),h=createTelegramConfirmationView(held.config),pending=h.review({operation:'unlink'});await new Promise(r=>setImmediate(r));held.setSession({...session,generation:2});h.sync();held.resolve(prepared);assert.equal(await pending,false);assert.equal(held.values.size,1);h.destroy();
 const missing=fixture();const m=createTelegramConfirmationView({...missing.config,prepareAttempt:undefined});assert.equal(await m.review({operation:'unlink'}),false);assert.equal(missing.counts().legacy,0);
}
console.log('PASS Telegram attempt-bound browser recovery: reserve before dispatch, exact response binding, no legacy fallback, historical preparation display and persistent lock preservation');


import {createTelegramPreparationHandler} from '../server/proposals/telegram-confirmation-preparation-http.mjs';
{
 const origin='https://fixture.invalid',path='/telegram/prepare-attempt',attemptId='00000000-0000-4000-8000-000000000091';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const input={operation:'preferences',enabled:true,locale:'km',attemptId};
 const positive={status:'challenge',attemptId,challengeId:other,expiresAt:now+60000,details:{operation:'preferences',enabled:true,locale:'km'}};
 async function exercise({body=JSON.stringify(input),result=positive,method='POST',url=origin+path,headers={},actorPatch={},admitted=true,changedAt=0,enabled=true,throws=false,late=false}={}){
  let checks=0,writes=0,admissions=0,time=now;
  const handler=createTelegramPreparationHandler({enabled,origin,now:()=>time,verifySession:async c=>{assert.equal(c,token);return {...actor,...actorPatch,...(++checks===changedAt?{sessionId:other}:{})};},admit:async s=>{admissions++;assert.deepEqual(s,{userId:ownerId,sessionId,role:'candidate',operation:'telegram-preparation-attempt-write'});return admitted;},prepareAttempt:async v=>{writes++;assert.deepEqual(v,{...input,credential:token});assert.ok(Object.isFrozen(v));if(throws)throw Error('Private failure');if(late)time=now+300000;return result;}});
  const r=await handler(new Request(url,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},...(method==='GET'?{}:{body})}));
  return {status:r.status,data:await r.json(),headers:r.headers,writes,admissions};
 }
 const ok=await exercise();assert.equal(ok.status,200);assert.deepEqual(ok.data,positive);assert.equal(ok.writes,1);assert.equal(ok.admissions,1);assert.equal(ok.headers.get('cache-control'),'no-store, private');
 for(const [options,expected] of [[{enabled:false},503],[{method:'GET'},405],[{url:origin+'/telegram/prepare'},404],[{url:origin+path+'?a=b'},400],[{headers:{origin:'https://foreign.invalid'}},403],[{headers:{authorization:'Bearer bad'}},401],[{headers:{'content-type':'text/plain'}},400],[{body:JSON.stringify({...input,credential:token})},400],[{body:JSON.stringify({...input,approved:true})},400],[{body:JSON.stringify({...input,attemptId:'invalid'})},400],[{body:' '.repeat(65537)},400],[{actorPatch:{role:'admin'}},403],[{admitted:false},429],[{changedAt:2},403],[{changedAt:3},403]]){
  const r=await exercise(options);assert.equal(r.status,expected);assert.equal(r.writes,0);
 }
 for(const result of [{...positive,attemptId:ownerId},{...positive,challengeId:attemptId},{...positive,expiresAt:now},{...positive,expiresAt:now+300001},{...positive,details:{...positive.details,locale:'zh'}},{...positive,credential:token},{status:'denied',extra:true},{status:'uncertain'}]){
  const r=await exercise({result});assert.equal(r.status,503);assert.deepEqual(r.data,{status:'uncertain'});assert.equal(r.writes,1);
 }
 for(const opts of [{throws:true},{late:true},{changedAt:4}]){
  const r=await exercise(opts);assert.equal(r.status,503);assert.deepEqual(r.data,{status:'uncertain'});assert.equal(r.writes,1);
 }
 const denied=await exercise({result:{status:'denied'}});assert.equal(denied.status,409);assert.deepEqual(denied.data,{status:'denied'});assert.equal(denied.writes,1);
}
console.log('PASS Telegram preparation submission HTTP: fixed route, exact attempt binding, admission, session revalidation and uncertainty without retries');


import {createTelegramPreparationClient} from '../client/proposals/telegram-confirmation-preparation-client.mjs';
{
 const origin='https://fixture.invalid',attemptId='00000000-0000-4000-8000-000000000092';
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const input={attemptId,operation:'preferences',enabled:true,locale:'km'};
 const positive={status:'challenge',attemptId,challengeId:other,expiresAt:now+60000,details:{operation:'preferences',enabled:true,locale:'km'}};
 const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
 let current={...session},calls=[],reply=()=>json(positive),refresh=async()=>{},time=now;
 const config={enabled:true,origin,getSession:()=>current,ensureSession:()=>refresh(),now:()=>time,fetchImpl:async(url,opts)=>{calls.push({url,opts});return reply();}};
 const client=createTelegramPreparationClient(config),unavailable={status:'unavailable'},uncertain={status:'uncertain'};
 assert.deepEqual(await createTelegramPreparationClient({...config,enabled:false}).prepareAttempt(input),unavailable);
 for(const v of [{...input,attemptId:'invalid'},{...input,approved:true},{...input,credential:token},{...input,enabled:'true'},{...input,locale:'invalid'}])assert.deepEqual(await client.prepareAttempt(v),unavailable);
 assert.equal(calls.length,0);
 const result=await client.prepareAttempt(input);assert.deepEqual(result,positive);assert.ok(Object.isFrozen(result));assert.ok(Object.isFrozen(result.details));
 assert.equal(calls[0].url,origin+'/telegram/prepare-attempt');assert.deepEqual(JSON.parse(calls[0].opts.body),input);assert.equal(calls[0].opts.headers.Authorization,'Bearer '+token);
 assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[0].opts.cache,'no-store');assert.equal(calls[0].opts.redirect,'error');
 for(const v of [{...positive,attemptId:ownerId},{...positive,challengeId:attemptId},{...positive,expiresAt:now},{...positive,expiresAt:now+300001},{...positive,details:{...positive.details,locale:'zh'}},{...positive,secret:'invalid'}]){
  reply=()=>json(v);assert.deepEqual(await client.prepareAttempt(input),uncertain);
 }
 for(const code of [400,401,403,409,429,503]){reply=()=>json({status:'denied'},code);const before=calls.length;assert.deepEqual(await client.prepareAttempt(input),uncertain);assert.equal(calls.length,before+1);}
 reply=()=>{throw Error('Lost response');};assert.deepEqual(await client.prepareAttempt(input),uncertain);
 reply=()=>new Response(' '.repeat(2049),{headers:{'content-type':'application/json'}});assert.deepEqual(await client.prepareAttempt(input),uncertain);
 reply=()=>json(positive);refresh=async()=>{current={...session,sessionId:other};};const before=calls.length;assert.deepEqual(await client.prepareAttempt(input),unavailable);assert.equal(calls.length,before);
 current={...session};refresh=async()=>{};
 let resolve;reply=()=>new Promise(r=>resolve=r);
 const pending=client.prepareAttempt(input);await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,'function');assert.deepEqual(await client.prepareAttempt(input),unavailable);
 current={...session,generation:2};client.sync();resolve(json(positive));assert.deepEqual(await pending,uncertain);assert.equal(calls.at(-1).opts.signal.aborted,true);
 current={...session};const abort=new AbortController();const aborted=client.prepareAttempt(input,abort.signal);await new Promise(r=>setImmediate(r));abort.abort();resolve(json(positive));assert.deepEqual(await aborted,uncertain);
 reply=()=>{time=now+300000;return json(positive);};assert.deepEqual(await client.prepareAttempt(input),uncertain);
 client.destroy();assert.deepEqual(await client.prepareAttempt(input),unavailable);
}
console.log('PASS Telegram preparation submission browser transport: fixed endpoint, exact attempt response, no retries and session cancellation');


import {createTelegramIntegratedConfirmationView} from '../client/proposals/telegram-confirmation-view.mjs';
{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.attributes={};this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,f){this.events[k]=f;}
  set innerHTML(v){throw Error('Unsafe HTML');}
 }
 const attemptId='00000000-0000-4000-8000-000000000093',key='pkaajobs:telegram-confirmation-pending:v1:'+ownerId;
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const prepared={status:'challenge',attemptId,challengeId:other,expiresAt:now+60000,details:{operation:'unlink'}};
 const observed={status:'preparation-recorded',attemptId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
 const fixture=()=>{
  const root=new Element('main'),document={createElement:t=>new Element(t)},values=new Map(),requests=[];
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  let current={...session},preparation=()=>json(prepared),approvals=0;
  const config={enabled:true,document,root,getSession:()=>current,ensureSession:async()=>{},origin:'https://fixture.invalid',now:()=>now,getStorage:()=>storage,getLocks:()=>({request:async(k,o,fn)=>fn({name:k})}),makeId:()=>attemptId,
   approve:async()=>{approvals++;throw Error('No trusted approval');},
   fetchImpl:async(url,opts)=>{
    const body=JSON.parse(opts.body);requests.push({url,body,signal:opts.signal});
    assert.equal(opts.headers.Authorization,'Bearer '+token);
    assert.equal(values.get(key),JSON.stringify({attemptId,phase:'prepare',challengeId:null}));
    if(url.endsWith('/prepare-attempt')){assert.deepEqual(body,{operation:'unlink',attemptId});return preparation();}
    assert.equal(url,'https://fixture.invalid/telegram/preparation-receipt');assert.deepEqual(body,{attemptId});return json(observed);
   }};
  const all=(n=root)=>[n,...n.children.flatMap(c=>all(c))];
  return {config,root,values,requests,find:(tag,t)=>all().find(x=>x.tag===tag&&x.textContent===t),setSession:s=>{current=s;},setPreparation:f=>{preparation=f;},approvals:()=>approvals};
 };
 const a=fixture(),view=createTelegramIntegratedConfirmationView({...a.config,requireAttemptBinding:false,prepareAttempt:()=>{throw Error('Override forbidden');}});
 assert.equal(await view.review({operation:'unlink'}),true);assert.equal(a.requests.length,1);assert.equal(a.values.size,0);assert.ok(a.find('button','Confirm this exact operation'));assert.equal(a.approvals(),0);view.destroy();assert.equal(a.root.children.length,0);
 const b=fixture();b.setPreparation(()=>json({status:'denied'},409));const first=createTelegramIntegratedConfirmationView(b.config);
 assert.equal(await first.review({operation:'unlink'}),false);assert.equal(b.values.size,1);assert.equal(await first.review({operation:'unlink'}),false);assert.equal(b.requests.length,1);first.destroy();
 const recovered=createTelegramIntegratedConfirmationView(b.config);await b.find('button','Check historical preparation receipt').events.click();
 assert.ok(b.find('p','Historical preparation recorded. Recovery remains blocked; do not resubmit.'));assert.equal(b.values.size,1);assert.equal(b.requests.length,2);assert.equal(b.approvals(),0);recovered.destroy();
 const c=fixture();let resolve;c.setPreparation(()=>new Promise(r=>resolve=r));const pendingView=createTelegramIntegratedConfirmationView(c.config),pending=pendingView.review({operation:'unlink'});
 await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,'function');c.setSession({...session,generation:2});pendingView.sync();resolve(json(prepared));assert.equal(await pending,false);assert.equal(c.requests[0].signal.aborted,true);assert.equal(c.values.size,1);pendingView.destroy();
 for(const overrides of [{enabled:false},{approve:undefined},{origin:'http://fixture.invalid'}]){
  const x=fixture(),v=createTelegramIntegratedConfirmationView({...x.config,...overrides});assert.equal(await v.review({operation:'unlink'}),false);assert.equal(x.requests.length,0);assert.equal(x.values.size,0);v.destroy();
 }
}
console.log('PASS Telegram integrated confirmation view: fixed preparation transport, reservation before dispatch, historical recovery and lifecycle cancellation');


import {createTelegramTrustedApprovalSubmission} from '../server/proposals/telegram-trusted-approval-submission.mjs';
{
 const approvalReference='00000000-0000-4000-8000-000000000094';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const input={credential:token,operation:'preferences',enabled:true,locale:'km',challengeId:other};
 const expectedDigest=digest({userId:ownerId,sessionId,role:'candidate',operation:'preferences',enabled:true,locale:'km'});
 const confirmed={status:'confirmed',confirmationId:other,expiresAt:now+60000};
 async function exercise({request=input,patch={},result=confirmed,changedAt=0,enabled=true,throws=false,late=false,missing=false}={}){
  let reads=0,writes=0,checks=0,time=now;
  const submit=createTelegramTrustedApprovalSubmission({enabled,now:()=>time,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},
   resolveApproval:missing?undefined:async(v,c)=>{reads++;assert.equal(c,token);assert.deepEqual(v,{userId:ownerId,sessionId,role:'candidate',operation:'preferences',challengeId:other,operationDigest:expectedDigest});assert.ok(Object.isFrozen(v));return {...v,approvalReference,verified:true,approved:true,revoked:false,source:'explicit-operation-confirmation',approvedAt:now,...patch};},
   confirm:async v=>{writes++;assert.deepEqual(v,{...input,approvalReference});assert.ok(Object.isFrozen(v));if(throws)throw Error('Unconfirmed');if(late)time=now+300000;return result;}});
  return {result:await submit(request),reads,writes,checks};
 }
 const ok=await exercise();assert.deepEqual(ok.result,confirmed);assert.equal(ok.reads,1);assert.equal(ok.writes,1);assert.equal(ok.checks,3);
 for(const request of [{...input,approvalReference},{...input,approved:true},{...input,operationDigest:expectedDigest},{...input,enabled:'true'},{...input,challengeId:'invalid'}]){
  const r=await exercise({request});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.reads,0);assert.equal(r.writes,0);
 }
 for(const patch of [{verified:false},{approved:false},{revoked:true},{source:'browser-click'},{operationDigest:'a'.repeat(64)},{userId:other},{sessionId:other},{challengeId:ownerId},{approvalReference:'invalid'},{approvedAt:now-300000},{approvedAt:now+1},{extra:true}]){
  const r=await exercise({patch});assert.deepEqual(r.result,{status:'denied'});assert.equal(r.writes,0);
 }
 for(const result of [{status:'denied'},{status:'uncertain'},{...confirmed,confirmationId:ownerId},{...confirmed,expiresAt:now},{...confirmed,expiresAt:now+300001},{...confirmed,approvalReference}]){
  const r=await exercise({result});assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.writes,1);
 }
 for(const opts of [{changedAt:3},{late:true},{throws:true}]){
  const r=await exercise(opts);assert.deepEqual(r.result,{status:'uncertain'});assert.equal(r.writes,1);
 }
 const changed=await exercise({changedAt:2});assert.deepEqual(changed.result,{status:'denied'});assert.equal(changed.writes,0);
 for(const opts of [{enabled:false},{missing:true}]){const r=await exercise(opts);assert.deepEqual(r.result,{status:'unavailable'});assert.equal(r.reads,0);assert.equal(r.writes,0);}
}
console.log('PASS Telegram trusted approval submission: independently resolved evidence, exact digest and session, no browser approval flags, post-dispatch uncertainty');

import {createTelegramTrustedApprovalHandler} from '../server/proposals/telegram-trusted-approval-http.mjs';
{
 const origin='https://fixture.invalid',path='/telegram/confirm-challenge';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const input={challengeId:other,operation:'preferences',enabled:true,locale:'km'};
 const confirmed={status:'confirmed',confirmationId:other,expiresAt:now+60000};
 async function exercise({enabled=true,url=origin+path,method='POST',headers={},body=JSON.stringify(input),admitted=true,changedAt=0,result=confirmed,throws=false,late=false}={}){
  let checks=0,admissions=0,writes=0,time=now;
  const handler=createTelegramTrustedApprovalHandler({enabled,origin,now:()=>time,verifySession:async c=>{assert.equal(c,token);return {...actor,...(++checks===changedAt?{sessionId:other}:{})};},admit:async v=>{admissions++;assert.deepEqual(v,{userId:ownerId,sessionId,role:'candidate',operation:'telegram-confirmation-challenge-write'});return admitted;},submitApproval:async v=>{writes++;assert.deepEqual(v,{...input,credential:token});assert.ok(Object.isFrozen(v));if(throws)throw Error('Synthetic lost response');if(late)time=now+60000;return result;}});
  const response=await handler(new Request(url,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},...(method==='GET'?{}:{body})}));
  return {status:response.status,data:await response.json(),headers:response.headers,checks,admissions,writes};
 }
 const ok=await exercise();assert.equal(ok.status,200);assert.deepEqual(ok.data,confirmed);assert.equal(ok.writes,1);assert.equal(ok.admissions,1);assert.equal(ok.checks,4);assert.equal(ok.headers.get('cache-control'),'no-store, private');
 for(const [options,status] of [[{enabled:false},503],[{method:'GET'},405],[{url:origin+'/telegram/preparation-receipt'},404],[{url:origin+path+'?x=1'},400],[{headers:{origin:'https://foreign.invalid'}},403],[{headers:{authorization:'Bearer invalid'}},401],[{body:JSON.stringify({...input,approved:true})},400],[{body:JSON.stringify({...input,approvalReference:ownerId})},400],[{body:JSON.stringify({...input,enabled:'true'})},400],[{body:' '.repeat(65537)},400],[{admitted:false},429],[{changedAt:2},403],[{changedAt:3},403]]){
  const r=await exercise(options);assert.equal(r.status,status);assert.equal(r.writes,0);
 }
 for(const result of [{status:'denied'},{status:'uncertain'},{...confirmed,confirmationId:ownerId},{...confirmed,expiresAt:now},{...confirmed,expiresAt:now+300001},{...confirmed,retryAuthorized:true}]){
  const r=await exercise({result});assert.equal(r.status,503);assert.deepEqual(r.data,{status:'uncertain'});assert.equal(r.writes,1);
 }
 for(const options of [{changedAt:4},{throws:true},{late:true}]){
  const r=await exercise(options);assert.equal(r.status,503);assert.deepEqual(r.data,{status:'uncertain'});assert.equal(r.writes,1);
 }
}
console.log('PASS Telegram trusted approval HTTP: closed gate, authenticated admission, exact confirmation and post-dispatch uncertainty');


import {createTelegramTrustedApprovalClient} from '../client/proposals/telegram-trusted-approval-client.mjs';
{
 const origin='https://fixture.invalid';
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const input={challengeId:other,operation:'preferences',enabled:true,locale:'km'};
 const positive={status:'confirmed',confirmationId:other,expiresAt:now+60000};
 const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
 let current={...session},calls=[],reply=()=>json(positive),refresh=async()=>{},time=now;
 const config={enabled:true,origin,getSession:()=>current,ensureSession:()=>refresh(),now:()=>time,fetchImpl:async(url,opts)=>{calls.push({url,opts});return reply();}};
 const client=createTelegramTrustedApprovalClient(config),unavailable={status:'unavailable'},uncertain={status:'uncertain'};
 assert.deepEqual(await createTelegramTrustedApprovalClient({...config,enabled:false}).approve(input),unavailable);
 for(const v of [{...input,challengeId:'invalid'},{...input,approved:true},{...input,approvalReference:other},{...input,credential:token},{...input,operationDigest:'a'.repeat(64)},{...input,enabled:'true'},{...input,locale:'invalid'}])assert.deepEqual(await client.approve(v),unavailable);
 assert.equal(calls.length,0);
 const result=await client.approve(input);assert.deepEqual(result,positive);assert.ok(Object.isFrozen(result));
 assert.equal(calls[0].url,origin+'/telegram/confirm-challenge');assert.deepEqual(JSON.parse(calls[0].opts.body),input);assert.equal(calls[0].opts.headers.Authorization,'Bearer '+token);
 assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[0].opts.cache,'no-store');assert.equal(calls[0].opts.redirect,'error');
 for(const v of [{...positive,confirmationId:ownerId},{...positive,expiresAt:now},{...positive,expiresAt:now+300001},{...positive,retryAuthorized:true},{...positive,approvalReference:other},{status:'denied'}]){
  reply=()=>json(v);assert.deepEqual(await client.approve(input),uncertain);
 }
 for(const code of [400,401,403,409,429,503]){reply=()=>json({status:'denied'},code);const before=calls.length;assert.deepEqual(await client.approve(input),uncertain);assert.equal(calls.length,before+1);}
 reply=()=>{throw Error('Lost response');};assert.deepEqual(await client.approve(input),uncertain);
 reply=()=>new Response(' '.repeat(1025),{headers:{'content-type':'application/json'}});assert.deepEqual(await client.approve(input),uncertain);
 // A malformed or redirected response cannot establish approval.
 for(const makeResponse of [
  ()=>new Response(JSON.stringify(positive),{headers:{'content-type':'text/plain'}}),
  ()=>new Response('{invalid',{headers:{'content-type':'application/json'}}),
  ()=>new Response(new Uint8Array([0xc3,0x28]),{headers:{'content-type':'application/json'}}),
  ()=>Object.defineProperty(json(positive),'redirected',{value:true}),
  ()=>json({...positive,expiresAt:String(positive.expiresAt)})
 ]){
  reply=makeResponse;const count=calls.length;assert.deepEqual(await client.approve(input),uncertain);assert.equal(calls.length,count+1);
 }
 const preAborted=new AbortController();preAborted.abort();
 const preCount=calls.length;assert.deepEqual(await client.approve(input,preAborted.signal),unavailable);assert.equal(calls.length,preCount);

 reply=()=>json(positive);refresh=async()=>{current={...session,sessionId:other};};const before=calls.length;assert.deepEqual(await client.approve(input),unavailable);assert.equal(calls.length,before);
 current={...session};refresh=async()=>{};
 let resolve;reply=()=>new Promise(r=>resolve=r);
 const pending=client.approve(input);await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,'function');assert.deepEqual(await client.approve(input),unavailable);
 current={...session,generation:2};client.sync();resolve(json(positive));assert.deepEqual(await pending,uncertain);assert.equal(calls.at(-1).opts.signal.aborted,true);
 current={...session};const abort=new AbortController();const aborted=client.approve(input,abort.signal);await new Promise(r=>setImmediate(r));abort.abort();resolve(json(positive));assert.deepEqual(await aborted,uncertain);
 reply=()=>{time=now+60000;return json(positive);};assert.deepEqual(await client.approve(input),uncertain);
 client.destroy();assert.deepEqual(await client.approve(input),unavailable);
}
console.log('PASS Telegram trusted approval browser transport: fixed endpoint, exact confirmation receipt, no client evidence, no retries and session cancellation');


import {createTelegramFullyIntegratedConfirmationView} from '../client/proposals/telegram-confirmation-view.mjs';
{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.attributes={};this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,f){this.events[k]=f;}
  set innerHTML(v){throw Error('Unsafe HTML');}
 }
 const attemptId='00000000-0000-4000-8000-000000000095',confirmationAttempt='00000000-0000-4000-8000-000000000096';
 const key='pkaajobs:telegram-confirmation-pending:v1:'+ownerId;
 const session={owner:ownerId,sessionId,role:'candidate',verified:true,generation:1,accessToken:token};
 const prepared={status:'challenge',attemptId,challengeId:other,expiresAt:now+60000,details:{operation:'preferences',enabled:true,locale:'km'}};
 const confirmed={status:'confirmed',confirmationId:other,expiresAt:now+30000};
 const historical={status:'confirmation-recorded',challengeId:other,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 const input={operation:'preferences',enabled:true,locale:'km'};
 const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
 function fixture(){
  const root=new Element('main'),document={createElement:t=>new Element(t)},values=new Map(),requests=[];
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  let current={...session},count=0,reply=()=>json(confirmed),overrideCalls=0;
  const config={enabled:true,document,root,getSession:()=>current,ensureSession:async()=>{},origin:'https://fixture.invalid',now:()=>now,getStorage:()=>storage,getLocks:()=>({request:async(k,o,fn)=>fn({name:k})}),makeId:()=>count++===0?attemptId:confirmationAttempt,
   approve:async()=>{overrideCalls++;throw Error('Override forbidden');},prepareAttempt:async()=>{overrideCalls++;throw Error('Override forbidden');},requireAttemptBinding:false,
   fetchImpl:async(url,opts)=>{
    const body=JSON.parse(opts.body);requests.push({url,body,signal:opts.signal});assert.equal(opts.headers.Authorization,'Bearer '+token);
    if(url.endsWith('/prepare-attempt')){
     assert.deepEqual(body,{...input,attemptId});assert.equal(values.get(key),JSON.stringify({attemptId,phase:'prepare',challengeId:null}));return json(prepared);
    }
    assert.equal(values.get(key),JSON.stringify({attemptId:confirmationAttempt,phase:'confirm',challengeId:other}));
    if(url.endsWith('/confirm-challenge')){assert.deepEqual(body,{...input,challengeId:other});return reply();}
    assert.equal(url,'https://fixture.invalid/telegram/confirmation-receipt');assert.deepEqual(body,{challengeId:other});return json(historical);
   }};
  const all=(n=root)=>[n,...n.children.flatMap(c=>all(c))];
  return {config,root,values,requests,find:(tag,t)=>all().find(x=>x.tag===tag&&x.textContent===t),setSession:s=>{current=s;},setReply:r=>{reply=r;},overrides:()=>overrideCalls};
 }
 const a=fixture(),v=createTelegramFullyIntegratedConfirmationView(a.config);
 assert.equal(await v.review(input),true);assert.equal(a.requests.length,1);assert.equal(a.values.size,0);
 const stale=a.find('button','Confirm this exact operation');assert.ok(stale);assert.equal(await stale.events.click(),true);assert.equal(a.requests.length,2);assert.equal(a.values.size,0);assert.ok(a.find('p','Confirmation recorded. Account change not yet performed.'));
 await stale.events.click();assert.equal(a.requests.length,2);assert.equal(a.overrides(),0);v.destroy();assert.equal(a.root.children.length,0);
 for(const response of [()=>json({status:'denied'},409),()=>json({...confirmed,confirmationId:ownerId}),()=>json({...confirmed,expiresAt:now+60001}),()=>json({...confirmed,retryAuthorized:true}),()=>{throw Error('Lost response');}]){
  const x=fixture();x.setReply(response);const view=createTelegramFullyIntegratedConfirmationView(x.config);
  assert.equal(await view.review(input),true);assert.equal(await x.find('button','Confirm this exact operation').events.click(),false);
  assert.equal(x.values.get(key),JSON.stringify({attemptId:confirmationAttempt,phase:'confirm',challengeId:other}));assert.equal(await view.review(input),false);assert.equal(x.requests.length,2);assert.equal(x.overrides(),0);view.destroy();
  const reopened=createTelegramFullyIntegratedConfirmationView(x.config);await x.find('button','Check historical confirmation receipt').events.click();
  assert.ok(x.find('p','Historical confirmation recorded. Account change and retry are not authorized by this receipt.'));assert.equal(x.values.size,1);assert.equal(await reopened.review(input),false);assert.equal(x.requests.length,3);reopened.destroy();
 }
 const c=fixture();let resolve;c.setReply(()=>new Promise(r=>resolve=r));const pendingView=createTelegramFullyIntegratedConfirmationView(c.config);
 assert.equal(await pendingView.review(input),true);const pending=c.find('button','Confirm this exact operation').events.click();
 await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,'function');c.setSession({...session,generation:2});pendingView.sync();resolve(json(confirmed));assert.equal(await pending,false);assert.equal(c.requests.at(-1).signal.aborted,true);assert.equal(c.values.size,1);pendingView.destroy();
 for(const overrides of [{enabled:false},{ensureSession:undefined},{origin:'http://fixture.invalid'}]){
  const x=fixture(),view=createTelegramFullyIntegratedConfirmationView({...x.config,...overrides});assert.equal(await view.review(input),false);assert.equal(x.requests.length,0);assert.equal(x.values.size,0);view.destroy();
 }
}
console.log('PASS Telegram fully integrated confirmation interface: fixed preparation and approval transports, exact receipt, persistent recovery, stale event and session cancellation');


import {createTelegramApprovalEvidenceResolver} from '../server/proposals/telegram-approval-evidence-resolver.mjs';
import {generateKeyPairSync as approvalKeys,sign as signApprovalEvidence} from 'node:crypto';
{
 const {publicKey,privateKey}=approvalKeys('ed25519'),foreignKey=approvalKeys('ed25519').privateKey;
 const pem=publicKey.export({type:'spki',format:'pem'});
 const issuer='synthetic-independent-authority',audience='pkaajobs.telegram.explicit-approval.v1';
 const approvalReference='00000000-0000-4000-8000-000000000097';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const scope={userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),challengeId:other};
 const evidence={issuer,audience,...scope,approvalReference,source:'explicit-operation-confirmation',approvedAt:now-1000,expiresAt:now+60000};
 // Independent fixture signer, deliberately not exported by production code.
 const signed=(e,k=privateKey)=>({evidence:e,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,e.issuer,e.audience,e.userId,e.sessionId,e.role,e.operation,e.operationDigest,e.challengeId,e.approvalReference,e.source,e.approvedAt,e.expiresAt]),'utf8'),k).toString('base64url')});
 const expected={...scope,approvalReference,verified:true,approved:true,revoked:false,source:evidence.source,approvedAt:evidence.approvedAt};
 async function exercise({input=scope,envelope=signed(evidence),active=true,changedAt=0,enabled=true,byReference=false,key=pem,late=false,missing=false}={}){
  let reads=0,statusChecks=0,checks=0,time=now;
  const resolver=createTelegramApprovalEvidenceResolver({enabled,issuer,publicKey:key,now:()=>time,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},readEvidence:async (v,credential)=>{reads++;assert.equal(credential,token);assert.ok(Object.isFrozen(v));assert.equal(v.challengeId,other);return envelope;},checkActive:missing?undefined:async (v,credential)=>{statusChecks++;assert.equal(credential,token);assert.ok(Object.isFrozen(v));assert.equal(v.approvalReference,approvalReference);if(late)time=now+60000;return active;}});
  return {result:await (byReference?resolver.verifyApproval:resolver.resolveApproval)(input,token),reads,statusChecks,checks};
 }
 const ok=await exercise();assert.deepEqual(ok.result,expected);assert.ok(Object.isFrozen(ok.result));assert.equal(ok.reads,1);assert.equal(ok.statusChecks,1);assert.equal(ok.checks,2);
 assert.deepEqual((await exercise({byReference:true,input:{...scope,approvalReference}})).result,expected);
 for(const options of [{enabled:false},{key:'invalid'},{missing:true},{input:{...scope,approved:true}},{input:{...scope,approvalReference}},{changedAt:1}]){
  const r=await exercise(options);assert.equal(r.result,null);assert.equal(r.reads,0);
 }
 for(const envelope of [signed(evidence,foreignKey),{...signed(evidence),evidence:{...evidence,expiresAt:now+90000}},signed({...evidence,issuer:'foreign'}),signed({...evidence,audience:'foreign'}),signed({...evidence,userId:other}),signed({...evidence,sessionId:other}),signed({...evidence,role:'employer'}),signed({...evidence,challengeId:ownerId}),signed({...evidence,operationDigest:'a'.repeat(64)}),signed({...evidence,source:'browser-click'}),signed({...evidence,approvedAt:now+1}),signed({...evidence,expiresAt:now}),signed({...evidence,expiresAt:now+300001}),signed({...evidence,extra:true}),{...signed(evidence),signature:'x'.repeat(86)}]){
  const r=await exercise({envelope});assert.equal(r.result,null);assert.equal(r.statusChecks,0);
 }
 for(const options of [{active:false},{active:'true'},{changedAt:2},{late:true}]){
  const r=await exercise(options);assert.equal(r.result,null);assert.equal(r.statusChecks,1);
 }
 const wrongReference=await exercise({byReference:true,input:{...scope,approvalReference:ownerId}});assert.equal(wrongReference.result,null);assert.equal(wrongReference.statusChecks,0);
}
console.log('PASS Telegram independent signed approval resolver: pinned Ed25519 key, exact actor and operation binding, live status, expiry and reference recheck');


import {createTelegramApprovalEvidenceStore} from '../server/proposals/telegram-approval-evidence-store.mjs';
{
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const scope={userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),challengeId:other};
 const approvalReference='00000000-0000-4000-8000-000000000098';
 const evidence={issuer:'synthetic-authority',audience:'pkaajobs.telegram.explicit-approval.v1',...scope,approvalReference,source:'explicit-operation-confirmation',approvedAt:now-1000,expiresAt:now+60000};
 const envelope={evidence,signature:Buffer.alloc(64,1).toString('base64url')};
 const identity={capability:'pkaa_telegram_approval_read',login:'fixture_approval_reader',capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const prefix of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[prefix+flag]=false;
 async function exercise({input=scope,result=envelope,enabled=true,changedAt=0,identityPatch={},badRollback=false,releaseError=false,late=false,check=false}={}){
  const queries=[],releases=[];let checks=0,time=now;
  const store=createTelegramApprovalEvidenceStore({enabled,expectedLogin:identity.login,now:()=>time,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},
   connect:async()=>({query:async(q,args)=>{queries.push({q,args});
    if(q.includes('current_user::text as capability'))return {rows:[{...identity,...identityPatch}]};
    if(q.startsWith('select private.telegram_read_verified_approval'))return {rows:[{envelope:result}]};
    if(q==='rollback'){if(late)time=now+60000;return {command:badRollback?'UNKNOWN':'ROLLBACK'};}
    return {rows:[]};},release:async discard=>{releases.push(discard);if(releaseError)throw Error('Release unavailable');}})});
  const answer=await (check?store.checkActive:store.readEvidence)(input,token);
  return {answer,queries,releases,checks};
 }
 const ok=await exercise();assert.deepEqual(ok.answer,envelope);assert.ok(Object.isFrozen(ok.answer.evidence));assert.deepEqual(ok.releases,[false]);assert.equal(ok.checks,4);
 const q=ok.queries.find(x=>x.q.startsWith('select private.telegram_read_verified_approval'));
 assert.deepEqual(q.args,[sessionId,'candidate','unlink',scope.operationDigest,other,null]);assert.equal(ok.queries.some(x=>x.q==='commit'),false);
 assert.equal(JSON.stringify(ok.queries).includes(token),false);
 const exactRef=await exercise({input:{...scope,approvalReference}});assert.deepEqual(exactRef.answer,envelope);assert.equal(exactRef.queries.find(x=>x.q.startsWith('select private.telegram_read_verified_approval')).args[5],approvalReference);
 for(const input of [{...scope,approved:true},{...scope,approvalReference:'bad'},{...scope,userId:other},{...scope,operationDigest:'bad'}]){
  const r=await exercise({input});assert.equal(r.answer,null);assert.equal(r.queries.length,0);
 }
 for(const result of [null,{...envelope,signature:'invalid'},{...envelope,evidence:{...evidence,challengeId:ownerId}},{...envelope,evidence:{...evidence,expiresAt:now}},{...envelope,evidence:{...evidence,extra:true}}]){
  const r=await exercise({result});assert.equal(r.answer,null);
 }
 for(const opts of [{enabled:false},{changedAt:2},{changedAt:3},{changedAt:4},{badRollback:true},{releaseError:true},{late:true},{identityPatch:{capability:'pkaa_telegram_approval_consume'}}]){
  const r=await exercise(opts);assert.equal(r.answer,null);assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 assert.equal((await exercise({input:evidence,check:true})).answer,true);
 assert.equal((await exercise({input:evidence,check:true,result:null})).answer,false);
 assert.equal((await exercise({input:evidence,check:true,result:{...envelope,evidence:{...evidence,expiresAt:now+50000}}})).answer,false);
}
console.log('PASS Telegram approval evidence store: guarded read, exact scope, rollback, credential isolation and active evidence recheck');


import {createTelegramApprovalEvidenceIngestion} from '../server/proposals/telegram-approval-evidence-ingestion.mjs';
{
 const {publicKey,privateKey}=approvalKeys('ed25519');
 const issuer='synthetic-ingestion-authority',audience='pkaajobs.telegram.explicit-approval.v1';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const approvalReference='00000000-0000-4000-8000-000000000099';
 const e={issuer,audience,userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),challengeId:other,approvalReference,source:'explicit-operation-confirmation',approvedAt:now-1000,expiresAt:now+60000};
 const sign=v=>({evidence:v,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,v.issuer,v.audience,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.challengeId,v.approvalReference,v.source,v.approvedAt,v.expiresAt]),'utf8'),privateKey).toString('base64url')});
 const envelope=sign(e);
 const identity={capability:'pkaa_telegram_approval_record',login:'fixture_approval_recorder',capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const prefix of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[prefix+flag]=false;
 async function exercise({input=envelope,enabled=true,changedAt=0,authorityDenialAt=0,result=true,badCommit=false,releaseError=false,late=false,identityPatch={}}={}){
  let checks=0,active=0,time=now;const queries=[],releases=[];
  const ingest=createTelegramApprovalEvidenceIngestion({enabled,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),expectedLogin:identity.login,now:()=>time,
   verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},checkAuthorityActive:async v=>{assert.ok(Object.isFrozen(v)&&Object.isFrozen(v.evidence));return ++active!==authorityDenialAt;},
   connect:async()=>({query:async(q,args)=>{queries.push({q,args});if(q.includes('current_user::text as capability'))return {rows:[{...identity,...identityPatch}]};if(q.startsWith('select private.telegram_write_verified_approval'))return {rows:[{recorded:result}]};if(q==='commit'){if(late)time=now+60000;return {command:badCommit?'UNKNOWN':'COMMIT'};}if(q==='rollback')return {command:'ROLLBACK'};return {rows:[]};},release:async discard=>{releases.push(discard);if(releaseError)throw Error('Release unavailable');}})});
  return {answer:await ingest(input,token),queries,releases,checks,active};
 }
 const ok=await exercise();assert.deepEqual(ok.answer,{status:'recorded',approvalReference});assert.equal(ok.checks,4);assert.equal(ok.active,2);assert.deepEqual(ok.releases,[false]);
 assert.deepEqual(ok.queries.find(x=>x.q.startsWith('select private.telegram_write_verified_approval')).args,[approvalReference,other,sessionId,'candidate','unlink',e.operationDigest,issuer,envelope.signature,new Date(e.approvedAt).toISOString(),new Date(e.expiresAt).toISOString()]);
 assert.equal(JSON.stringify(ok.queries).includes(token),false);
 for(const input of [{...envelope,evidence:{...e,operation:'link'}},{...envelope,signature:'x'.repeat(86)},sign({...e,source:'browser-click'}),sign({...e,issuer:'foreign'}),sign({...e,expiresAt:now}),sign({...e,approvedAt:now+1}),sign({...e,userId:other}),sign({...e,extra:true})]){
  const r=await exercise({input});assert.equal(r.answer.status,'denied');assert.equal(r.queries.length,0);
 }
 for(const opts of [{changedAt:1},{authorityDenialAt:1},{changedAt:2},{changedAt:3},{authorityDenialAt:2},{result:false},{result:'true'},{identityPatch:{capability:'pkaa_telegram_approval_consume'}}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'denied');assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 for(const opts of [{changedAt:4},{badCommit:true},{releaseError:true},{late:true}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'uncertain');assert.equal(r.queries.filter(x=>x.q==='commit').length,1);
 }
 assert.deepEqual((await exercise({enabled:false})).answer,{status:'unavailable'});
}
console.log('PASS Telegram signature-verified approval ingestion: pinned authority, exact actor, guarded write, expiry, revocation and uncertain commit');


import {createTelegramApprovalConsumptionStore} from '../server/proposals/telegram-approval-consumption-store.mjs';
{
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true};
 const approvalReference='00000000-0000-4000-8000-000000000100';
 const scope={userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),challengeId:other,approvalReference};
 const input={...scope,approvedAt:now-1000};
 const approval={...scope,verified:true,approved:true,revoked:false,source:'explicit-operation-confirmation',approvedAt:input.approvedAt};
 const receipt={status:'confirmed',challengeId:other,confirmationId:other,expiresAt:now+30000};
 const identity={capability:'pkaa_telegram_approval_consume',login:'fixture_approval_consumer',capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const prefix of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[prefix+flag]=false;
 async function exercise({request=input,evidence=approval,result=receipt,enabled=true,changedAt=0,badCommit=false,releaseError=false,late=false,identityPatch={},missing=false}={}){
  let checks=0,verifications=0,time=now;const queries=[],releases=[];
  const store=createTelegramApprovalConsumptionStore({enabled,expectedLogin:identity.login,now:()=>time,verifySession:async c=>{assert.equal(c,token);return ++checks===changedAt?{...actor,sessionId:other}:actor;},
   verifyApproval:missing?undefined:async(v,c)=>{verifications++;assert.deepEqual(v,scope);assert.equal(c,token);assert.ok(Object.isFrozen(v));assert.equal(queries.length,0);return evidence;},
   connect:async()=>({query:async(q,args)=>{queries.push({q,args});if(q.includes('current_user::text as capability'))return {rows:[{...identity,...identityPatch}]};if(q.startsWith('select private.telegram_consume_verified_approval'))return {rows:[{receipt:result}]};if(q==='commit'){if(late)time=now+30000;return {command:badCommit?'UNKNOWN':'COMMIT'};}if(q==='rollback')return {command:'ROLLBACK'};return {rows:[]};},release:async discard=>{releases.push(discard);if(releaseError)throw Error('Release unavailable');}})});
  return {answer:await store.confirmAtomic(request,token),queries,releases,checks,verifications};
 }
 const ok=await exercise();assert.deepEqual(ok.answer,receipt);assert.equal(ok.checks,4);assert.equal(ok.verifications,1);assert.deepEqual(ok.releases,[false]);
 assert.deepEqual(ok.queries.find(x=>x.q.startsWith('select private.telegram_consume_verified_approval')).args,[other,sessionId,'candidate','unlink',scope.operationDigest,approvalReference,new Date(input.approvedAt).toISOString()]);
 assert.equal(JSON.stringify(ok.queries).includes(token),false);assert.equal(ok.queries.some(x=>x.q.includes('telegram_consume_account_confirmation')),false);
 for(const request of [{...input,approved:true},{...input,approvalReference:'invalid'},{...input,operationDigest:'bad'},{...input,userId:other},{...input,approvedAt:now+1}]){
  const r=await exercise({request});assert.equal(r.answer.status,'denied');assert.equal(r.queries.length,0);
 }
 for(const evidence of [null,{...approval,revoked:true},{...approval,verified:false},{...approval,approved:false},{...approval,source:'browser-click'},{...approval,approvalReference:ownerId},{...approval,operationDigest:'a'.repeat(64)},{...approval,approvedAt:now},{...approval,extra:true}]){
  const r=await exercise({evidence});assert.equal(r.answer.status,'denied');assert.equal(r.queries.length,0);
 }
 for(const result of [{status:'denied'},{...receipt,confirmationId:ownerId},{...receipt,expiresAt:now},{...receipt,expiresAt:now+300000},{...receipt,retryAuthorized:true},null]){
  const r=await exercise({result});assert.equal(r.answer.status,'denied');assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 for(const opts of [{changedAt:1},{changedAt:2},{changedAt:3},{identityPatch:{capability:'pkaa_telegram_confirmation_challenge'}}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'denied');assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 for(const opts of [{changedAt:4},{badCommit:true},{releaseError:true},{late:true}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'uncertain');assert.equal(r.queries.filter(x=>x.q==='commit').length,1);
  assert.equal(r.queries.filter(x=>x.q.startsWith('select private.telegram_consume_verified_approval')).length,1);
  assert.deepEqual(r.releases,[opts.badCommit===true]);
  assert.equal(r.queries.some(x=>x.q==='rollback'),opts.badCommit===true);
 }
 const denied=await exercise({result:{status:'denied'}});
 assert.deepEqual(denied.answer,{status:'denied'});
 assert.equal(denied.queries.at(-1).q,'rollback');
 assert.deepEqual(denied.releases,[false]);
 for(const result of [{...receipt,challengeId:ownerId},{...receipt,expiresAt:String(receipt.expiresAt)},{...receipt,approvalReference},null]){
  const r=await exercise({result});assert.equal(r.answer.status,'denied');
  assert.equal(r.queries.at(-1).q,'rollback');assert.deepEqual(r.releases,[true]);
  assert.equal(r.queries.filter(x=>x.q.startsWith('select private.telegram_consume_verified_approval')).length,1);
  assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 for(const opts of [{enabled:false},{missing:true}]){const r=await exercise(opts);assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.length,0);}
}
console.log('PASS Telegram approval consumption store: independent verification, pinned evidence-bound transaction, exact receipt, rollback and uncertain commit');


import {createTelegramEvidenceBoundConfirmation} from '../server/proposals/telegram-evidence-bound-confirmation.mjs';
{
 const {publicKey,privateKey}=approvalKeys('ed25519'),issuer='synthetic-composed-authority',audience='pkaajobs.telegram.explicit-approval.v1',origin='https://fixture.invalid';
 const actor={userId:ownerId,sessionId,role:'candidate',verified:true,active:true},attemptId='00000000-0000-4000-8000-000000000111',approvalReference='00000000-0000-4000-8000-000000000112';
 const hash=digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'});
 const sign=v=>({evidence:v,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,v.issuer,v.audience,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.challengeId,v.approvalReference,v.source,v.approvedAt,v.expiresAt]),'utf8'),privateKey).toString('base64url')});
 const request=(path,body)=>new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
 function fixture({enabled=true,authority=true,forged=false,unknownCommit=false,admitted=true,overrides={}}={}){
  const queries=[],admissions=[],releases=[];let envelope=null,challengeId=null,authorityChecks=0;
  const connect=kind=>async()=>{
   const role={prepare:'pkaa_telegram_confirmation_challenge',read:'pkaa_telegram_approval_read',consume:'pkaa_telegram_approval_consume'}[kind],identity={capability:role,login:'fixture_'+kind,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
   for(const p of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[p+flag]=false;
   return {query:async(q,args)=>{queries.push({kind,q,args});
    if(q.includes('current_user::text as capability'))return {rows:[identity]};
    if(q.startsWith('select private.telegram_prepare_account_attempt')){assert.equal(kind,'prepare');assert.equal(args[0],attemptId);assert.equal(args[5],hash);challengeId=args[1];return {rows:[{receipt:{status:'created',attemptId,challengeId,expiresAt:now+60000}}]};}
    if(q.startsWith('select private.telegram_read_verified_approval')){assert.equal(kind,'read');assert.deepEqual(args.slice(0,5),[sessionId,'candidate','unlink',hash,challengeId]);return {rows:[{envelope}]};}
    if(q.startsWith('select private.telegram_consume_verified_approval')){assert.equal(kind,'consume');assert.deepEqual(args,[challengeId,sessionId,'candidate','unlink',hash,approvalReference,new Date(now).toISOString()]);return {rows:[{receipt:{status:'confirmed',challengeId,confirmationId:challengeId,expiresAt:now+30000}}]};}
    if(q==='commit')return {command:kind==='consume'&&unknownCommit?'UNKNOWN':'COMMIT'};
    if(q==='rollback')return {command:'ROLLBACK'};
    assert.ok(!q.includes('telegram_consume_account_confirmation')&&!q.includes('telegram_prepare_account_confirmation'));return {rows:[]};
   },release:async discard=>{releases.push({kind,discard});}};
  };
  const service=createTelegramEvidenceBoundConfirmation({enabled,origin,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),now:()=>now,verifySession:async c=>{assert.equal(c,token);return actor;},admit:async v=>{admissions.push(v);return admitted;},checkAuthorityActive:async v=>{authorityChecks++;assert.equal(v.challengeId,challengeId);return authority;},connectPreparation:connect('prepare'),preparationLogin:'fixture_prepare',connectRead:connect('read'),readLogin:'fixture_read',connectConsume:connect('consume'),consumeLogin:'fixture_consume',...overrides});
  return {service,queries,admissions,releases,authorityChecks:()=>authorityChecks,async prepare(){const r=await service.prepare(request('/telegram/prepare-attempt',{attemptId,operation:'unlink'}));return {status:r.status,body:await r.json()};},record(){const e={issuer,audience,userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:hash,challengeId,approvalReference,source:'explicit-operation-confirmation',approvedAt:now,expiresAt:now+30000};envelope=sign(e);if(forged)envelope={...envelope,evidence:{...e,expiresAt:now+40000}};},async confirm(extra={}){const r=await service.confirm(request('/telegram/confirm-challenge',{challengeId:challengeId??other,operation:'unlink',...extra}));return {status:r.status,body:await r.json()};}};
 }
 const ok=fixture(),prepared=await ok.prepare();assert.equal(prepared.status,200);assert.equal(prepared.body.status,'challenge');assert.equal(prepared.body.attemptId,attemptId);assert.deepEqual(Object.keys(ok.service).sort(),['confirm','prepare']);
 // No evidence exists merely because a browser prepared and clicked.
 assert.equal((await ok.confirm()).status,503);assert.equal(ok.queries.filter(x=>x.kind==='consume').length,0);
 ok.record();const accepted=await ok.confirm();assert.deepEqual(accepted,{status:200,body:{status:'confirmed',confirmationId:prepared.body.challengeId,expiresAt:now+30000}});
 assert.equal(ok.authorityChecks(),3);assert.equal(ok.queries.filter(x=>x.q.startsWith('select private.telegram_consume_verified_approval')).length,1);
 assert.equal(ok.queries.some(x=>x.kind==='read'&&x.q==='commit'),false);
 assert.equal(JSON.stringify(ok.queries).includes(token),false);
 assert.equal((await ok.confirm({approvalReference})).status,400);
 for(const opts of [{authority:false},{forged:true},{unknownCommit:true}]){
  const f=fixture(opts);assert.equal((await f.prepare()).status,200);f.record();assert.equal((await f.confirm()).status,503);
  assert.equal(f.queries.filter(x=>x.q.startsWith('select private.telegram_consume_verified_approval')).length,opts.unknownCommit?1:0);
 }
 for(const opts of [{enabled:false},{overrides:{readLogin:'fixture_consume'}},{overrides:{checkAuthorityActive:undefined}},{overrides:{publicKey:'invalid'}}]){
  const f=fixture(opts);assert.equal((await f.prepare()).status,503);assert.equal((await f.confirm()).status,503);assert.equal(f.queries.length,0);
 }
 const limited=fixture({admitted:false});assert.equal((await limited.prepare()).status,429);assert.equal(limited.queries.length,0);
}
console.log('PASS Telegram composed evidence-bound confirmation: fixed HTTP, signed scoped lookup, dedicated atomic consumption, no legacy fallback and closed prerequisites');


import {createTelegramAuthorityRevocationVerifier} from '../server/proposals/telegram-authority-revocation-verifier.mjs';
{
 const {publicKey,privateKey}=approvalKeys('ed25519'),issuer='synthetic-revocation-authority',audience='pkaajobs.telegram.authority-revocation.v1';
 const event={issuer,audience,eventId:'00000000-0000-4000-8000-000000000121',challengeId:other,userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),source:'authority-challenge-cancellation',revokedAt:now-1000};
 const sign=(v,key=privateKey)=>({event:v,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,v.issuer,v.audience,v.eventId,v.challengeId,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.source,v.revokedAt]),'utf8'),key).toString('base64url')});
 const opts={enabled:true,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),now:()=>now};
 const verify=createTelegramAuthorityRevocationVerifier(opts),envelope=sign(event);
 const accepted=verify(envelope);assert.deepEqual(accepted,envelope);assert.ok(Object.isFrozen(accepted)&&Object.isFrozen(accepted.event));
 // Verification returns an independent immutable snapshot, not the source object.
 const mutableEvent={...event},mutableEnvelope=sign(mutableEvent),snapshot=verify(mutableEnvelope);
 mutableEvent.challengeId='00000000-0000-4000-8000-000000000123';mutableEnvelope.signature='invalid';
 assert.deepEqual(snapshot,envelope);assert.equal(verify(mutableEnvelope),null);
 // Ed25519 signatures must use canonical unpadded base64url encoding.
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
 const finalIndex=alphabet.indexOf(envelope.signature.at(-1));
 assert.equal(finalIndex%16,0);
 const noncanonical=envelope.signature.slice(0,-1)+alphabet[finalIndex+1];
 assert.deepEqual(Buffer.from(noncanonical,'base64url'),Buffer.from(envelope.signature,'base64url'));
 assert.equal(verify({...envelope,signature:noncanonical}),null);
 assert.equal(verify({...envelope,signature:envelope.signature+'=='}),null);
 assert.deepEqual(verify(sign({...event,revokedAt:now-86400000}))?.event.revokedAt,now-86400000);
 for(const k of ['eventId','challengeId','userId','sessionId','role','operation','operationDigest','revokedAt']){
  const replacement=k==='role'?'employer':k==='operation'?'link':k==='operationDigest'?'a'.repeat(64):k==='revokedAt'?now-2000:'00000000-0000-4000-8000-000000000122';
  assert.equal(verify({...envelope,event:{...event,[k]:replacement}}),null);
 }
 for(const input of [null,{...envelope,extra:true},{...envelope,signature:'invalid'},sign(event,approvalKeys('ed25519').privateKey),sign({...event,issuer:'foreign'}),sign({...event,audience:'pkaajobs.telegram.explicit-approval.v1'}),sign({...event,source:'explicit-operation-confirmation'}),sign({...event,revokedAt:now+1}),sign({...event,revokedAt:-1}),sign({...event,role:'admin'}),sign({...event,operationDigest:'bad'}),sign({...event,eventId:'bad'}),sign({...event,extra:true})])assert.equal(verify(input),null);
 for(const patch of [{enabled:false},{publicKey:'bad'},{publicKey:approvalKeys('ec',{namedCurve:'prime256v1'}).publicKey.export({type:'spki',format:'pem'})},{now:()=>NaN}])assert.equal(createTelegramAuthorityRevocationVerifier({...opts,...patch})(envelope),null);
 // An approval-domain signature must never authorize cancellation.
 const approvalDomain='pkaajobs.telegram.explicit-approval.v1';
 const foreignDomain=signApprovalEvidence(null,Buffer.from(JSON.stringify([approvalDomain,event.issuer,event.audience,event.eventId,event.challengeId,event.userId,event.sessionId,event.role,event.operation,event.operationDigest,event.source,event.revokedAt]),'utf8'),privateKey).toString('base64url');
 assert.equal(verify({...envelope,signature:foreignDomain}),null);
}
console.log('PASS Telegram signed authority cancellation verifier: pinned Ed25519 key, domain separation, exact signed scope, delayed cancellation and fail-closed validation');


import {createTelegramAuthorityRevocationStore} from '../server/proposals/telegram-authority-revocation-store.mjs';
{
 const {publicKey,privateKey}=approvalKeys('ed25519'),issuer='synthetic-cancellation-store',audience='pkaajobs.telegram.authority-revocation.v1';
 const event={issuer,audience,eventId:'00000000-0000-4000-8000-000000000123',challengeId:other,userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),source:'authority-challenge-cancellation',revokedAt:now-86400000};
 const sign=v=>({event:v,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,v.issuer,v.audience,v.eventId,v.challengeId,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.source,v.revokedAt]),'utf8'),privateKey).toString('base64url')});
 const envelope=sign(event),identity={capability:'pkaa_telegram_authority_revoke',login:'fixture_authority_revoke',capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const p of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[p+flag]=false;
 async function exercise({input=envelope,enabled=true,result=true,identityPatch={},badCommit=false,badRollback=false,releaseError=false,clockBack=false,queryError=false}={}){
  const queries=[],releases=[];let time=now;
  const store=createTelegramAuthorityRevocationStore({enabled,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),expectedLogin:identity.login,now:()=>time,
   connect:async()=>({query:async(q,args)=>{queries.push({q,args});
    if(q.includes('current_user::text as capability'))return {rows:[{...identity,...identityPatch}]};
    if(q.startsWith('select private.telegram_apply_authority_revocation')){if(queryError)throw Error('synthetic query failure');return {rows:[{recorded:result}]};}
    if(q==='commit'){if(clockBack)time=now-1;return {command:badCommit?'UNKNOWN':'COMMIT'};}
    if(q==='rollback')return {command:badRollback?'UNKNOWN':'ROLLBACK'};
    return {rows:[]};},release:async discard=>{releases.push(discard);if(releaseError)throw Error('synthetic release failure');}})});
  return {answer:await store.apply(input),queries,releases};
 }
 const ok=await exercise();assert.deepEqual(ok.answer,{status:'recorded',eventId:event.eventId,challengeId:event.challengeId});assert.deepEqual(ok.releases,[false]);
 assert.deepEqual(ok.queries.find(x=>x.q.startsWith('select private.telegram_apply_authority_revocation')).args,[event.eventId,event.challengeId,event.userId,event.sessionId,event.role,event.operation,event.operationDigest,issuer,envelope.signature,new Date(event.revokedAt).toISOString()]);
 assert.equal(ok.queries.some(x=>x.q.includes('set_config')||x.q.includes('telegram_record_authority_revocation')),false);
 assert.equal(JSON.stringify(ok.queries).includes(token),false);
 for(const input of [{...envelope,event:{...event,challengeId:ownerId}},sign({...event,issuer:'foreign'}),sign({...event,revokedAt:now+1}),{...envelope,signature:'invalid'},{...envelope,credential:token}]){
  const r=await exercise({input});assert.equal(r.answer.status,'denied');assert.equal(r.queries.length,0);
 }
 const duplicate=await exercise({result:false});assert.equal(duplicate.answer.status,'unconfirmed');assert.deepEqual(duplicate.releases,[false]);assert.equal(duplicate.queries.some(x=>x.q==='commit'),false);
 for(const opts of [{identityPatch:{clean_context:false}},{identityPatch:{capability:'pkaa_telegram_approval_revoke'}},{identityPatch:{login_super:true}},{result:'true'},{queryError:true},{result:false,badRollback:true}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.some(x=>x.q==='commit'),false);assert.deepEqual(r.releases,[true]);
 }
 for(const opts of [{badCommit:true},{clockBack:true},{releaseError:true}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'uncertain');assert.equal(r.queries.filter(x=>x.q==='commit').length,1);
 }
 assert.equal((await exercise({enabled:false})).answer.status,'unavailable');
}
console.log('PASS Telegram authority revocation transaction store: verified signed event, dedicated clean connection, exact receipt, rollback and uncertain delivery');


import {createTelegramAuthorityRevocationReceiptStore} from '../server/proposals/telegram-authority-revocation-receipt-store.mjs';
{
 const {publicKey,privateKey}=approvalKeys('ed25519'),issuer='synthetic-receipt-authority',audience='pkaajobs.telegram.authority-revocation.v1';
 const event={issuer,audience,eventId:'00000000-0000-4000-8000-000000000124',challengeId:other,userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),source:'authority-challenge-cancellation',revokedAt:now-86400000};
 const sign=v=>({event:v,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,v.issuer,v.audience,v.eventId,v.challengeId,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.source,v.revokedAt]),'utf8'),privateKey).toString('base64url')});
 const envelope=sign(event),receipt={status:'revocation-recorded',eventId:event.eventId,challengeId:event.challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 const identity={capability:'pkaa_telegram_authority_receipt',login:'fixture_authority_receipt',capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const p of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[p+flag]=false;
 async function exercise({input=envelope,enabled=true,result=receipt,identityPatch={},badRollback=false,releaseError=false,clockBack=false,queryError=false}={}){
  const queries=[],releases=[];let time=now;
  const store=createTelegramAuthorityRevocationReceiptStore({enabled,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),expectedLogin:identity.login,now:()=>time,
   connect:async()=>({query:async(q,args)=>{queries.push({q,args});if(q.includes('current_user::text as capability'))return {rows:[{...identity,...identityPatch}]};if(q.startsWith('select private.telegram_read_authority_revocation')){if(queryError)throw Error('synthetic failure');return {rows:[{receipt:result}]};}if(q==='rollback'){if(clockBack)time=now-1;return {command:badRollback?'UNKNOWN':'ROLLBACK'};}return {rows:[]};},release:async discard=>{releases.push(discard);if(releaseError)throw Error('synthetic release failure');}})});
  return {answer:await store.lookup(input),queries,releases};
 }
 const ok=await exercise();assert.deepEqual(ok.answer,receipt);assert.ok(Object.isFrozen(ok.answer));assert.deepEqual(ok.releases,[false]);
 assert.ok(ok.queries.some(x=>x.q==='set transaction isolation level read committed read only'));
 assert.deepEqual(ok.queries.find(x=>x.q.startsWith('select private.telegram_read_authority_revocation')).args,[event.eventId,event.challengeId,event.userId,event.sessionId,event.role,event.operation,event.operationDigest,issuer,envelope.signature,new Date(event.revokedAt).toISOString()]);
 assert.equal(ok.queries.some(x=>x.q==='commit'||x.q.includes('set_config')||x.q.includes('telegram_apply_authority_revocation')),false);
 const missing=await exercise({result:{...receipt,status:'unconfirmed'}});assert.deepEqual(missing.answer,{...receipt,status:'unconfirmed'});assert.deepEqual(missing.releases,[false]);
 assert.equal(ok.queries.at(-1).q,'rollback');
 assert.equal(missing.queries.at(-1).q,'rollback');
 const unavailableReceipt=await exercise({result:{status:'unavailable'}});
 assert.deepEqual(unavailableReceipt.answer,{status:'unavailable'});assert.deepEqual(unavailableReceipt.releases,[false]);
 assert.equal(unavailableReceipt.queries.at(-1).q,'rollback');
 for(const opts of [{queryError:true},{badRollback:true},{identityPatch:{clean_context:false}}]){
  const failed=await exercise(opts);assert.deepEqual(failed.answer,{status:'unavailable'});assert.deepEqual(failed.releases,[true]);
  assert.ok(failed.queries.filter(x=>x.q.startsWith('select private.telegram_read_authority_revocation')).length<=1);
 }
 for(const opts of [{clockBack:true},{releaseError:true}]){
  const failed=await exercise(opts);assert.deepEqual(failed.answer,{status:'unavailable'});assert.deepEqual(failed.releases,[false]);
  assert.equal(failed.queries.at(-1).q,'rollback');
 }
 for(const input of [{...envelope,event:{...event,challengeId:ownerId}},sign({...event,issuer:'foreign'}),{...envelope,signature:'invalid'},{...envelope,credential:token}]){
  const r=await exercise({input});assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.length,0);
 }
 for(const result of [null,{...receipt,eventId:ownerId},{...receipt,challengeId:ownerId},{...receipt,retryAuthorized:true},{...receipt,historicalOnly:false},{...receipt,accountChangeConfirmed:true},{...receipt,signature:envelope.signature},{...receipt,status:'recorded'}]){
  const r=await exercise({result});assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 for(const opts of [{identityPatch:{clean_context:false}},{identityPatch:{capability:'pkaa_telegram_authority_revoke'}},{identityPatch:{login_super:true}},{queryError:true},{badRollback:true},{releaseError:true},{clockBack:true},{enabled:false}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
}
console.log('PASS Telegram authority historical receipt adapter: signed exact event, read-only checkout, strict receipt, no retry or mutation');


import {createTelegramAuthorityRevocationReconciliation} from '../server/proposals/telegram-authority-revocation-reconciliation.mjs';
{
 const {publicKey,privateKey}=approvalKeys('ed25519'),issuer='synthetic-reconciliation-authority',audience='pkaajobs.telegram.authority-revocation.v1';
 const event={issuer,audience,eventId:'00000000-0000-4000-8000-000000000125',challengeId:other,userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),source:'authority-challenge-cancellation',revokedAt:now-1000};
 const sign=v=>({event:v,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,v.issuer,v.audience,v.eventId,v.challengeId,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.source,v.revokedAt]),'utf8'),privateKey).toString('base64url')});
 const envelope=sign(event),receipt={status:'revocation-recorded',eventId:event.eventId,challengeId:event.challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 function fixture({lostCommit=false,writeDenied=false,readError=false,reservationError=false,badReservation=false,overrides={}}={}){
  const queries=[],reservations=[],journal=new Map();let recorded=false;
  const connect=kind=>async()=>{
   const identity={capability:kind==='write'?'pkaa_telegram_authority_revoke':'pkaa_telegram_authority_receipt',login:'fixture_'+kind,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
   for(const p of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[p+flag]=false;
   let pending=false;
   return {query:async(q,args)=>{queries.push({kind,q,args});
    if(q.includes('current_user::text as capability'))return {rows:[identity]};
    if(q.startsWith('select private.telegram_apply_authority_revocation')){assert.equal(kind,'write');pending=!writeDenied;return {rows:[{recorded:pending}]};}
    if(q.startsWith('select private.telegram_read_authority_revocation')){assert.equal(kind,'read');if(readError)throw Error('synthetic read failure');return {rows:[{receipt:{...receipt,status:recorded?'revocation-recorded':'unconfirmed'}}]};}
    if(q==='commit'){assert.equal(kind,'write');if(pending)recorded=true;pending=false;return {command:lostCommit?'UNKNOWN':'COMMIT'};}
    if(q==='rollback'){pending=false;return {command:'ROLLBACK'};}
    assert.ok(!q.includes('set_config'));return {rows:[]};
   },release:async()=>{}};
  };
  // Synthetic reservation only. Production must use durable atomic storage.
  const reserveDelivery=async v=>{reservations.push(v);assert.ok(Object.isFrozen(v));assert.deepEqual(Object.keys(v).sort(),['challengeId','deliveryDigest','eventId']);assert.match(v.deliveryDigest,/^[0-9a-f]{64}$/);
   if(reservationError)throw Error('reservation acknowledgement unavailable');
   if(badReservation)return {...v,status:'reserved',eventId:ownerId};
   const prior=journal.get(v.eventId);
   if(prior)return prior.deliveryDigest===v.deliveryDigest?{...v,status:'existing'}:{status:'conflict'};
   journal.set(v.eventId,v);return {...v,status:'reserved'};
  };
  const options={enabled:true,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),now:()=>now,connectWrite:connect('write'),writeLogin:'fixture_write',connectRead:connect('read'),readLogin:'fixture_read',reserveDelivery,...overrides};
  const writes=()=>queries.filter(x=>x.q.startsWith('select private.telegram_apply_authority_revocation')).length;
  return {service:createTelegramAuthorityRevocationReconciliation(options),restart:()=>createTelegramAuthorityRevocationReconciliation(options),queries,reservations,writes};
 }
 const f=fixture();
 assert.deepEqual(await f.service.reconcile(envelope),{...receipt,status:'unconfirmed'});assert.equal(f.writes(),0);assert.equal(f.reservations.length,0);
 assert.deepEqual(await f.service.deliver(envelope),receipt);assert.equal(f.writes(),1);
 assert.deepEqual(await f.restart().deliver(envelope),receipt);assert.equal(f.writes(),1);
 assert.deepEqual(await f.restart().reconcile(envelope),receipt);assert.equal(f.writes(),1);
 assert.deepEqual(await f.service.deliver(sign({...event,revokedAt:now-2000})),{status:'unavailable'});assert.equal(f.writes(),1);
 assert.equal(f.queries.some(x=>x.kind==='read'&&x.q==='commit'),false);
 for(const opts of [{lostCommit:true},{writeDenied:true},{readError:true}]){
  const a=fixture(opts),expected=opts.readError?{status:'unavailable'}:opts.writeDenied?{...receipt,status:'unconfirmed'}:receipt;
  assert.deepEqual(await a.service.deliver(envelope),expected);assert.equal(a.writes(),1);
  assert.deepEqual(await a.restart().deliver(envelope),expected);assert.equal(a.writes(),1);
 }
 const simultaneous=fixture();await Promise.all([simultaneous.service.deliver(envelope),simultaneous.restart().deliver(envelope)]);assert.equal(simultaneous.writes(),1);assert.deepEqual(await simultaneous.service.reconcile(envelope),receipt);
 for(const opts of [{reservationError:true},{badReservation:true},{overrides:{enabled:false}},{overrides:{readLogin:'fixture_write'}},{overrides:{reserveDelivery:null}}]){
  const a=fixture(opts);assert.deepEqual(await a.service.deliver(envelope),{status:'unavailable'});assert.equal(a.writes(),0);
 }
 const forged=fixture();assert.deepEqual(await forged.service.deliver({...envelope,event:{...event,challengeId:ownerId}}),{status:'unavailable'});assert.equal(forged.queries.length,0);assert.equal(forged.reservations.length,0);
}
console.log('PASS Telegram integrated authority revocation reconciliation: exact signed reservation, single write, historical receipt, restart and uncertain delivery');

// Mandatory independent receipt regression; propagate any failure to CI.
await import('./telegram-authority-receipt-readonly-regression.mjs');

// Mandatory durable admission and receipt-only recovery regression.
await import('./telegram-authority-delivery-orchestration.mjs');


import {createTelegramAuthorityRevocationReservationStore} from '../server/proposals/telegram-authority-revocation-reservation-store.mjs';
{
 const input={eventId:'00000000-0000-4000-8000-000000000126',challengeId:'00000000-0000-4000-8000-000000000127',deliveryDigest:'a'.repeat(64)};
 const receipt={status:'reserved',...input};
 const identity={capability:'pkaa_telegram_authority_reserve',login:'fixture_authority_reserve',capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const p of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[p+flag]=false;
 async function exercise({request=input,result=receipt,enabled=true,badCommit=false,badRollback=false,releaseError=false,identityPatch={},queryError=false,durabilityError=false}={}){
  const queries=[],releases=[];
  const store=createTelegramAuthorityRevocationReservationStore({enabled,expectedLogin:identity.login,connect:async()=>({query:async(q,args)=>{
   queries.push({q,args});
   if(q.includes('current_user::text as capability'))return {rows:[{...identity,...identityPatch}]};
   if(q==="set local synchronous_commit = 'on'"&&durabilityError)throw Error('Durability unavailable');
   if(q.startsWith('select private.telegram_admit_authority_delivery')){if(queryError)throw Error('Reservation unavailable');return {rows:[{receipt:result}]};}
   if(q==='commit')return {command:badCommit?'UNKNOWN':'COMMIT'};
   if(q==='rollback')return {command:badRollback?'UNKNOWN':'ROLLBACK'};
   return {rows:[]};
  },release:async discard=>{releases.push(discard);if(releaseError)throw Error('Release unavailable');}})});
  return {answer:await store.reserveDelivery(request),queries,releases};
 }
 const ok=await exercise();assert.deepEqual(ok.answer,receipt);assert.ok(Object.isFrozen(ok.answer));assert.deepEqual(ok.releases,[false]);
 assert.deepEqual(ok.queries.find(x=>x.q.startsWith('select private.telegram_admit_authority_delivery')).args,[input.eventId,input.challengeId,input.deliveryDigest]);
 assert.ok(ok.queries.findIndex(x=>x.q==="set local synchronous_commit = 'on'")<ok.queries.findIndex(x=>x.q.startsWith('select private.telegram_admit_authority_delivery')));
 assert.equal(ok.queries.filter(x=>x.q==='commit').length,1);
 assert.equal(ok.queries.some(x=>x.q.includes('set_config')||x.q.includes('telegram_apply_authority_revocation')||x.q.includes('telegram_reserve_authority_delivery')),false);
 for(const result of [{...receipt,status:'existing'},{status:'conflict'},{status:'unavailable'}]){
  const r=await exercise({result});assert.deepEqual(r.answer,result);assert.equal(r.queries.some(x=>x.q==='commit'),false);assert.deepEqual(r.releases,[false]);
 }
 for(const request of [null,{...input,eventId:'bad'},{...input,deliveryDigest:'x'.repeat(64)},{...input,extra:true}]){
  const r=await exercise({request});assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.length,0);
 }
 for(const result of [null,{...receipt,eventId:'00000000-0000-4000-8000-000000000128'},{...receipt,deliveryDigest:'b'.repeat(64)},{...receipt,retryAuthorized:true},{status:'reserved'}]){
  const r=await exercise({result});assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 for(const opts of [{enabled:false},{identityPatch:{clean_context:false}},{identityPatch:{capability:'pkaa_telegram_authority_revoke'}},{identityPatch:{login_super:true}},{queryError:true},{durabilityError:true},{result:{...receipt,status:'existing'},badRollback:true}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'unavailable');assert.equal(r.queries.some(x=>x.q==='commit'),false);
 }
 for(const opts of [{badCommit:true},{releaseError:true}]){
  const r=await exercise(opts);assert.equal(r.answer.status,'uncertain');assert.equal(r.queries.filter(x=>x.q==='commit').length,1);
 }
}
console.log('PASS Telegram durable authority reservation store: guarded checkout, synchronous commit, strict receipt, no repeated dispatch on uncertainty');


import {createTelegramDurableAuthorityRevocationReconciliation} from '../server/proposals/telegram-authority-revocation-reconciliation.mjs';
{
 const {publicKey,privateKey}=approvalKeys('ed25519'),issuer='synthetic-durable-authority',audience='pkaajobs.telegram.authority-revocation.v1';
 const event={issuer,audience,eventId:'00000000-0000-4000-8000-000000000129',challengeId:other,userId:ownerId,sessionId,role:'candidate',operation:'unlink',operationDigest:digest({userId:ownerId,sessionId,role:'candidate',operation:'unlink'}),source:'authority-challenge-cancellation',revokedAt:now-1000};
 const sign=v=>({event:v,signature:signApprovalEvidence(null,Buffer.from(JSON.stringify([audience,v.issuer,v.audience,v.eventId,v.challengeId,v.userId,v.sessionId,v.role,v.operation,v.operationDigest,v.source,v.revokedAt]),'utf8'),privateKey).toString('base64url')});
 const envelope=sign(event),receipt={status:'revocation-recorded',eventId:event.eventId,challengeId:event.challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
 function fixture({lostReservation=false,lostWrite=false,releaseFailure=false,writeDenied=false,overrides={}}={}){
  let reserved=null,recorded=false;const queries=[];
  const connect=kind=>async()=>{
   const capability={reserve:'pkaa_telegram_authority_reserve',write:'pkaa_telegram_authority_revoke',read:'pkaa_telegram_authority_receipt'}[kind];
   const identity={capability,login:'fixture_'+kind,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
   for(const p of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[p+flag]=false;
   let pending=null;
   return {query:async(q,args)=>{
    queries.push({kind,q,args});
    if(q.includes('current_user::text as capability'))return {rows:[identity]};
    if(q.startsWith('select private.telegram_admit_authority_delivery')){
     assert.equal(kind,'reserve');assert.equal(args[0],event.eventId);assert.equal(args[1],event.challengeId);assert.match(args[2],/^[0-9a-f]{64}$/);
     const v={eventId:args[0],challengeId:args[1],deliveryDigest:args[2]};
     if(reserved)return {rows:[{receipt:reserved.deliveryDigest===v.deliveryDigest?{status:'existing',...v}:{status:'conflict'}}]};
     pending=v;return {rows:[{receipt:{status:'reserved',...v}}]};
    }
    if(q.startsWith('select private.telegram_apply_authority_revocation')){assert.equal(kind,'write');assert.ok(reserved);pending=!writeDenied;return {rows:[{recorded:pending}]};}
    if(q.startsWith('select private.telegram_read_authority_revocation')){assert.equal(kind,'read');return {rows:[{receipt:{...receipt,status:recorded?'revocation-recorded':'unconfirmed'}}]};}
    if(q==='commit'){
     assert.notEqual(kind,'read');
     if(kind==='reserve'&&pending)reserved=pending;
     if(kind==='write'&&pending)recorded=true;
     pending=null;return {command:(kind==='reserve'&&lostReservation||kind==='write'&&lostWrite)?'UNKNOWN':'COMMIT'};
    }
    if(q==='rollback'){pending=null;return {command:'ROLLBACK'};}
    assert.ok(!q.includes('set_config'));return {rows:[]};
   },release:async()=>{if(kind==='reserve'&&releaseFailure)throw Error('Reservation release unavailable');}};
  };
  const options={enabled:true,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),now:()=>now,connectWrite:connect('write'),writeLogin:'fixture_write',connectRead:connect('read'),readLogin:'fixture_read',connectReserve:connect('reserve'),reserveLogin:'fixture_reserve',...overrides};
  const writes=()=>queries.filter(x=>x.q.startsWith('select private.telegram_apply_authority_revocation')).length;
  return {service:createTelegramDurableAuthorityRevocationReconciliation(options),restart:()=>createTelegramDurableAuthorityRevocationReconciliation(options),queries,writes};
 }
 const ok=fixture();
 assert.deepEqual(await ok.service.reconcile(envelope),{...receipt,status:'unconfirmed'});assert.ok(ok.queries.every(x=>x.kind==='read'));
 assert.deepEqual(await ok.service.deliver(envelope),receipt);assert.equal(ok.writes(),1);
 assert.deepEqual(await ok.restart().deliver(envelope),receipt);assert.equal(ok.writes(),1);
 assert.ok(ok.queries.findIndex(x=>x.kind==='reserve'&&x.q==='commit')<ok.queries.findIndex(x=>x.kind==='write'));
 assert.deepEqual(await ok.service.deliver(sign({...event,revokedAt:now-2000})),{status:'unavailable'});assert.equal(ok.writes(),1);
 for(const opts of [{lostReservation:true},{releaseFailure:true}]){
  const a=fixture(opts);assert.deepEqual(await a.service.deliver(envelope),{status:'unavailable'});assert.equal(a.writes(),0);
  assert.deepEqual(await a.restart().reconcile(envelope),{...receipt,status:'unconfirmed'});assert.equal(a.writes(),0);
  const duplicate=await a.restart().deliver(envelope);assert.equal(duplicate.status,opts.releaseFailure?'unavailable':'unconfirmed');assert.equal(a.writes(),0);
 }
 for(const opts of [{lostWrite:true},{writeDenied:true}]){
  const a=fixture(opts),expected=opts.writeDenied?{...receipt,status:'unconfirmed'}:receipt;
  assert.deepEqual(await a.service.deliver(envelope),expected);assert.deepEqual(await a.restart().deliver(envelope),expected);assert.equal(a.writes(),1);
 }
 for(const overrides of [{enabled:false},{reserveLogin:'fixture_write'},{connectReserve:null},{reserveDelivery:async()=>{throw Error('Forbidden fallback');}}]){
  const a=fixture({overrides});assert.deepEqual(await a.service.deliver(envelope),{status:'unavailable'});assert.equal(a.queries.length,0);
 }
 const forged=fixture();assert.deepEqual(await forged.service.deliver({...envelope,event:{...event,challengeId:ownerId}}),{status:'unavailable'});assert.equal(forged.queries.length,0);
}
console.log('PASS Telegram fixed durable authority reconciliation: committed reservation before dispatch, separate capabilities, no fallback, restart and uncertain delivery');
