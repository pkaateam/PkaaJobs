import assert from 'node:assert/strict';
import {createTelegramNotificationDispatch as create} from '../server/proposals/telegram-notification-dispatch.mjs';
const eventId='00000000-0000-4000-8000-000000000001',receiptId='00000000-0000-4000-8000-000000000002';
const request={eventId,chatId:999,text:'private'};
let calls=0,claims=0,completions=0;
const claim={status:'claimed',eventId,receiptId,role:'user',authorized:true,chatId:42,kind:'recruitment_status',locale:'en'};
const authorize=async input=>({...input,status:'authorized',authorized:true});
const opts={enabled:true,role:'user',store:{
 authorizeDeliveryAtomic:authorize,
 claimAtomic:async x=>{claims++;assert.deepEqual(x,{eventId,role:'user'});return claim;},
 authorizeDeliveryAtomic:async x=>{assert.equal(x.eventId,eventId);assert.equal(x.receiptId,receiptId);return {...x,status:'authorized',authorized:true};},
 completeAtomic:async x=>{completions++;assert.deepEqual(x,{receiptId,role:'user',outcome:'delivered'});return true;}
},deliver:async x=>{calls++;assert.deepEqual(x,{chatId:42,text:'Your application status has changed.'});return {status:'delivered'};}};
assert.deepEqual(await create({...opts,enabled:false})(request),{status:'unavailable'});
assert.deepEqual(await create(opts)({eventId:'invalid'}),{status:'unavailable'});
for(const invalid of [null,[],42,'event',{eventId:[eventId]}])assert.deepEqual(await create(opts)(invalid),{status:'unavailable'});
for(const invalidRole of [['user'],{toString:()=> 'user'},null])assert.deepEqual(await create({...opts,role:invalidRole})(request),{status:'unavailable'});
assert.deepEqual(await create({...opts,store:{...opts.store,authorizeDeliveryAtomic:undefined}})(request),{status:'unavailable'});
assert.equal(claims,0);
for(const altered of [{role:'founder'},{kind:'security_alert'},{authorized:false},{chatId:0},{eventId:receiptId},{receiptId:[receiptId]},{receiptId:null},{kind:['recruitment_status']},{locale:'invalid'},{locale:null},{locale:undefined},{locale:['en']}]){
 assert.deepEqual(await create({...opts,store:{...opts.store,claimAtomic:async()=>({...claim,...altered})}})(request),{status:'uncertain'});
}
assert.equal(calls,0);
assert.deepEqual(await create({...opts,store:{...opts.store,claimAtomic:async()=>({status:'duplicate'})}})(request),{status:'skipped'});
assert.equal(calls,0);
assert.deepEqual(await create(opts)(request),{status:'delivered'});
assert.equal(calls,1);assert.equal(completions,1);
let uncertain=0;
assert.deepEqual(await create({...opts,deliver:async()=>{throw Error('ambiguous');},store:{...opts.store,completeAtomic:async x=>{assert.equal(x.outcome,'uncertain');uncertain++;return true;}}})(request),{status:'uncertain'});
assert.equal(uncertain,1);
assert.deepEqual(await create({...opts,store:{...opts.store,completeAtomic:async()=>false}})(request),{status:'uncertain'});
const founderClaim={...claim,role:'founder',kind:'ci_result'};
const founder={...opts,role:'founder',founderId:43,store:{...opts.store,claimAtomic:async()=>founderClaim},deliver:async()=>{throw Error('must not deliver');}};
assert.deepEqual(await create(founder)(request),{status:'uncertain'});
assert.deepEqual(await create({...founder,founderId:42,deliver:async x=>{assert.deepEqual(x,{chatId:42,text:'Development verification update.'});return {status:'delivered'};},store:{...founder.store,completeAtomic:async x=>{assert.equal(x.role,'founder');return true;}}})(request),{status:'delivered'});
// A durable reservation must suppress duplicate sends even if completion is uncertain.
for(const failure of ['delivered','not_sent','transport_throw','completion_false','completion_throw']){
 let reserved=false,attempts=0,completeCalls=0;
 const dispatch=create({enabled:true,role:'user',store:{
  claimAtomic:async input=>{
   assert.deepEqual(input,{eventId,role:'user'});
   if(reserved)return {status:'duplicate'};
   reserved=true;return {...claim};
  },
  authorizeDeliveryAtomic:async x=>({...x,status:'authorized',authorized:true}),
  authorizeDeliveryAtomic:authorize,
  completeAtomic:async input=>{
   completeCalls++;
   assert.deepEqual(input,{receiptId,role:'user',outcome:failure==='transport_throw'?'uncertain':failure==='not_sent'?'not_sent':'delivered'});
   if(failure==='completion_throw')throw Error('Synthetic completion acknowledgment lost');
   return failure!=='completion_false';
  }
 },deliver:async input=>{
  attempts++;assert.deepEqual(input,{chatId:42,text:'Your application status has changed.'});
  if(failure==='transport_throw')throw Error('Synthetic ambiguous delivery');
  return {status:failure==='not_sent'?'not_sent':'delivered'};
 }});
 const expected=['delivered','not_sent'].includes(failure)?failure:'uncertain';
 const results=await Promise.all([dispatch({eventId}),dispatch({eventId}),dispatch({eventId})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[expected,'skipped','skipped'].sort());
 assert.deepEqual(await dispatch({eventId}),{status:'skipped'});
 assert.equal(attempts,1);assert.equal(completeCalls,1);
}
console.log('PASS notification dispatch: single reservation across concurrent requests and no repeat after uncertain completion');
console.log('Telegram notification synthetic isolation and delivery boundaries passed');

// Fresh authorization is mandatory; denial cannot finalize another attempt.
let blockedTransport=0,blockedCompletion=0;
const guardedStore={...opts.store,claimAtomic:async()=>({...claim}),completeAtomic:async()=>{blockedCompletion++;return true;}};
const guardedDeliver=async()=>{blockedTransport++;return {status:'delivered'};};
assert.deepEqual(await create({...opts,store:{...guardedStore,authorizeDeliveryAtomic:undefined},deliver:guardedDeliver})(request),{status:'unavailable'});
for(const alter of [{status:'denied'},{status:'uncertain'},{receiptId:eventId},{eventId:receiptId},{role:'founder'},{chatId:43},{locale:'km'},{kind:'vacancy_review'},{authorized:false}]){
 const store={...guardedStore,authorizeDeliveryAtomic:async input=>({...input,status:'authorized',authorized:true,...alter})};
 assert.deepEqual(await create({...opts,store,deliver:guardedDeliver})(request),{status:'uncertain'});
}
assert.deepEqual(await create({...opts,store:{...guardedStore,authorizeDeliveryAtomic:async()=>{throw Error('synthetic authorization failure');}},deliver:guardedDeliver})(request),{status:'uncertain'});
assert.equal(blockedTransport,0);assert.equal(blockedCompletion,0);
// The dispatcher must not re-read the mutable claim after awaiting authorization.
const mutable={...claim};
const guarded=create({...opts,store:{...opts.store,claimAtomic:async()=>mutable,authorizeDeliveryAtomic:async input=>{
 mutable.chatId=999;mutable.receiptId=eventId;mutable.locale='zh';
 return authorize(input);
}},deliver:async input=>{assert.deepEqual(input,{chatId:42,text:'Your application status has changed.'});return {status:'delivered'};}});
assert.deepEqual(await guarded(request),{status:'delivered'});
console.log('PASS notification authorization: missing, denied, ambiguous and substituted authorization cannot send or finalize');
