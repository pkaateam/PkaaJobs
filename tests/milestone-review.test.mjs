import test from 'node:test';
import assert from 'node:assert/strict';
import {searchTalent,reviewQueue} from '../server/proposals/community-review.mjs';
import {internationalVacancy} from '../client/proposals/international-vacancy.mjs';

const employer={id:'e',role:'employer',live:true,verified:true,company:'a'};
const candidate={id:'c',role:'candidate',live:true}, peer={...candidate,id:'p'};
const mod={id:'m',role:'moderator',live:true};
const grant={company:'a',consent:true,revoked:false,from:10,until:20};
const profile={alias:'T1',active:true,publicSkills:['SQL','Accounting'],email:'private@example.invalid',grant};
test('029 exposes only alias and matched skill',()=>{
 assert.deepEqual(searchTalent(employer,[profile],' sql ',10),[{alias:'T1',matchedSkill:'sql'}]);
 assert.deepEqual(searchTalent(employer,[profile],'sq',11),[]);
});
test('029 denies stale or unverified employers',()=>{
 for(const who of [candidate,{...employer,live:false},{...employer,verified:false}])
  assert.throws(()=>searchTalent(who,[profile],'SQL',11));
});
test('029 enforces opt-in, organization scope, revocation and expiry',()=>{
 for(const patch of [{company:'b'},{consent:false},{revoked:true},{revoked:undefined},{from:12},{until:11}])
  assert.deepEqual(searchTalent(employer,[{...profile,grant:{...grant,...patch}}],'SQL',11),[]);
 assert.deepEqual(searchTalent(employer,[{...profile,grant:null}],'SQL',11),[]);
});
test('047 hides pending and flagged posts and requires independent review',()=>{
 const q=reviewQueue(),id=q.submit(candidate,'Meetup');
 assert.deepEqual(q.feed(peer),[]);
 assert.throws(()=>q.transition({...mod,id:'c'},id,'approve'));
 assert.throws(()=>q.transition(candidate,id,'approve'));
 q.transition(mod,id,'approve');
 assert.deepEqual(q.feed(peer),[{id,text:'Meetup'}]);
 q.transition(peer,id,'report');
 assert.deepEqual(q.feed(peer),[]);
 assert.throws(()=>q.transition({...mod,id:'p'},id,'approve'));
 q.transition(mod,id,'reject');
 assert.throws(()=>q.transition(mod,id,'approve'));
});
test('047 withdrawal is owner-only and terminal',()=>{
 const q=reviewQueue(),id=q.submit(candidate,'Event');
 assert.throws(()=>q.transition(peer,id,'withdraw'));
 q.transition(candidate,id,'withdraw');
 assert.throws(()=>q.transition(mod,id,'approve'));
 assert.throws(()=>q.feed({...peer,live:false}));
});
const interaction={id:'i',candidate:'c',completed:true,company:'a'};
test('048 verifies participation, completion and rating',()=>{
 const q=reviewQueue();
 for(const stars of [0,6,1.5,'2']) assert.throws(()=>q.submit(candidate,'OK',{interaction,stars}));
 assert.throws(()=>q.submit(peer,'OK',{interaction,stars:3}));
 assert.throws(()=>q.submit(candidate,'OK',{interaction:{...interaction,completed:false},stars:3}));
});
test('048 prevents duplicate reviews and hides identity',()=>{
 const q=reviewQueue(),r={interaction,stars:4},id=q.submit(candidate,'Useful',r);
 assert.deepEqual(q.feed(peer),[]);
 q.transition(mod,id,'approve');
 assert.deepEqual(q.feed(peer),[{id,text:'Useful',company:'a',stars:4}]);
 q.transition(candidate,id,'withdraw');
 assert.throws(()=>q.submit(candidate,'Again',r));
 assert.deepEqual(q.feed(peer),[]);
});
const job={published:true,country:'SG',monthlyPay:5000,currency:'SGD',titles:{en:'Analyst','zh-Hans':'分析师'},sponsorship:'unknown'};
test('055 signals missing translation and never infers sponsorship',()=>{
 const card=internationalVacancy(job,'km');
 assert.equal(card.titleLocale,'en');assert.equal(card.sponsorship,'unknown');
 assert.equal(internationalVacancy(job,'zh-Hans').title,'分析师');
});
test('055 preserves currency across three markets and locales',()=>{
 for(const [country,currency] of [['KH','KHR'],['TH','THB'],['SG','SGD']])
 for(const locale of ['km','en','zh-Hans']){
  const card=internationalVacancy({...job,country,currency},locale);
  assert.ok(card.country);assert.ok(card.monthlyPay.includes(currency));
 }
});
test('055 rejects unpublished and inconsistent vacancies',()=>{
 for(const change of [{country:'XX'},{currency:'USD'},{monthlyPay:0},{published:false},{titles:{}},{sponsorship:'guaranteed'}])
  assert.throws(()=>internationalVacancy({...job,...change},'en'));
});
