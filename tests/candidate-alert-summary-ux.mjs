import assert from 'node:assert/strict';
import {createCandidateAlertWorkspace} from '../client/proposals/candidate-alert-workspace.mjs';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.events={};this.disabled=false;this.value='';}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
}
const root=new Element('root'),document={createElement:t=>new Element(t)};
const all=n=>[n,...n.children.flatMap(all)],owner='97000000-0000-4000-8000-000000000001';
let session={owner,generation:1,role:'candidate',verified:true},rows=[],calls=0,fail=false,resolve;
let delayed=false;
const w=createCandidateAlertWorkspace({enabled:true,document,root,getSession:()=>session,newId:()=>owner,request:async(_path,method)=>{
 assert.equal(method,'GET');calls++;if(fail)throw Error('Synthetic failure');
 if(delayed)return new Promise(r=>{resolve=r;});
 return rows;
}});
const button=t=>all(root).find(n=>n.tag==='button'&&n.textContent===t);
const summary=()=>all(root).find(n=>n.tag==='section'&&n.attributes['aria-label']);
const fixture=(count,paused)=>Array.from({length:count},(_,i)=>({id:'97000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),user_id:owner,keyword:'Engineer',industry:'',location:'',experience:'',frequency:'daily',paused:i<paused}));
for(const [locale,refresh,title,saved,active,paused,remaining] of [
 ['en','Load / refresh alerts','Alert summary','Saved alerts','Active','Paused','Remaining capacity'],
 ['km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','សេចក្តីសង្ខេបការជូនដំណឹង','ការជូនដំណឹងដែលបានរក្សាទុក','សកម្ម','ផ្អាក','ចំនួនដែលអាចបង្កើតបន្ថែម'],
 ['zh-Hans','加载 / 刷新提醒','提醒概览','已保存提醒','启用','已暂停','剩余容量']
]){
 const before=calls;assert.equal(w.sync(locale),true);assert.equal(calls,before);assert.equal(summary(),undefined);
 for(const [count,p] of [[0,0],[5,2],[30,30],[30,0]]){
  rows=fixture(count,p);assert.equal(await button(refresh).events.click(),true);
  assert.equal(summary().attributes['aria-label'],title);
  assert.deepEqual(summary().children.map(n=>n.textContent),[title,saved+': '+count+' / 30',active+': '+(count-p),paused+': '+p,remaining+': '+(30-count)]);
 }
 fail=true;assert.equal(await button(refresh).events.click(),false);assert.equal(summary(),undefined);fail=false;
 assert.equal(calls,before+5);
}
w.sync('en');rows=fixture(5,2);await button('Load / refresh alerts').events.click();assert.ok(summary());
delayed=true;const pending=button('Load / refresh alerts').events.click();assert.equal(summary(),undefined);
session={...session,generation:2};w.sync('en');resolve(rows);assert.equal(await pending,false);assert.equal(summary(),undefined);delayed=false;
session=null;assert.equal(w.sync(),false);assert.equal(root.children.length,0);
console.log('PASS UX-R04: 12 localized summary states, refresh failures, loading and session change');
