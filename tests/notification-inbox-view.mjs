import assert from 'node:assert/strict';
import {createNotificationInboxView} from '../client/proposals/notification-inbox-view.mjs';
const owner='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002',id='20000000-0000-4000-8000-000000000001';
const time='2026-12-04T00:00:00.000Z';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.events={};this.textContent='';this.value='';this.checked=false;this.disabled=false;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
 get isConnected(){return all().includes(this);}
 set innerHTML(_){throw Error('Unsafe HTML');}
}
const root=new Element('root'),document={createElement:t=>new Element(t)};
const all=(n=root)=>[n,...n.children.flatMap(x=>all(x))];
const node=(tag,text)=>all().find(n=>n.tag===tag&&(text===undefined||n.textContent===text));
let session={owner,generation:1,role:'employer',verified:true},calls=[],clears=0,read=false,mode='normal';
const notice={id,title:'<img onerror=alert(1)>',message:'Private notification text',type:'vacancy_review',created_at:time,read_at:null};
const page=()=>({items:[{...notice,read_at:read?time:null}],visibleUnread:read?0:1,hasMore:false});
const inbox={clear(){clears++;},async list(filters){calls.push(['list',filters]);if(mode==='error')throw Error('Unavailable');if(mode==='invalid')return {...page(),visibleUnread:99};return page();},async markRead(value){calls.push(['read',value]);if(mode==='uncertain')throw Error('Unconfirmed');read=true;}};
const config={document,root,getSession:()=>session,inbox};
const disabled=createNotificationInboxView(config);
assert.equal(disabled.mount(),false);assert.equal(calls.length,0);assert.equal(node('button'),undefined);
const view=createNotificationInboxView({...config,enabled:true});
assert.equal(view.mount(),true);
assert.equal(root.children[0].attributes.lang,'en');
assert.equal(node('h2').textContent,'Notifications');
assert.equal(node('select').children.length,5);
assert.equal(all().find(n=>n.attributes.role==='status').attributes['aria-live'],'polite');
await node('button','Refresh').events.click();
assert.deepEqual(calls.at(-1),['list',{category:null,unread:false}]);
assert.ok(node('p','Unread on this page: 1'));
assert.equal(node('strong').textContent,notice.title);
assert.equal(node('strong').children.length,0);
assert.ok(node('p',notice.message));
node('select').value='vacancy_review';
await node('select').events.change();
assert.deepEqual(calls.at(-1),['list',{category:'vacancy_review',unread:false}]);
node('input').checked=true;
await node('input').events.change();
assert.deepEqual(calls.at(-1),['list',{category:'vacancy_review',unread:true}]);
node('input').checked=false;await node('input').events.change();
const staleRead=node('button','Mark as read');
await staleRead.events.click();
assert.deepEqual(calls.slice(-2),[['read',id],['list',{category:'vacancy_review',unread:false}]]);
assert.ok(node('p','Unread on this page: 0'));
assert.equal(node('button','Mark as read'),undefined);
const count=calls.length;await staleRead.events.click();assert.equal(calls.length,count);
read=false;await node('button','Refresh').events.click();
mode='uncertain';await node('button','Mark as read').events.click();
assert.ok(node('p','Read status not confirmed. Refresh to check.'));
assert.equal(node('strong'),undefined);assert.equal(node('button','Refresh').disabled,false);
mode='invalid';await node('button','Refresh').events.click();
assert.ok(node('p','Notifications unavailable. Refresh to retry.'));assert.equal(node('strong'),undefined);
mode='normal';view.mount('km');assert.equal(root.children[0].attributes.lang,'km');assert.equal(node('h2').textContent,'ការជូនដំណឹង');
view.mount('zh-Hans');assert.equal(root.children[0].attributes.lang,'zh-Hans');assert.equal(node('h2').textContent,'通知');
session={...session,role:'candidate',generation:2};view.mount('en');await node('button','Refresh').events.click();
const oldButton=node('button','Mark as read');
let resolve;inbox.list=()=>new Promise(r=>{resolve=r;});
const pending=node('button','Refresh').events.click();
session={owner:other,generation:3,role:'employer',verified:true};
resolve(page());await pending;
assert.equal(root.children.length,0);
const prior=calls.length;await oldButton.events.click();assert.equal(calls.length,prior);
session=null;assert.equal(view.mount(),false);assert.equal(node('button'),undefined);
view.reset();assert.equal(root.children.length,0);assert.ok(clears>0);
// Advanced inbox actions require explicit confirmation, never mark unseen records,
 // and distinguish the bounded account badge from visible unread counts.
