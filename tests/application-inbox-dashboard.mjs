import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {mountApplicationInboxDashboard as make} from '../client/proposals/application-inbox-dashboard.mjs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.match(html,/const integratedInboxDashboardReleased=false;/);
assert.match(html,/integratedInboxDashboardReleased===true&&integratedCommunicationReleased===true&&applicationMessagingReleased!==true/);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),owner=id(1),applicationId=id(2),messageId=id(3),participantId=id(4),origin='https://review.example.invalid',created_at='2026-12-03T00:00:00.123456Z';
// Exact native inbox directory: execute the current website authorization and
// directory functions, not a duplicate implementation. The REST transport is synthetic.
const inboxStart=html.indexOf('const integratedInboxDashboardReleased=false;');
const sessionStart=html.indexOf('  const sessionFor=role=>',inboxStart),sessionEnd=html.indexOf('  const roots=',sessionStart);
const directoryStart=html.indexOf('  async function loadInboxDirectory(',sessionEnd),directoryEnd=html.indexOf('  function syncInbox(',directoryStart);
assert.ok(inboxStart>=0&&sessionStart>inboxStart&&sessionEnd>sessionStart&&directoryStart>sessionEnd&&directoryEnd>directoryStart);
const scopedRow={id:applicationId,applicant_id:owner,status:'submitted',jobs:{title:'Synthetic vacancy',companies:{owner_id:participantId,verification_status:'verified'}}};
let directoryRows=[scopedRow],directoryRequests=[],pendingDirectory=null;
const state={account:{user:{id:owner},access_token:'synthetic.fixture.token'},currentUser:{id:owner},sessionGeneration:1,resetPending:false,panels:{candidate:{open:true,hidden:false},employer:{open:true,hidden:false}},candidate:true,employer:false,URLSearchParams,
 api:async path=>{directoryRequests.push(new URL(path,'https://review.example.invalid'));return pendingDirectory?await pendingDirectory:directoryRows;}};
