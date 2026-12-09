import assert from 'node:assert/strict';
import {startPrivacyAdmin} from '../client/proposals/privacy-admin-view.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),target=id(2),requestId=id(3),eventId=id(4),origin='https://fixture.invalid';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.value='';this.events={};this.disabled=false;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(){}
 addEventListener(name,fn){this.events[name]=fn;}
 click(){if(!this.disabled)this.events.click?.();}
}
const root=new Element('main'),document={createElement:tag=>new Element(tag)};
const nodes=(el=root)=>[el,...el.children.flatMap(c=>nodes(c))];
const find=(tag,text)=>nodes().find(n=>n.tag===tag&&(text===undefined||n.textContent===text));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'},locale='en',calls=[],held=null,hold=false;
const record={ownerId:target,requestId,type:'data-access-review',reviewState:'pending_review',createdAt:'2026-12-03T11:00:00.000001Z',secret:'PRIVATE'};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const list=()=>json({status:'ok',page:{records:[record],nextCursor:null,deletionEnabled:false}});
const options={origin,document,root,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,makeId:()=>eventId,fetchImpl:async(url,opts)=>{
 assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');const input=JSON.parse(opts.body);calls.push({url,input});
 if(hold)return new Promise(resolve=>held=resolve);
 if(url.endsWith('/requests'))return list();
 assert.deepEqual(input,{ownerId:target,requestId,eventId,priorState:'pending_review',nextState:'under_review',reasonCode:'review_started',confirmation:true});
 return json({status:'recorded',eventId,requestId,reviewState:'under_review',accountDeleted:false},201);
}};
assert.equal(startPrivacyAdmin(options).sync(),false);assert.equal(calls.length,0);
const view=startPrivacyAdmin({...options,enabled:true});assert.ok(find('h3','Privacy requests'));
find('button','Search').click();await tick();await tick();
assert.equal(calls.length,1);assert.ok(find('dd',requestId));assert.ok(!nodes().some(n=>n.textContent.includes('PRIVATE')));
find('button','Start review').click();const submit=find('button','Record decision');assert.equal(submit.disabled,true);submit.click();assert.equal(calls.length,1);
const checkbox=nodes().find(n=>n.type==='checkbox');checkbox.checked=true;checkbox.events.change();submit.click();await tick();await tick();assert.equal(calls.length,2);assert.ok(find('p','Review recorded.'));
locale='km';view.sync();assert.ok(find('h3','សំណើឯកជនភាព'));
locale='zh';view.sync();assert.ok(find('h3','隐私请求'));
locale='en';view.sync();hold=true;find('button','Search').click();await tick();session={...session,verifiedAdmin:false,generation:2};view.sync();assert.equal(root.children.length,0);held(list());await tick();await tick();assert.equal(root.children.length,0);
view.destroy();assert.equal(view.sync(),false);
console.log('PASS inactive privacy dashboard: minimized records, explicit decision confirmation, locale switching and stale-session clearing');
