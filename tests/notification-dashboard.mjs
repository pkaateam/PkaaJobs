import assert from 'node:assert/strict';
import {createNotificationDashboard} from '../client/proposals/notification-dashboard.mjs';
const owner='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002',id='20000000-0000-4000-8000-000000000001',time='2026-12-04T00:00:00.000Z';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.events={};this.textContent='';this.value='';this.checked=false;this.disabled=false;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
 get isConnected(){return [...all(candidateRoot),...all(employerRoot)].includes(this);}
 set innerHTML(_){throw Error('Unsafe HTML');}
}
const candidateRoot=new Element('candidate'),employerRoot=new Element('employer'),document={createElement:t=>new Element(t)};
const all=n=>[n,...n.children.flatMap(all)];
const find=(root,tag,label)=>all(root).find(n=>n.tag===tag&&n.textContent===label);
let session={owner,generation:1,role:'candidate',verified:true},calls=[],defer=null,delay=false,deferCount=null,delayCount=false;
const notice=user_id=>({id,user_id,title:'Private '+user_id,message:'Synthetic only',type:'recruitment_status',read_at:null,created_at:time});
const request=async(path,method,body)=>{
 const q=new URLSearchParams(path.split('?')[1]);const user_id=q.get('user_id').slice(3);
 calls.push({path,method,body,user_id});
 assert.equal(user_id,session.owner);
 assert.equal(method,'GET');
 if(q.get('limit')==='101'&&delayCount){delayCount=false;return new Promise(resolve=>{deferCount=()=>resolve([{id,user_id,read_at:null}]);});}
 if(q.get('select')==='id,user_id,read_at')return [{id,user_id,read_at:null}];
 if(delay){delay=false;return new Promise(resolve=>{defer=()=>resolve([notice(user_id)]);});}
 return [notice(user_id)];
};
const config={document,candidateRoot,employerRoot,getSession:()=>session,request,now:()=>time};
assert.throws(()=>createNotificationDashboard({...config,employerRoot:candidateRoot}),/Trusted dashboard/);
const disabled=createNotificationDashboard(config);
assert.equal(await disabled.sync(),false);assert.equal(calls.length,0);
const dashboard=createNotificationDashboard({...config,enabled:true});
assert.equal(candidateRoot.hidden,true);assert.equal(employerRoot.hidden,true);
assert.equal(await dashboard.sync(),true);
assert.equal(candidateRoot.hidden,false);assert.equal(employerRoot.hidden,true);
assert.ok(find(candidateRoot,'strong','Private '+owner));assert.ok(find(candidateRoot,'p','Unread in account: 1'));
assert.equal(employerRoot.children.length,0);
assert.equal(calls.length,2);assert.deepEqual(await dashboard.unreadCount(),{count:1,hasMore:false});assert.equal(calls.length,3);assert.equal(await dashboard.sync(),true);assert.equal(calls.length,3);
await dashboard.refresh();assert.equal(calls.length,5);
const staleRead=find(candidateRoot,'button','Mark as read');
session={owner:other,generation:2,role:'employer',verified:true};
assert.equal(await dashboard.sync('km'),true);
assert.equal(candidateRoot.hidden,true);assert.equal(candidateRoot.children.length,0);
assert.equal(employerRoot.hidden,false);assert.equal(employerRoot.children[0].attributes.lang,'km');
assert.ok(find(employerRoot,'strong','Private '+other));
const prior=calls.length;await staleRead.events.click();assert.equal(calls.length,prior);
assert.equal(await dashboard.sync('zh-Hans'),true);assert.equal(employerRoot.children[0].attributes.lang,'zh-Hans');assert.ok(find(employerRoot,'h2','通知'));
delay=true;const pending=dashboard.refresh();assert.equal(typeof defer,'function');
session={owner,generation:3,role:'candidate',verified:true};
assert.equal(await dashboard.sync('en'),true);
defer();assert.equal(await pending,false);
assert.equal(candidateRoot.hidden,false);assert.ok(find(candidateRoot,'strong','Private '+owner));
assert.equal(employerRoot.hidden,true);assert.equal(employerRoot.children.length,0);
delay=true;const logoutPending=dashboard.refresh();dashboard.reset();session=null;defer();assert.equal(await logoutPending,false);
for(const root of [candidateRoot,employerRoot]){assert.equal(root.hidden,true);assert.equal(root.children.length,0);}
assert.equal(await dashboard.refresh(),false);
session={owner,generation:4,role:'candidate',verified:true};
assert.equal(await dashboard.sync('en'),true);
delayCount=true;const pendingCount=dashboard.unreadCount();assert.equal(typeof deferCount,'function');
session={owner:other,generation:5,role:'candidate',verified:true};
assert.equal(await dashboard.sync('en'),true);deferCount();assert.equal(await pendingCount,null);
dashboard.reset();assert.equal(await dashboard.unreadCount(),null);
session={owner,generation:6,role:'admin',verified:true};const deniedCalls=calls.length;assert.equal(await dashboard.sync(),false);assert.equal(calls.length,deniedCalls);
// Confirmed user actions update the host count; failed or stale results cannot
// publish a fabricated unread total or expose another account's metadata.
session={owner,generation:7,role:'candidate',verified:true};
let readAt=null,failWrite=false;
const published=[];
const countDashboard=createNotificationDashboard({...config,enabled:true,onUnreadCount:(total,scope)=>published.push({total,scope}),request:async(path,method,body)=>{
 const q=new URLSearchParams(path.split('?')[1]);assert.equal(q.get('user_id'),'eq.'+owner);
 if(method==='PATCH'){if(failWrite)throw Error('Synthetic write failure');readAt=body.read_at;return [{...notice(owner),read_at:readAt}];}
 if(q.get('limit')==='101')return readAt?[]:[{id,user_id:owner,read_at:null}];
 return [{...notice(owner),read_at:readAt}];
}});
assert.equal(await countDashboard.sync(),true);
assert.deepEqual(published.at(-1),{total:{count:1,hasMore:false},scope:{owner,generation:7,role:'candidate'}});
failWrite=true;await find(candidateRoot,'button','Mark as read').events.click();
assert.equal(published.at(-1).total,null);
failWrite=false;await countDashboard.refresh();await find(candidateRoot,'button','Mark as read').events.click();
assert.deepEqual(published.at(-1),{total:{count:0,hasMore:false},scope:{owner,generation:7,role:'candidate'}});
countDashboard.reset();
// A dashboard refresh during a preference write must not issue another request.
// A stale completion must not restore controls or preferences after account switch.
session={owner,generation:8,role:'candidate',verified:true};
let finishPreference=null,preferenceCalls=[],storedPreferences={in_app_enabled:true,email_enabled:false,push_enabled:true};
const preferenceDashboard=createNotificationDashboard({...config,enabled:true,request:async(path,method,body)=>{
 const q=new URLSearchParams(path.split('?')[1]),user_id=q.get('user_id').slice(3);
 assert.equal(user_id,session.owner);
 preferenceCalls.push({path,method,body,user_id});
 if(path.startsWith('/rest/v1/notification_preferences?')){
  if(method==='PATCH'){
   assert.equal(q.get('in_app_enabled'),'eq.true');assert.equal(q.get('email_enabled'),'eq.false');assert.equal(q.get('push_enabled'),'eq.true');
   assert.deepEqual(body,{in_app_enabled:false,email_enabled:false,push_enabled:true});
   return new Promise(resolve=>{finishPreference=()=>{storedPreferences={...body};resolve([{user_id,...body}]);};});
  }
  return [{user_id,...storedPreferences}];
 }
 if(q.get('limit')==='101')return [];
 return [];
}});
assert.equal(await preferenceDashboard.sync(),true);
const prefButton=label=>find(candidateRoot,'button',label);
const prefField=label=>all(candidateRoot).find(n=>n.tag==='label'&&n.children.some(x=>x.textContent===label)).children.find(x=>x.tag==='input');
await prefButton('Load preferences').events.click();
assert.equal(prefField('In-app notifications').checked,true);
prefField('In-app notifications').checked=false;
prefButton('Review preference changes').events.click();
prefButton('Cancel changes').events.click();
assert.equal(prefField('In-app notifications').checked,true);
assert.equal(preferenceCalls.filter(c=>c.method==='PATCH').length,0);
prefField('In-app notifications').checked=false;
prefButton('Review preference changes').events.click();
const pendingSave=prefButton('Confirm preference changes').events.click();
assert.equal(typeof finishPreference,'function');
assert.equal(prefButton('Load preferences').disabled,true);
const duringSave=preferenceCalls.length;
await preferenceDashboard.refresh();
assert.equal(preferenceCalls.length,duringSave);
session={owner:other,generation:9,role:'employer',verified:true};
assert.equal(await preferenceDashboard.sync(),true);
finishPreference();await pendingSave;
assert.equal(candidateRoot.hidden,true);assert.equal(candidateRoot.children.length,0);
assert.equal(employerRoot.hidden,false);
assert.equal(preferenceCalls.filter(c=>c.method==='PATCH').length,1);
preferenceDashboard.reset();
console.log('PASS composed notification dashboard: role-scoped initial loading, refresh, locales, stale control denial, delayed account switch and logout cleanup (synthetic DOM and REST)');
