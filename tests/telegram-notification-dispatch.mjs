import assert from 'node:assert/strict';
import {createTelegramNotificationDispatch as create} from '../server/proposals/telegram-notification-dispatch.mjs';
const eventId='00000000-0000-4000-8000-000000000001',receiptId='00000000-0000-4000-8000-000000000002';
const request={eventId,chatId:999,text:'private'};
let calls=0,claims=0,completions=0;
const claim={status:'claimed',eventId,receiptId,role:'user',authorized:true,chatId:42,kind:'recruitment_status',locale:'en'};
const authorize=async input=>({...input,status:'authorized',authorized:true});
const opts={enabled:true,role:'user',store:{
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

import {createTelegramNotificationTransactionStore} from '../server/proposals/telegram-notification-transaction-store.mjs';
{
 const make=(role='user',failure='')=>{
  const calls=[],released=[];const cap='pkaa_telegram_'+role+'_notice',login='fixture_'+role;
  const identity={capability:cap,login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
  for(const prefix of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[prefix+flag]=false;
  const fixture={...claim,role,chatId:role==='founder'?99:42,kind:role==='founder'?'ci_result':'recruitment_status'};
  const client={query:async(q,p)=>{calls.push([q,p]);if(q.includes('current_user::text'))return {rows:[failure==='identity'?{...identity,extra_login_memberships:true}:identity]};if(q==='commit'){if(failure==='commit')throw Error('ambiguous');return {command:'COMMIT'};}if(q.includes('_notice_claim('))return {rows:[{result:failure==='substitution'?{...fixture,eventId:receiptId}:fixture}]};if(q.includes('_notice_decide('))return {rows:[{result:{...fixture,status:'authorized',...(failure==='authorization-substitution'?{chatId:fixture.chatId+1}:failure==='authorization-extra'?{private:'unexpected'}:{})}}]};if(q.includes('_notice_complete('))return {rows:[{result:failure==='completion-malformed'?'true':true}]};return {};},release:async discard=>{released.push(discard);}};
  return {store:createTelegramNotificationTransactionStore({enabled:true,role,founderId:99,expectedLogin:login,connect:async()=>client}),calls,released,fixture};
 };
 for(const role of ['user','founder']){
  const {store,calls,released,fixture}=make(role);
  assert.deepEqual(await store.claimAtomic({eventId,role:role==='user'?'founder':'user'}),{status:'uncertain'});assert.equal(calls.length,0);
  const reserved=await store.claimAtomic({eventId,role});assert.deepEqual(reserved,fixture);
  const {status,authorized,...scope}=reserved;
  assert.equal((await store.authorizeDeliveryAtomic(scope)).status,'authorized');
  assert.equal(await store.completeAtomic({receiptId,role,outcome:'delivered'}),true);
  assert.deepEqual(released,[false,false,false]);
  const statements=calls.filter(([q])=>q.includes(' as result'));
  assert.equal(statements.length,3);assert.ok(statements.every(([q])=>q.includes('telegram_'+role+'_notice_')));
  if(role==='founder'){assert.deepEqual(statements[0][1],[eventId,99]);assert.equal(statements[1][1].at(-1),99);}
 }
 for(const failure of ['identity','commit','substitution']){
  const {store,calls,released}=make('user',failure);
  assert.deepEqual(await store.claimAtomic({eventId,role:'user'}),{status:'uncertain'});
  assert.deepEqual(released,[true]);
  assert.equal(calls.filter(([q])=>q.includes('_notice_claim(')).length,failure==='identity'?0:1);
  assert.equal(calls.filter(([q])=>q==='rollback').length,failure==='substitution'?1:0);
  assert.equal(calls.filter(([q])=>q==='commit').length,failure==='commit'?1:0);
 }
 // A lost authorization commit must not produce a transport permission.
 // An ambiguous authorization must not roll back or retry the attempted commit.
 for(const role of ['user','founder']){
  const {store,calls,released,fixture}=make(role,'commit');
  const {status,authorized,...scope}=fixture;
  assert.deepEqual(await store.authorizeDeliveryAtomic(scope),{status:'uncertain'});
  assert.equal(calls.filter(([q])=>q.includes('_notice_decide(')).length,1);
  assert.equal(calls.filter(([q])=>q==='commit').length,1);
  assert.equal(calls.filter(([q])=>q==='rollback').length,0);
  assert.deepEqual(released,[true]);
  assert.equal(await store.completeAtomic({receiptId,role,outcome:'delivered'}),false);
  assert.equal(calls.filter(([q])=>q.includes('_notice_complete(')).length,1);
  assert.equal(calls.filter(([q])=>q==='commit').length,2);
  assert.equal(calls.filter(([q])=>q==='rollback').length,0);
  assert.deepEqual(released,[true,true]);
 }
 for(const role of ['user','founder']){
  for(const failure of ['authorization-substitution','authorization-extra']){
   const {store,calls,released}=make(role,failure);
   const {status,authorized,...scope}=await store.claimAtomic({eventId,role});
   assert.deepEqual(await store.authorizeDeliveryAtomic(scope),{status:'uncertain'});
   assert.deepEqual(released,[false,true]);
   assert.equal(calls.filter(([q])=>q.includes('_notice_decide(')).length,1);
   assert.equal(calls.at(-1)[0],'rollback');
   assert.equal(calls.filter(([q])=>q.includes('_notice_complete(')).length,0);
  }
  const {store,calls,released}=make(role,'completion-malformed');
  assert.equal(await store.completeAtomic({receiptId,role,outcome:'delivered'}),false);
  assert.deepEqual(released,[true]);
  assert.equal(calls.at(-1)[0],'rollback');
  assert.equal(calls.filter(([q])=>q.includes('_notice_complete(')).length,1);
 }
}
console.log('PASS review notification transaction store: fixed bot scope, exact result binding, commit acknowledgment and fail-closed checkout');

 // Exercise the actual dispatcher + actual transaction adapter with a
 // synthetic SQL connection. No production database or Telegram transport.
{
 for(const [role,kind,locale,expectedText] of [
  ['founder','ci_result','en'],['user','recruitment_status','en'],
  ['user','candidate_submission','en','Your application was submitted.'],
  ['user','candidate_submission','km','ពាក្យសុំការងាររបស់អ្នកត្រូវបានដាក់ស្នើរួចហើយ។'],
  ['user','candidate_submission','zh','您的申请已提交。']
 ]){
  for(const mode of ['success','claim-commit-lost','authorization-commit-lost','completion-commit-lost','expired','substituted-expiry','duplicate']){
   const founderId=99,login='fixture_'+role,cap='pkaa_telegram_'+role+'_notice';
   const identity={capability:cap,login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
   for(const prefix of ['capability_','login_'])for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])identity[prefix+flag]=false;
   const fixture={...claim,role,chatId:role==='founder'?founderId:42,kind,locale};
   const phases=[],discarded=[];let attempts=0;
   const connect=async()=>{
    let phase;
    return {query:async(q,p)=>{
     if(q.includes('current_user::text'))return {rows:[identity]};
     if(q.includes('_notice_claim(')){phase='claim';phases.push(phase);return {rows:[{result:mode==='duplicate'?{status:'skipped'}:fixture}]};}
     if(q.includes('_notice_decide(')){phase='authorization';phases.push(phase);return {rows:[{result:mode==='expired'||mode==='substituted-expiry'?{status:'not_sent',receiptId:mode==='substituted-expiry'?eventId:receiptId,eventId,role}:{...fixture,status:'authorized'}}]};}
     if(q.includes('_notice_complete(')){phase='completion';phases.push(phase);assert.deepEqual(p,[receiptId,'delivered']);return {rows:[{result:true}]};}
     if(q==='commit'){if(mode===phase+'-commit-lost')throw Error('Commit acknowledgment lost');return {command:'COMMIT'};}
     return {};
    },release:async discard=>{discarded.push(discard);}};
   };
   const store=createTelegramNotificationTransactionStore({enabled:true,role,founderId,expectedLogin:login,connect});
   const dispatch=create({enabled:true,role,founderId,store,deliver:async v=>{attempts++;assert.equal(v.chatId,fixture.chatId);if(expectedText)assert.deepEqual(v,{chatId:42,text:expectedText});return {status:'delivered'};}});
   const expected=mode==='success'?'delivered':mode==='expired'?'not_sent':mode==='duplicate'?'skipped':'uncertain';
   assert.deepEqual(await dispatch({eventId}),{status:expected},role+':'+mode);
   assert.equal(attempts,['success','completion-commit-lost'].includes(mode)?1:0);
   assert.deepEqual(phases,['claim',...(['duplicate','claim-commit-lost'].includes(mode)?[]:['authorization']),...(['success','completion-commit-lost'].includes(mode)?['completion']:[])]);
   assert.equal(discarded.filter(Boolean).length,mode.endsWith('-commit-lost')||mode==='substituted-expiry'?1:0);
  }
 }
}
console.log('PASS integrated notification adapter and dispatcher: committed expiry, ambiguous claim/authorization/completion, cross-role binding and no unconfirmed send');
