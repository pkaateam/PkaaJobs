import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createTelegramAccountLinkComposition} from '../server/proposals/telegram-account-link-composition.mjs';

const now=Date.parse('2026-12-16T00:00:00Z');
const botToken='123456:synthetic-token-not-a-real-credential';
const accessToken='header.syntheticpayload.signature';
const userId='00000000-0000-4000-8000-000000000001';
const sessionId='00000000-0000-4000-8000-000000000002';
const confirmationId='00000000-0000-4000-8000-000000000003';
const otherId='00000000-0000-4000-8000-000000000004';
const init=new URLSearchParams({user:JSON.stringify({id:123456,is_bot:false}),auth_date:String(now/1000)});
const signed=[...init].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
init.set('hash',createHmac('sha256',createHmac('sha256','WebAppData').update(botToken).digest()).update(signed).digest('hex'));
const initData=init.toString();
const credential={sub:userId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:now/1000+3600};
const evidence={ownerId:userId,sessionId,role:'candidate',active:true,reauthenticationVerified:true,reauthenticatedAt:now-1000};
const confirmations=new Set();
const links=new Map(),replays=new Set();
const consumed=[];
const options={
 enabled:true,userBotToken:botToken,now:()=>now,
 verifyCredential:async token=>{assert.equal(token,accessToken);return credential;},
 readRoles:async()=>({ownerId:userId,roles:['candidate']}),
 readSessionEvidence:async scope=>({...evidence,...scope}),
 consumeConfirmation:async value=>{
  consumed.push(value);
  if(value.confirmationId!==confirmationId||value.userId!==userId||value.sessionId!==sessionId||value.role!=='candidate')return false;
  const key=[value.confirmationId,value.operation,value.telegramUserId||''].join(':');
  if(confirmations.has(key))return false;
  confirmations.add(key);return true;
 },
 store:{
  linkAtomic:async value=>{
   if(links.has(value.userId)||[...links.values()].includes(value.telegramUserId)||replays.has(value.replayKey))return 'denied';
   links.set(value.userId,value.telegramUserId);replays.add(value.replayKey);return 'linked';
  },
  unlinkAtomic:async value=>links.delete(value.userId)?'unlinked':'denied'
 }
};
const compose=createTelegramAccountLinkComposition(options);
assert.deepEqual(await createTelegramAccountLinkComposition({...options,enabled:false})({
 operation:'link',accessToken,initData,confirmationId
 }),{status:'unavailable'});
assert.deepEqual(await compose({operation:'link',accessToken,initData,confirmationId,confirmation:true}),{status:'denied'});
assert.equal(consumed.length,0,'unknown client confirmation fields must not be accepted');
assert.deepEqual(await compose({operation:'link',accessToken,initData,confirmationId}),{status:'linked'});
assert.equal(links.get(userId),'123456');
assert.deepEqual(consumed.at(-1),{confirmationId,userId,sessionId,role:'candidate',operation:'link',telegramUserId:'123456'});
assert.deepEqual(await compose({operation:'link',accessToken,initData,confirmationId}),{status:'denied'});
assert.deepEqual(await compose({operation:'unlink',accessToken,confirmationId}),{status:'unlinked'});
assert.equal(links.has(userId),false);
assert.deepEqual(await compose({operation:'unlink',accessToken,confirmationId}),{status:'denied'});
assert.deepEqual(await compose({operation:'link',accessToken,initData:'tampered',confirmationId}),{status:'denied'});
const badConsent=createTelegramAccountLinkComposition({...options,consumeConfirmation:async()=>false});
assert.deepEqual(await badConsent({operation:'link',accessToken,initData,confirmationId}),{status:'denied'});
assert.equal(links.has(userId),false);
const admin=createTelegramAccountLinkComposition({...options,readRoles:async()=>({ownerId:userId,roles:['admin']})});
assert.deepEqual(await admin({operation:'link',accessToken,initData,confirmationId}),{status:'denied'});
assert.deepEqual(await compose({operation:'link',accessToken,initData,confirmationId:otherId}),{status:'denied'});
console.log('PASS Telegram account-link composition: provider-verified session, recent reauthentication, Telegram initData HMAC, explicit one-time confirmation, candidate/employer-only context and atomic store contract');
