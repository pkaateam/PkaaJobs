import assert from 'node:assert/strict';
import {createApplicationSafetyClient} from '../client/proposals/application-safety-client.mjs';
import {createApplicationSafetyControls} from '../client/proposals/application-safety-controls.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),applicationId=id(2),participantId=id(3),messageId=id(4),reportId=id(5),origin='https://review.example.invalid';
const base={owner,generation:1,role:'candidate',verified:true,accessToken:'synthetic.fixture.token'};
let session=base,blocked=false,reported=false,mode='normal',calls=[];
const thread={owner,generation:1,applicationId,participantId,messages:[{id:messageId,application_id:applicationId,sender_id:participantId,body:'<img onerror=alert(1)>'},{id:id(6),application_id:applicationId,sender_id:owner,body:'Own message'}]};
const config={origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 assert.equal(url,origin+'/communication/application-safety');assert.equal(options.cache,'no-store');const a=JSON.parse(options.body);calls.push(a);let status=200,r;
 if(a.action==='report'){if(reported){status=409;r={status:'report_exists'};}else{reported=true;r={status:'recorded',applicationId,messageId,reportId};}}
 else{if(a.action==='block')blocked=true;if(a.action==='unblock')blocked=false;r={status:'ok',applicationId,ownBlocked:blocked,counterpartyBlocked:true};}
 if(mode==='switch')session={...base,generation:2};
 return new Response(JSON.stringify(r),{status,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createApplicationSafetyClient(config)(thread,'status'));assert.equal(calls.length,0);
const request=createApplicationSafetyClient({...config,enabled:true});
assert.deepEqual(await request(thread,'status'),{status:'ok',ownBlocked:false});
assert.equal((await request(thread,'block')).ownBlocked,true);
assert.equal((await request(thread,'unblock')).ownBlocked,false);
await assert.rejects(()=>request(thread,'report',{messageId:id(6),category:'spam',reason:'test'}));
await assert.rejects(()=>request(thread,'report',{messageId,category:'invalid',reason:'test'}));
assert.equal((await request(thread,'report',{messageId,category:'spam',reason:'Synthetic'})).reportId,reportId);
assert.deepEqual(await request(thread,'report',{messageId,category:'spam',reason:'Synthetic'}),{status:'report_exists'});
mode='switch';await assert.rejects(()=>request(thread,'status'));session=base;mode='normal';
class Element{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.events={};this.value='';}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this.attributes[k]=v;}addEventListener(k,f){this.events[k]=f;}set innerHTML(_){throw Error('Unsafe HTML');}}
const document={createElement:t=>new Element(t)},root=new Element('root');let reads=0,own;
const controls=createApplicationSafetyControls({document,root,getSession:()=>session,request,markRead:async t=>{assert.equal(t,thread);reads++;return {marked:1};},onBlockChange:v=>own=v});
const all=(n=root)=>[n,...n.children.flatMap(all)],button=t=>all().find(n=>n.tag==='button'&&n.textContent===t),tick=()=>new Promise(r=>setImmediate(r));
controls.render(thread);assert.ok(all().some(n=>n.textContent===thread.messages[0].body));assert.ok(!all().some(n=>n.textContent==='Own message'));
button('Check block status').events.click();await tick();assert.equal(own,false);
button('Block conversation').events.click();await tick();assert.equal(own,true);
button('Unblock conversation').events.click();await tick();assert.equal(own,false);
button('Mark displayed messages as read').events.click();await tick();assert.equal(reads,1);
const reportButton=button('Report message');assert.equal(reportButton.disabled,true);
const reason=all().find(n=>n.tag==='textarea');reason.value='Synthetic report';reason.events.input();assert.equal(reportButton.disabled,false);reportButton.events.click();await tick();assert.ok(all().some(n=>n.textContent==='Report already exists'));
const stale=button('Check block status');controls.reset();const count=calls.length;stale.events.click();await tick();assert.equal(calls.length,count);assert.equal(root.children.length,0);
console.log('PASS safety client and explicit participant controls: report scope, block state, read marking and stale session boundaries');