session={owner,generation:4,role:'employer',verified:true};read=false;
let bulkCalls=0,accountCount={count:100,hasMore:true},bulkFailure=false;
const advancedInbox={...inbox,list:async()=>page(),unreadCount:async()=>accountCount,markVisibleRead:async options=>{assert.deepEqual(options,{confirmed:true});bulkCalls++;if(bulkFailure)return {marked:0};read=true;accountCount={count:99,hasMore:false};return {marked:1};}};
const advancedView=createNotificationInboxView({...config,inbox:advancedInbox,enabled:true});
advancedView.mount('en');await node('button','Refresh').events.click();
assert.ok(node('p','Unread in account: 100+'));assert.ok(node('p','Unread on this page: 1'));
const bulk=node('button','Mark visible notifications as read');await bulk.events.click();assert.equal(bulkCalls,0);
await node('button','Cancel').events.click();assert.equal(bulkCalls,0);assert.equal(node('button','Confirm marking visible notifications as read'),undefined);
await node('button','Mark visible notifications as read').events.click();
const confirm=node('button','Confirm marking visible notifications as read');await confirm.events.click();
assert.equal(bulkCalls,1);assert.ok(node('p','Unread in account: 99'));assert.ok(node('p','Unread on this page: 0'));
await confirm.events.click();assert.equal(bulkCalls,1);
read=false;bulkFailure=true;await node('button','Refresh').events.click();
await node('button','Mark visible notifications as read').events.click();await node('button','Confirm marking visible notifications as read').events.click();
assert.equal(bulkCalls,2);assert.ok(node('p','Read status not confirmed. Refresh to check.'));assert.equal(node('strong'),undefined);
assert.equal(node('p','Unread in account: 99'),undefined);
advancedView.mount('zh-Hans');await node('button','刷新').events.click();assert.ok(node('p','账户未读: 99'));assert.ok(node('button','将当前显示的通知标为已读'));
advancedView.reset();assert.equal(root.children.length,0);
console.log('PASS advanced notification view: bounded account badge, explicit bulk confirmation, cancellation, stale control denial and uncertain result cleanup');
// Settings must load first, require a separate confirmation, and clear uncertain state.
session={owner,generation:5,role:'candidate',verified:true};
let prefs={in_app_enabled:true,email_enabled:false,push_enabled:false},saveCalls=0,prefFailure=false;
const preferencesInbox={...advancedInbox,loadPreferences:async()=>({...prefs}),savePreferences:async options=>{assert.equal(options.confirmed,true);saveCalls++;if(prefFailure)throw Error('Conflict');prefs={...options.values};return {...prefs};}};
const settingsView=createNotificationInboxView({...config,inbox:preferencesInbox,enabled:true});
const inputFor=text=>all().find(n=>n.tag==='label'&&n.children.some(c=>c.textContent===text)).children.find(c=>c.tag==='input');
settingsView.mount('en');assert.ok(node('h3','Notification preferences'));
assert.ok(node('p','Saving preferences does not activate email or push delivery.'));
assert.equal(inputFor('In-app notifications').disabled,true);
assert.equal(node('button','Review preference changes').disabled,true);
await node('button','Load preferences').events.click();assert.ok(node('p','Preferences loaded.'));
assert.equal(inputFor('In-app notifications').checked,true);
inputFor('In-app notifications').checked=false;inputFor('Email preference').checked=true;
await node('button','Review preference changes').events.click();assert.equal(saveCalls,0);assert.equal(inputFor('Email preference').disabled,true);
await node('button','Cancel changes').events.click();assert.equal(saveCalls,0);assert.equal(inputFor('In-app notifications').checked,true);assert.equal(inputFor('Email preference').checked,false);
inputFor('Email preference').checked=true;await node('button','Review preference changes').events.click();
const savedButton=node('button','Confirm preference changes');await savedButton.events.click();
assert.equal(saveCalls,1);assert.equal(prefs.email_enabled,true);assert.ok(node('p','Preferences saved.'));
await savedButton.events.click();assert.equal(saveCalls,1);
prefFailure=true;inputFor('Push preference').checked=true;await node('button','Review preference changes').events.click();await node('button','Confirm preference changes').events.click();
assert.equal(saveCalls,2);assert.ok(node('p','Preferences not confirmed. Load again before saving.'));assert.equal(inputFor('Push preference').disabled,true);
settingsView.mount('zh-Hans');assert.ok(node('h3','通知偏好'));settingsView.mount('km');assert.ok(node('h3','ចំណូលចិត្តការជូនដំណឹង'));
settingsView.mount('en');await node('button','Load preferences').events.click();await node('button','Review preference changes').events.click();
const outdated=node('button','Confirm preference changes');session={owner:other,generation:6,role:'employer',verified:true};await outdated.events.click();assert.equal(saveCalls,2);assert.equal(root.children.length,0);
console.log('PASS notification preference view: locale, explicit confirmation, cancel, conflict recovery and stale-session denial');
// Only exact recognized server templates are localized; original data is preserved.
const {localizeNotification}=await import('../client/proposals/notification-localization.mjs');
const vacancy='Site Engineer: Phnom Penh <example>';
const messageTemplates=[
 ['recruitment_submission','Application submitted','your application was submitted.'],
 ['recruitment_submission','New application received','review the application in your employer dashboard.'],
 ['vacancy_review','Vacancy approved','Your vacancy was approved.'],
 ['vacancy_review','Vacancy rejected','Review the decision in your employer dashboard.'],
 ['vacancy_review','Vacancy resubmitted','Your vacancy is pending fresh administrator review.'],
 ['vacancy_expiry','Vacancy expired','your vacancy has expired. Review renewal options in your employer dashboard.'],
 ...['Under review','Shortlisted','Interview','Hired','Not selected'].map(status=>['recruitment_status','Application status updated',status+'. View your application history for details.'])
];
for(const [type,title,body] of messageTemplates){
 const original=Object.freeze({type,title,message:vacancy+': '+body});
 assert.deepEqual(localizeNotification(original,'en'),{title,message:original.message});
 for(const lang of ['km','zh','zh-Hans']){
  const translated=localizeNotification(original,lang);
  assert.notEqual(translated.title,title);assert.notEqual(translated.message,original.message);
  assert.ok(translated.message.startsWith(vacancy+': '));
  assert.deepEqual(localizeNotification({...original,type:'unknown'},lang),{title,message:original.message});
  assert.deepEqual(localizeNotification({...original,message:original.message+' extra'},lang),{title,message:original.message+' extra'});
 }
}
assert.deepEqual(localizeNotification({title:'Legacy',message:'Original private text',type:null},'km'),{title:'Legacy',message:'Original private text'});
const hired=localizeNotification({type:'recruitment_status',title:'Application status updated',message:'Engineer: Hired. View your application history for details.'},'zh-Hans');
assert.match(hired.message,/已录用/);
console.log('PASS notification message localization: eleven exact templates, original vacancy title preservation and unknown message fallback');
console.log('PASS notification inbox view: localized filters, accessible status, literal text, read reconciliation, stale responses and logout cleanup (synthetic DOM)');
