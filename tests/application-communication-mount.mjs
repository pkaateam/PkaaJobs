import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {mountApplicationCommunication as mount} from '../client/proposals/application-communication-mount.mjs';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.match(source,/const applicationMessagingReleased=false;/);
assert.match(source,/const integratedCommunicationReleased=false;/);
assert.match(source,/const integratedMessageRecoveryReleased=false;/);
const recoveryMounts=[...source.matchAll(/recoveryStorage:integratedMessageRecoveryReleased===true\?window\.sessionStorage:null/g)];
assert.equal(recoveryMounts.length,2,'Both native conversation and inbox mounts must use the independent recovery gate');
assert.match(source,/mountApplicationCommunication\(\{[^\n]*recoveryStorage:integratedMessageRecoveryReleased===true\?window\.sessionStorage:null/);
assert.match(source,/mountApplicationInboxDashboard\(\{[^\n]*recoveryStorage:integratedMessageRecoveryReleased===true\?window\.sessionStorage:null/);
assert.ok(source.includes("integratedCommunicationReleased===true?integratedApplicationConversation(row,userId,same):applicationConversation(row,userId,same)"));
assert.ok(source.includes("integratedCommunicationReleased===true&&applicationMessagingReleased!==true"));
class Node{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attrs={};this.events={};}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this.attrs[k]=v;}addEventListener(k,f){this.events[k]=f;}set innerHTML(_){throw Error('Unsafe HTML');}}
const document={createElement:t=>new Node(t)},root=new Node('root');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),applicationId=id(2),participantId=id(3),origin='https://review.example.invalid';
// Native card authorization regression: execute the exact gated website
// function, with synthetic state and DOM. No hosted calls or imports on denial.
const nativeStart=source.indexOf(' function integratedApplicationConversation(');
const nativeEnd=source.indexOf(' function applicationConversation(',nativeStart);
assert.ok(nativeStart>=0&&nativeEnd>nativeStart);
const nativeState={integratedCommunicationReleased:false,applicationMessagingReleased:false,
 account:{user:{id:owner},access_token:'synthetic.fixture.token'},currentUser:{id:owner},
 sessionGeneration:1,document,tr:x=>x,candidate:true,employer:false};
nativeState.canApplyAsCandidate=()=>nativeState.candidate;
nativeState.canPostAsEmployer=()=>nativeState.employer;
const nativeCard=runInNewContext(source.slice(nativeStart,nativeEnd)+'\nintegratedApplicationConversation;',nativeState);
const validRow={id:applicationId,applicant_id:owner,status:'submitted',jobs:{companies:{owner_id:participantId}}};
const active=()=>true;
assert.equal(nativeCard(validRow,owner,active),null,'Closed gate must deny native card');
nativeState.integratedCommunicationReleased=true;
assert.ok(nativeCard(validRow,owner,active),'Verified candidate must be admitted');
for(const invalid of [{...validRow,id:'invalid'},{...validRow,applicant_id:'invalid'},{...validRow,jobs:null},{...validRow,jobs:{companies:{owner_id:owner}}},{...validRow,status:'draft'}])assert.equal(nativeCard(invalid,owner,active),null);
assert.equal(nativeCard(validRow,owner,()=>false),null);
assert.equal(nativeCard(validRow,participantId,active),null);
nativeState.employer=true;
assert.equal(nativeCard(validRow,owner,active),null,'Dual role must be denied');
nativeState.candidate=false;
assert.equal(nativeCard(validRow,owner,active),null,'Wrong verified role must be denied');
const employerRow={...validRow,applicant_id:participantId,jobs:{companies:{owner_id:owner}}};
const nativePanel=nativeCard(employerRow,owner,active);
assert.ok(nativePanel,'Verified employer must be admitted');
nativeState.sessionGeneration=2;nativePanel.isConnected=true;nativePanel.open=true;
await nativePanel.events.toggle();
assert.equal(nativePanel.children[1].children.length,0,'Stale generation must not mount a conversation');
nativeState.currentUser={id:participantId};
assert.equal(nativeCard(employerRow,owner,active),null,'Account identity mismatch must be denied');
nativeState.currentUser={id:owner};nativeState.applicationMessagingReleased=true;
assert.equal(nativeCard(employerRow,owner,active),null,'Legacy and unified gates must not coexist');
console.log('PASS exact native conversation gate, participant identities, single-role scope and stale generation denial');
const base={owner,generation:1,role:'candidate',verified:true,accessToken:'synthetic.fixture.token'};
let session=base,requests=0,locale='en',deferred=null;
const row={id:id(4),application_id:applicationId,sender_id:participantId,body:'<img onerror=alert(1)>',created_at:'2026-12-03T00:00:00.123456Z'};
const response=()=>new Response(JSON.stringify({status:'ok',applicationId,participantId,messages:[row],hasEarlier:false,nextCursor:null}),{status:200,headers:{'content-type':'application/json'}});
const config={origin,document,root,applicationId,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl:async(url,opts)=>{requests++;assert.equal(url,origin+'/communication/application-thread');assert.equal(JSON.parse(opts.body).applicationId,applicationId);return deferred?await deferred:response();}};
const all=(n=root)=>[n,...n.children.flatMap(all)];
assert.equal(await mount(config).show(),false);assert.equal(requests,0);
const view=mount({...config,enabled:true});assert.equal(await view.show(),true);assert.ok(all().some(n=>n.textContent===row.body));
const draft=all().find(n=>n.tag==='textarea');assert.ok(draft);draft.value='Unsent synthetic draft';
assert.equal(view.sync(),true);assert.equal(view.sync(),true);
assert.equal(all().find(n=>n.tag==='textarea'),draft);assert.equal(draft.value,'Unsent synthetic draft');assert.equal(requests,1);
const old=all().find(n=>n.tag==='button'&&n.textContent==='Latest messages');
view.hide();assert.equal(root.children.length,0);old.events.click();assert.equal(requests,1);
assert.equal(await view.show(),true);locale='km';view.sync();assert.ok(all().some(n=>n.attrs.lang==='km'));
session={...base,generation:2};view.sync();assert.equal(root.children.length,0);
session=base;let release;deferred=new Promise(r=>{release=r;});const pending=view.show();await new Promise(r=>setImmediate(r));view.hide();release(response());await pending;assert.equal(root.children.length,0);
view.destroy();assert.equal(await view.show(),false);
// Explicit safety refresh must only redraw the composer when permission changes.
deferred=null;locale='en';session=base;
let blocked=false,safetyRequests=0;
const safe=mount({...config,enabled:true,safetyEnabled:true,fetchImpl:async(url,opts)=>{
 if(url===origin+'/communication/application-thread')return response();
 assert.equal(url,origin+'/communication/application-safety');
 const input=JSON.parse(opts.body);assert.equal(input.applicationId,applicationId);
 safetyRequests++;
 if(input.action==='block')blocked=true;
 if(input.action==='unblock')blocked=false;
 return new Response(JSON.stringify({status:'ok',applicationId,ownBlocked:blocked}),{status:200,headers:{'content-type':'application/json'}});
}});
const findButton=label=>all().find(n=>n.tag==='button'&&n.textContent===label);
const composer=()=>all().find(n=>n.tag==='form')?.children[0].children[0];
const settle=()=>new Promise(r=>setImmediate(r));
assert.equal(await safe.show(),true);assert.equal(composer(),undefined);
findButton('Check block status').events.click();await settle();
const safeDraft=composer();assert.ok(safeDraft);safeDraft.value='Unsent safety fixture';
findButton('Check block status').events.click();await settle();
assert.equal(composer(),safeDraft);assert.equal(safeDraft.value,'Unsent safety fixture');assert.equal(safetyRequests,2);
findButton('Block conversation').events.click();await settle();assert.equal(composer(),undefined);
findButton('Unblock conversation').events.click();await settle();assert.ok(composer());assert.notEqual(composer(),safeDraft);
safe.destroy();assert.equal(root.children.length,0);
console.log('PASS gated main website integration and application card lifecycle');

 // Two simultaneous surfaces share one tab-scoped recovery store. A send
 // attempted from one surface must immediately invalidate the other composer.
const records=new Map(),storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)};
const cardRoot=new Node('card'),inboxRoot=new Node('inbox');
let sendCount=0,receiptCount=0,recordedMessage=null,recordedRequest=null;
const common={...config,enabled:true,recoveryStorage:storage,fetchImpl:async(url,opts)=>{
 const input=JSON.parse(opts.body);
 const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
 if(url.endsWith('/application-thread'))return json({status:'ok',applicationId,participantId,messages:recordedMessage?[row,recordedMessage]:[row],hasEarlier:false,nextCursor:null});
 if(url.endsWith('/application-messages')){sendCount++;recordedRequest=input.requestId;recordedMessage={...row,id:id(8),sender_id:owner,body:input.body};throw Error('Synthetic interrupted response');}
 if(url.endsWith('/application-receipt')){receiptCount++;assert.equal(input.requestId,recordedRequest);return json({status:'recorded',applicationId,requestId:recordedRequest,messageId:recordedMessage.id,deliveryConfirmed:false,readConfirmed:false});}
 throw Error('Unexpected fixture route');
}};
const card=mount({...common,root:cardRoot}),inboxView=mount({...common,root:inboxRoot});
const formAt=n=>all(n).find(x=>x.tag==='form'),buttonAt=(n,label)=>all(n).find(x=>x.tag==='button'&&x.textContent===label);
assert.equal(await card.show(),true);assert.equal(await inboxView.show(),true);
const oldForm=formAt(inboxRoot),cardForm=formAt(cardRoot);
cardForm.children[0].children[0].value='Synthetic pending shared receipt';
cardForm.events.submit({preventDefault(){}});await settle();
assert.equal(sendCount,1);assert.equal(formAt(inboxRoot),undefined);assert.equal(formAt(cardRoot),undefined);
assert.ok(buttonAt(inboxRoot,'Verify message receipt'));assert.ok(buttonAt(cardRoot,'Verify message receipt'));
oldForm.children[0].children[0].value='Stale duplicate';oldForm.events.submit({preventDefault(){}});await settle();assert.equal(sendCount,1);
buttonAt(inboxRoot,'Verify message receipt').events.click();await settle();
assert.equal(receiptCount,1);assert.equal(records.size,0);assert.equal(sendCount,1);
assert.ok(formAt(inboxRoot));assert.equal(formAt(cardRoot),undefined);
buttonAt(cardRoot,'Latest messages').events.click();await settle();
assert.ok(formAt(cardRoot));assert.ok(all(cardRoot).some(n=>n.textContent===recordedMessage.body));
card.destroy();inboxView.destroy();assert.equal(cardRoot.children.length,0);assert.equal(inboxRoot.children.length,0);
console.log('PASS shared tab receipt state invalidates stale conversation controls and requires explicit refresh');
