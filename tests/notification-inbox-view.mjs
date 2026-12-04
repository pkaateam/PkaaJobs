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
console.log('PASS notification inbox view: localized filters, accessible status, literal text, read reconciliation, stale responses and logout cleanup (synthetic DOM)');
