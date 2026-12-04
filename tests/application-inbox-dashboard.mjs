import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountApplicationInboxDashboard as make} from '../client/proposals/application-inbox-dashboard.mjs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.match(html,/const integratedInboxDashboardReleased=false;/);
assert.match(html,/integratedInboxDashboardReleased===true&&integratedCommunicationReleased===true&&applicationMessagingReleased!==true/);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),owner=id(1),applicationId=id(2),messageId=id(3),participantId=id(4),origin='https://review.example.invalid',created_at='2026-12-03T00:00:00.123456Z';
const base={owner,generation:1,role:'candidate',verified:true,accessToken:'synthetic.fixture.token'};
let session=base,locale='en',mode='normal',calls=[],directories=0,unread=3;
class Element{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.events={};this.value='';}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this.attributes[k]=v;}addEventListener(k,f){this.events[k]=f;}set innerHTML(_){throw Error('Unsafe HTML');}}
const document={createElement:t=>new Element(t)},root=new Element('root'),title='<img onerror=alert(1)>';
const json=data=>new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
const config={origin,document,root,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,
 fetchImpl:async(url,opts)=>{const body=JSON.parse(opts.body);calls.push(url);if(url.endsWith('/application-inbox'))return json({status:'ok',rows:[{application_id:applicationId,last_message_id:messageId,last_message_at:created_at,unread_count:unread}],hasMore:false,nextCursor:null});if(url.endsWith('/application-read')){assert.deepEqual(body,{applicationId,messageIds:[messageId]});if(mode==='readFailure')return new Response('{}',{status:503,headers:{'content-type':'application/json'}});unread=2;return json({status:'recorded',applicationId,marked:1});}if(url.endsWith('/application-safety'))return json({status:'ok',applicationId,ownBlocked:false});if(url.endsWith('/application-thread')){assert.equal(body.applicationId,applicationId);return json({status:'ok',applicationId,participantId,messages:[{id:messageId,application_id:applicationId,sender_id:participantId,body:'Synthetic incoming',created_at}],hasEarlier:false,nextCursor:null});}throw Error('Unexpected request');},
 loadDirectory:async scope=>{directories++;assert.deepEqual(scope.ids,[applicationId]);assert.equal(scope.owner,owner);if(mode==='switch')session={...base,generation:2};return [{id:mode==='wrong'?id(9):applicationId,title}];}};
const all=(n=root)=>[n,...n.children.flatMap(all)],button=t=>all().find(n=>n.tag==='button'&&n.textContent===t),tick=()=>new Promise(r=>setImmediate(r));
assert.equal(make(config).sync(),false);assert.equal(calls.length,0);
const view=make({...config,enabled:true});assert.equal(view.sync(),true);assert.equal(calls.length,0);
assert.equal(await view.refresh(),true);assert.ok(all().some(n=>n.textContent==='Unread on this page: 3'));assert.ok(button(title));
button(title).events.click();await tick();assert.ok(all().some(n=>n.textContent==='Synthetic incoming'));
button('Check block status').events.click();await tick();
const draft=all().find(n=>n.tag==='textarea'&&n.attributes['aria-label']==='Write a message');assert.ok(draft);draft.value='Unsent draft';
const inboxBar=root.children[0],threadContainer=root.children[2];
assert.equal(view.sync(),true);assert.equal(view.sync(),true);
assert.equal(root.children[0],inboxBar);assert.equal(root.children[2],threadContainer);
assert.ok(all().includes(draft));assert.equal(draft.value,'Unsent draft');
mode='readFailure';let before=calls.filter(url=>url.endsWith('/application-inbox')).length;
button('Mark displayed messages as read').events.click();await tick();
assert.equal(calls.filter(url=>url.endsWith('/application-inbox')).length,before);assert.ok(all().some(n=>n.textContent==='Unread on this page: 3'));
mode='normal';button('Mark displayed messages as read').events.click();await tick();
assert.equal(calls.filter(url=>url.endsWith('/application-inbox')).length,before+1);assert.ok(all().some(n=>n.textContent==='Unread on this page: 2'));assert.ok(all().some(n=>n.textContent==='Synthetic incoming'));assert.ok(all().includes(draft));assert.equal(draft.value,'Unsent draft');
button('Close conversation').events.click();await tick();assert.ok(!all().some(n=>n.textContent==='Synthetic incoming'));
locale='km';view.sync();assert.ok(all().some(n=>n.attributes.lang==='km'));
mode='wrong';assert.equal(await view.refresh(),false);assert.ok(!button(title));
mode='normal';assert.equal(await view.refresh(),true);const stale=button(title);view.reset();const count=calls.length;stale.events.click();await tick();assert.equal(calls.length,count);assert.equal(root.children.length,0);
mode='switch';assert.equal(await view.refresh(),false);assert.equal(root.children.length,0);
view.destroy();assert.equal(view.sync(),false);assert.ok(directories>=4);
console.log('PASS review inbox dashboard: gated loading, scoped directory, page totals, conversation navigation, locale and session invalidation');