state.workspaceDialog={open:true};state.workspaceSettings={open:true};
state.el=id=>id==='pkaiTools'?state.workspaceDialog:id==='cloudSettings'?state.workspaceSettings:null;
state.canApplyAsCandidate=()=>state.candidate;state.canPostAsEmployer=()=>state.employer;
const native=runInNewContext(html.slice(sessionStart,sessionEnd)+html.slice(directoryStart,directoryEnd)+'\n({sessionFor,loadInboxDirectory});',state);
const scope={owner,generation:1,role:'candidate',ids:[applicationId],signal:new AbortController().signal};
assert.equal(native.sessionFor('candidate').owner,owner);
assert.equal(native.sessionFor('employer'),null);
assert.equal(JSON.stringify(await native.loadInboxDirectory(scope)),JSON.stringify([{id:applicationId,title:'Synthetic vacancy',status:'submitted'}]));
assert.equal(directoryRequests.at(-1).searchParams.get('applicant_id'),'eq.'+owner);
assert.equal(directoryRequests.at(-1).searchParams.get('status'),'neq.draft');
assert.equal(directoryRequests.at(-1).searchParams.get('limit'),'1');
assert.equal(directoryRequests.at(-1).searchParams.get('id'),'in.('+applicationId+')');
const baselineRequests=directoryRequests.length;
assert.equal((await native.loadInboxDirectory({...scope,ids:[]})).length,0);
for(const ids of [[applicationId,applicationId],['bad'],Array(1),[{toString:()=>applicationId}],Array.from({length:26},(_,i)=>id(i+20))])await assert.rejects(native.loadInboxDirectory({...scope,ids}));
state.employer=true;assert.equal(native.sessionFor('candidate'),null);await assert.rejects(native.loadInboxDirectory(scope));state.employer=false;
state.resetPending=true;await assert.rejects(native.loadInboxDirectory(scope));state.resetPending=false;
state.panels.candidate.open=false;await assert.rejects(native.loadInboxDirectory(scope));state.panels.candidate.open=true;
assert.equal(native.sessionFor('unknown'),null);
state.panels.candidate.hidden=true;await assert.rejects(native.loadInboxDirectory(scope));state.panels.candidate.hidden=false;
state.workspaceDialog.open=false;assert.equal(native.sessionFor('candidate'),null);await assert.rejects(native.loadInboxDirectory(scope));state.workspaceDialog.open=true;
state.workspaceSettings.open=false;assert.equal(native.sessionFor('candidate'),null);await assert.rejects(native.loadInboxDirectory(scope));state.workspaceSettings.open=true;
state.currentUser={id:participantId};await assert.rejects(native.loadInboxDirectory(scope));state.currentUser={id:owner};
for(const token of [null,'','   ',{}]){
 state.account.access_token=token;assert.equal(native.sessionFor('candidate'),null);await assert.rejects(native.loadInboxDirectory(scope));
}
state.account.access_token='synthetic.fixture.token';
for(const generation of [-1,1.5,NaN,'1']){
 state.sessionGeneration=generation;assert.equal(native.sessionFor('candidate'),null);await assert.rejects(native.loadInboxDirectory(scope));
}
state.sessionGeneration=1;
state.account.user.id=state.currentUser.id='invalid-owner';
assert.equal(native.sessionFor('candidate'),null);
await assert.rejects(native.loadInboxDirectory({...scope,owner:'invalid-owner'}));
state.account.user.id=state.currentUser.id=owner;
const canceled=new AbortController();canceled.abort();await assert.rejects(native.loadInboxDirectory({...scope,signal:canceled.signal}));
assert.equal(directoryRequests.length,baselineRequests,'Invalid scope must never call REST');
for(const rows of [[],[scopedRow,scopedRow],[{...scopedRow,id:id(9)}],[{...scopedRow,status:'draft'}],[{...scopedRow,status:'unexpected'}],[{...scopedRow,status:null}],[{...scopedRow,applicant_id:{toString:()=>owner}}],[{...scopedRow,applicant_id:participantId}],[{...scopedRow,jobs:{...scopedRow.jobs,companies:{owner_id:participantId,verification_status:'pending'}}}],[{...scopedRow,jobs:{...scopedRow.jobs,title:' '.repeat(5)}}],[{...scopedRow,jobs:{...scopedRow.jobs,title:'x'.repeat(301)}}]]){
 directoryRows=rows;await assert.rejects(native.loadInboxDirectory(scope));
}
directoryRows=[scopedRow];let releaseDirectory;pendingDirectory=new Promise(resolve=>{releaseDirectory=resolve;});
const late=native.loadInboxDirectory(scope);state.sessionGeneration=2;releaseDirectory(directoryRows);await assert.rejects(late);
pendingDirectory=null;state.sessionGeneration=1;state.candidate=false;state.employer=true;
directoryRows=[{...scopedRow,applicant_id:participantId,jobs:{...scopedRow.jobs,companies:{owner_id:owner,verification_status:'verified'}}}];
assert.equal(JSON.stringify(await native.loadInboxDirectory({...scope,role:'employer'})),JSON.stringify([{id:applicationId,title:'Synthetic vacancy',status:'submitted'}]));
assert.equal(directoryRequests.at(-1).searchParams.get('jobs.companies.owner_id'),'eq.'+owner);
assert.equal(directoryRequests.at(-1).searchParams.has('applicant_id'),false);
console.log('PASS exact native inbox directory single-role authorization, bounded input, verified participant rows and stale response denial');
const base={owner,generation:1,role:'candidate',verified:true,accessToken:'synthetic.fixture.token'};
let session=base,locale='en',mode='normal',calls=[],directories=0,unread=3;
class Element{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.events={};this.value='';}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this.attributes[k]=v;}addEventListener(k,f){this.events[k]=f;}set innerHTML(_){throw Error('Unsafe HTML');}}
const document={createElement:t=>new Element(t)},root=new Element('root'),title='<img onerror=alert(1)>';
const json=data=>new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
const config={origin,document,root,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,
 fetchImpl:async(url,opts)=>{const body=JSON.parse(opts.body);calls.push(url);if(url.endsWith('/application-inbox'))return json({status:'ok',rows:[{application_id:applicationId,last_message_id:messageId,last_message_at:created_at,unread_count:unread}],hasMore:false,nextCursor:null});if(url.endsWith('/application-read')){assert.deepEqual(body,{applicationId,messageIds:[messageId]});if(mode==='readFailure')return new Response('{}',{status:503,headers:{'content-type':'application/json'}});unread=2;return json({status:'recorded',applicationId,marked:1});}if(url.endsWith('/application-safety'))return json({status:'ok',applicationId,ownBlocked:false});if(url.endsWith('/application-thread')){assert.equal(body.applicationId,applicationId);return json({status:'ok',applicationId,participantId,messages:[{id:messageId,application_id:applicationId,sender_id:participantId,body:'Synthetic incoming',created_at}],hasEarlier:false,nextCursor:null});}throw Error('Unexpected request');},
 loadDirectory:async scope=>{directories++;assert.deepEqual(scope.ids,[applicationId]);assert.equal(scope.owner,owner);if(mode==='switch')session={...base,generation:2};return [{id:mode==='wrong'?id(9):applicationId,title,status:mode==='terminal'?'withdrawn':'submitted'}];}};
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
// A successful read refresh must discard the open thread and draft if the
// authoritative application status changed while the conversation was mounted.
mode='terminal';
button('Mark displayed messages as read').events.click();await tick();await tick();
assert.ok(!all().some(n=>n.textContent==='Synthetic incoming'),'Changed application status must close the preserved conversation');
assert.ok(!all().includes(draft),'Changed status must discard the old composer');
assert.equal(button('Close conversation'),undefined);
assert.ok(button(title),'Refreshed directory remains accessible');
mode='normal';assert.equal(await view.refresh(),true);
button(title).events.click();await tick();
assert.ok(all().some(n=>n.textContent==='Synthetic incoming'));
button('Close conversation').events.click();await tick();assert.ok(!all().some(n=>n.textContent==='Synthetic incoming'));
locale='km';view.sync();assert.ok(all().some(n=>n.attributes.lang==='km'));
mode='wrong';assert.equal(await view.refresh(),false);assert.ok(!button(title));
mode='normal';assert.equal(await view.refresh(),true);const stale=button(title);view.reset();const count=calls.length;stale.events.click();await tick();assert.equal(calls.length,count);assert.equal(root.children.length,0);
mode='switch';assert.equal(await view.refresh(),false);assert.equal(root.children.length,0);
session=base;mode='terminal';locale='en';assert.equal(await view.refresh(),true);button(title).events.click();await tick();
button('Check block status').events.click();await tick();
assert.ok(!all().some(n=>n.tag==='textarea'&&n.attributes['aria-label']==='Write a message'),'Withdrawn application must not expose composer');
view.destroy();assert.equal(view.sync(),false);assert.ok(directories>=4);
console.log('PASS review inbox dashboard: gated loading, scoped directory, page totals, conversation navigation, locale and session invalidation');
