import assert from 'node:assert/strict';
import {createCandidateAlertWorkspace} from '../client/proposals/candidate-alert-workspace.mjs';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.events={};this.disabled=false;this.hidden=false;this.value='';}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
}
const root=new Element('root'),document={createElement:t=>new Element(t)};
const all=n=>[n,...n.children.flatMap(all)],owner='97000000-0000-4000-8000-000000000001';
let session={owner,generation:1,role:'candidate',verified:true},rows=[],calls=0,fail=false;
const w=createCandidateAlertWorkspace({enabled:true,document,root,getSession:()=>session,newId:()=>owner,request:async(_path,method)=>{assert.equal(method,'GET');calls++;if(fail)throw Error('Synthetic failure');return rows;}});
const button=t=>all(root).find(n=>n.tag==='button'&&n.textContent===t);
const articles=()=>all(root).filter(n=>n.tag==='article');
const visible=()=>articles().filter(n=>!n.hidden).map(n=>n.children[0].textContent);
const group=()=>all(root).find(n=>n.attributes.role==='group');
const fixture=(i,paused)=>({id:'97000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),user_id:owner,keyword:'Engineer '+i,industry:'',location:'',experience:'',frequency:'daily',paused});
for(const [locale,refresh,allLabel,active,paused,shown,empty,create,cancel] of [
 ['en','Load / refresh alerts','All alerts','Active only','Paused only','Showing alerts','No alerts match this filter.','Create paused alert','Cancel'],
 ['km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','ការជូនដំណឹងទាំងអស់','សកម្មប៉ុណ្ណោះ','ផ្អាកប៉ុណ្ណោះ','ការជូនដំណឹងដែលបង្ហាញ','មិនមានការជូនដំណឹងត្រូវនឹងតម្រងនេះទេ។','បង្កើតការជូនដំណឹងដែលផ្អាក','បោះបង់'],
 ['zh-Hans','加载 / 刷新提醒','全部提醒','仅启用','仅暂停','显示提醒','没有符合此筛选条件的提醒。','创建暂停的提醒','取消']
]){
 const start=calls;rows=[fixture(0,false),fixture(1,true),fixture(2,false)];assert.equal(w.sync(locale),true);assert.equal(group(),undefined);
 await button(refresh).events.click();assert.deepEqual(visible(),['Engineer 0','Engineer 1','Engineer 2']);
 const input=all(root).find(n=>n.tag==='input');input.value='Unsaved draft';
 for(const [label,expected] of [[active,['Engineer 0','Engineer 2']],[paused,['Engineer 1']],[allLabel,['Engineer 0','Engineer 1','Engineer 2']]]){
  assert.equal(button(label).events.click(),true);assert.deepEqual(visible(),expected);
  assert.ok(group().children.every(n=>n.attributes['aria-pressed']===String(n.textContent===label)));
  assert.ok(all(root).some(n=>n.textContent===shown+': '+expected.length+' / 3'));
  assert.equal(all(root).find(n=>n.tag==='input'),input);assert.equal(input.value,'Unsaved draft');assert.equal(calls,start+1);
 }
 button(paused).events.click();const stale=button(active);button(create).events.click();
 assert.ok(group().children.every(n=>n.disabled));assert.equal(stale.events.click(),false);assert.equal(button(active).events.click(),false);
 button(cancel).events.click();assert.deepEqual(visible(),['Engineer 1']);assert.equal(calls,start+1);
 rows=[fixture(0,false)];await button(refresh).events.click();assert.deepEqual(visible(),[]);
 assert.equal(all(root).find(n=>n.textContent===empty).hidden,false);
 button(allLabel).events.click();assert.equal(all(root).find(n=>n.textContent===empty).hidden,true);assert.deepEqual(visible(),['Engineer 0']);
 fail=true;await button(refresh).events.click();assert.equal(group(),undefined);fail=false;assert.equal(calls,start+3);
}
w.sync('en');rows=[fixture(0,false),fixture(1,true)];await button('Load / refresh alerts').events.click();
button('Paused only').events.click();const stale=button('Active only');
session={...session,generation:2};w.sync('en');assert.equal(group(),undefined);assert.equal(stale.events.click(),false);
await button('Load / refresh alerts').events.click();assert.deepEqual(visible(),['Engineer 0','Engineer 1']);
session=null;assert.equal(w.sync(),false);assert.equal(root.children.length,0);
console.log('PASS UX-R05: localized filters, counts, draft preservation, empty state, confirmation isolation and reset');
