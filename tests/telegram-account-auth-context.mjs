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
