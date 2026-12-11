import assert from 'node:assert/strict';
import {createApplicationInboxClient} from '../client/proposals/application-inbox-client.mjs';
import {createApplicationInboxView} from '../client/proposals/application-inbox-view.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://review.example.invalid',owner=id(1),participant=id(2),app=id(3),created_at='2026-12-03T00:00:00.123456Z';
const base={owner,generation:1,role:'candidate',verified:true,accessToken:'synthetic.fixture.token'};
let session=base,mode='normal',calls=[];
const row=n=>({application_id:id(n),last_message_id:id(n+10),last_message_at:created_at,unread_count:2});
const config={origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,opts)=>{
 const body=JSON.parse(opts.body);calls.push({url,body});assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');
 let data;
 if(url.endsWith('/application-inbox')){
  data=body.before?{status:'ok',rows:[row(3)],hasMore:false,nextCursor:null}:{status:'ok',rows:[row(5),row(4)],hasMore:true,nextCursor:{id:id(14),created_at}};
  if(mode==='invalid')data.rows[0].unread_count=-1;
 }else{
  assert.deepEqual(body,{applicationId:app,messageIds:[id(8)]});data={status:'recorded',applicationId:app,marked:1};
 }
 if(mode==='switch')session={...base,generation:2};
 return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
}};
const disabled=createApplicationInboxClient(config);await assert.rejects(()=>disabled.list());assert.equal(calls.length,0);
const client=createApplicationInboxClient({...config,enabled:true});
const page=await client.list({limit:2});assert.equal(page.owner,owner);assert.deepEqual(page.rows.map(x=>x.application_id),[id(5),id(4)]);
assert.deepEqual((await client.list({limit:2,before:page.nextCursor})).rows,[row(3)]);
mode='invalid';await assert.rejects(()=>client.list({limit:2}));mode='normal';
const thread={owner,generation:1,participantId:participant,applicationId:app,messages:[{id:id(7),application_id:app,sender_id:owner},{id:id(8),application_id:app,sender_id:participant}]};
assert.equal((await client.markVisibleRead(thread)).marked,1);
let count=calls.length;assert.equal((await client.markVisibleRead({...thread,messages:[thread.messages[0]]})).marked,0);assert.equal(calls.length,count);
assert.throws(()=>client.markVisibleRead({...thread,generation:9}));assert.throws(()=>client.markVisibleRead({...thread,messages:[thread.messages[1],thread.messages[1]]}));
mode='switch';await assert.rejects(()=>client.list({limit:2}));session=base;client.sync();mode='normal';
class Element{constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.events={};this.textContent='';}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this.attributes[k]=v;}addEventListener(k,f){this.events[k]=f;}set innerHTML(_){throw Error('Unsafe HTML');}}
const document={createElement:t=>new Element(t)},root=new Element('root'),opened=[];
const view=createApplicationInboxView({enabled:true,document,root,getSession:()=>session,open:async a=>opened.push(a),next:async()=>opened.push('next'),refresh:async()=>opened.push('refresh')});
const directory=[{id:id(5),title:'<img onerror=alert(1)>'},{id:id(4),title:'Engineer'}];
const all=(n=root)=>[n,...n.children.flatMap(all)];
assert.equal(view.render(page,directory),true);assert.ok(all().some(n=>n.textContent==='Unread: 2'));const btn=all().find(n=>n.textContent===directory[0].title);assert.equal(btn.children.length,0);await btn.events.click();assert.deepEqual(opened,[id(5)]);
view.render(page,directory,'km');assert.equal(root.children[0].attributes.lang,'km');view.render(page,directory,'zh');assert.equal(root.children[0].attributes.lang,'zh-Hans');
session={...base,generation:2};await btn.events.click();assert.equal(opened.length,1);assert.throws(()=>view.render(page,directory));assert.equal(root.children.length,0);
session=base;assert.throws(()=>view.render(page,[]));assert.equal(root.children.length,0);
// UI-R01: localized, accessible action feedback, with stale view isolation.
let finishAction,rejectAction,refreshCount=0;
const feedback=createApplicationInboxView({enabled:true,document,root,getSession:()=>session,open:async()=>{},next:async()=>{},refresh:()=>{refreshCount++;return new Promise((resolve,reject)=>{finishAction=resolve;rejectAction=reject;});}});
for(const [locale,refreshLabel,pendingText,errorText] of [
 ['en','Refresh','Working…','Unable to complete the action. Please try again.'],
 ['km','ផ្ទុកឡើងវិញ','កំពុងដំណើរការ…','មិនអាចបញ្ចប់សកម្មភាពបានទេ។ សូមព្យាយាមម្តងទៀត។'],
 ['zh','刷新','处理中…','无法完成操作，请重试。']
]){
 feedback.render(page,directory,locale);
 const status=all().find(n=>n.attributes.role==='status');
 assert.equal(status.attributes['aria-atomic'],'true');assert.equal(status.textContent,'');
 const refreshButton=all().find(n=>n.tag==='button'&&n.textContent===refreshLabel);
 const before=refreshCount,action=refreshButton.events.click();
 assert.equal(status.textContent,pendingText);assert.equal(refreshButton.disabled,true);
 await refreshButton.events.click();assert.equal(refreshCount,before+1);
 rejectAction(Error('Synthetic private detail'));await action;
 assert.equal(status.textContent,errorText);assert.equal(refreshButton.disabled,false);
 const retry=refreshButton.events.click();finishAction();await retry;
 assert.equal(status.textContent,'');assert.equal(refreshButton.disabled,false);
}
feedback.render(page,directory);const oldStatus=all().find(n=>n.attributes.role==='status');
const oldAction=all().find(n=>n.textContent==='Refresh').events.click();
feedback.render(page,directory);const newStatus=all().find(n=>n.attributes.role==='status');
rejectAction(Error('Synthetic stale response'));await oldAction;
assert.equal(newStatus.textContent,'');assert.equal(oldStatus.textContent,'Working…');
console.log('PASS UI-R01 localized pending, generic failure, retry, duplicate action suppression and stale render isolation');
// UI-R02: responsive presentation rules are scoped to this review view.
for(const locale of ['en','km','zh']){
 view.render(page,[{id:id(5),title:'A'.repeat(300)},{id:id(4),title:'Engineer'}],locale);
 const nodes=all(),buttons=nodes.filter(n=>n.tag==='button');
 assert.equal(buttons.length,4);
 for(const button of buttons){
  assert.equal(button.type,'button');
  for(const rule of ['min-block-size:44px','min-inline-size:44px','max-inline-size:100%','overflow-wrap:anywhere','white-space:normal'])assert.ok(button.attributes.style.includes(rule));
 }
 assert.ok(nodes.find(n=>n.tag==='section').attributes.style.includes('overflow-wrap:anywhere'));
 assert.ok(nodes.find(n=>n.tag==='div').attributes.style.includes('flex-wrap:wrap'));
 assert.ok(nodes.filter(n=>n.tag==='time').every(n=>n.attributes.style==='display:block;'));
 assert.equal(buttons[0].textContent.length,300);
}
console.log('PASS UI-R02 responsive control styles, long title, wrapping action group and three locale fixtures');
// LANG-R01: canonical locale alias and predictable English fallback.
for(const [locale,lang,heading] of [['zh-Hans','zh-Hans','对话'],['zh','zh-Hans','对话'],['km','km','ការសន្ទនា'],['en','en','Conversations'],['zh-Hant','en','Conversations'],['unknown','en','Conversations'],[null,'en','Conversations'],[{},'en','Conversations']]){
 assert.equal(view.render(page,directory,locale),true);
 assert.equal(root.children[0].attributes.lang,lang);
 assert.ok(all().some(n=>n.tag==='h2'&&n.textContent===heading));
 assert.ok(all().some(n=>n.textContent===directory[0].title));
}
console.log('PASS LANG-R01 inbox locale aliases, fallback and original title preservation');
console.log('PASS review inbox client and localized view: scoped read batches, unread counts, pagination and stale session protection');
