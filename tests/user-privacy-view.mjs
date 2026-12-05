import assert from 'node:assert/strict';
import {startUserPrivacy} from '../client/proposals/user-privacy-view.mjs';
const owner='12345678-1234-1234-1234-123456789abc',requestId='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',origin='https://fixture.invalid',time='2026-12-03T12:00:00.000Z';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.value='';this.events={};this.disabled=false;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(){}
 addEventListener(name,fn){this.events[name]=fn;}
 click(){if(!this.disabled)this.events.click?.();}
}
const root=new Element('main'),document={createElement:tag=>new Element(tag)},nodes=(el=root)=>[el,...el.children.flatMap(c=>nodes(c))],find=(tag,text)=>nodes().find(n=>n.tag===tag&&(text===undefined||n.textContent===text)),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAccount:true,accessToken:'synthetic.fixture.token'},locale='en',calls=[],files=[],mode='normal',held,ids=0;
const profile=Object.fromEntries(['full_name','phone','location','bio','discipline','experience','education','employment_history','skills','qualifications','job_preferences'].map(k=>[k,null]));
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const options={origin,document,root,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,makeId:()=>{ids++;return requestId;},saveFile:(name,body)=>files.push({name,body}),fetchImpl:async(url,opts)=>{
 const path=new URL(url).pathname,input=opts.body?JSON.parse(opts.body):null;calls.push({path,input});
 if(mode==='hold')return new Promise(resolve=>held=resolve);
 if(mode==='fail')throw Error('synthetic failure');
 if(path==='/privacy/profile-export')return json({status:'ok',schema:'pkaajobs-profile-export-v1',scope:'selected-profile-fields-only',exportedAt:time,profile:{...profile,private:'PRIVATE'}});
 if(path==='/privacy/requests')return json({status:'pending_review',requestId:input.requestId,type:input.type,accountDeleted:false},202);
 return json({status:'ok',requestId:input.requestId,type:'data-access-review',reviewState:'under_review',createdAt:time,updatedAt:time,scope:'review-status-only'});
}};
assert.equal(startUserPrivacy(options).sync(),false);assert.equal(root.children.length,0);
const view=startUserPrivacy({...options,enabled:true});assert.ok(find('h3','Privacy Center'));
let submit=find('button','Submit review request');assert.equal(submit.disabled,true);submit.click();assert.equal(calls.length,0);
const confirm=()=>{const cb=nodes().find(n=>n.type==='checkbox');cb.checked=true;cb.events.change();};
mode='fail';confirm();submit.click();await tick();await tick();assert.equal(ids,1);assert.ok(find('button','Retry same request'));assert.equal(find('select').disabled,true);
mode='normal';confirm();find('button','Retry same request').click();await tick();await tick();assert.equal(ids,1);assert.deepEqual(calls[0].input,calls[1].input);assert.ok(find('p',requestId+' · Data access review · Pending review'));
find('button','Check status').click();await tick();await tick();assert.ok(find('p',requestId+' · Data access review · Under review'));
find('button','Download selected profile fields (JSON)').click();await tick();await tick();assert.equal(files.length,1);assert.equal(files[0].name,'pkaajobs-profile.json');assert.deepEqual(JSON.parse(files[0].body).profile,profile);
locale='km';view.sync();assert.ok(find('h3','មជ្ឈមណ្ឌលឯកជនភាព'));locale='zh-Hans';view.sync();assert.ok(find('h3','隐私中心'));locale='en';view.sync();
mode='hold';find('button','Download selected profile fields (JSON)').click();await tick();session={...session,generation:2,verifiedAccount:false};view.sync();assert.equal(root.children.length,0);
held(json({status:'ok',schema:'pkaajobs-profile-export-v1',scope:'selected-profile-fields-only',exportedAt:time,profile}));await tick();await tick();assert.equal(files.length,1);assert.equal(root.children.length,0);
view.destroy();assert.equal(view.sync(),false);
console.log('PASS user privacy center confirmation, same-ID retry, minimized export, locales and logout cleanup');
