import assert from 'node:assert/strict';
import {createTelegramNotificationDispatch as create} from '../server/proposals/telegram-notification-dispatch.mjs';
const eventId='00000000-0000-4000-8000-000000000001',receiptId='00000000-0000-4000-8000-000000000002';
const request={eventId,chatId:999,text:'private'};
let calls=0,claims=0,completions=0;
const claim={status:'claimed',eventId,receiptId,role:'user',authorized:true,chatId:42,kind:'recruitment_status',locale:'en'};
const opts={enabled:true,role:'user',store:{
 claimAtomic:async x=>{claims++;assert.deepEqual(x,{eventId,role:'user'});return claim;},
 completeAtomic:async x=>{completions++;assert.deepEqual(x,{receiptId,role:'user',outcome:'delivered'});return true;}
},deliver:async x=>{calls++;assert.deepEqual(x,{chatId:42,text:'Your application status has changed.'});return {status:'delivered'};}};
assert.deepEqual(await create({...opts,enabled:false})(request),{status:'unavailable'});
assert.deepEqual(await create(opts)({eventId:'invalid'}),{status:'unavailable'});
assert.equal(claims,0);
for(const altered of [{role:'founder'},{kind:'security_alert'},{authorized:false},{chatId:0},{eventId:receiptId}]){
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
console.log('Telegram notification synthetic isolation and delivery boundaries passed');
