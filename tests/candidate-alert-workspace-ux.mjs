import assert from 'node:assert/strict';
import {createCandidateAlertWorkspace} from '../client/proposals/candidate-alert-workspace.mjs';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.value='';this.disabled=false;this.events={};this.attributes={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
}
const root=new Element('root'),document={createElement:t=>new Element(t)};
const all=n=>[n,...n.children.flatMap(all)];
const owner='97000000-0000-4000-8000-000000000001';
const session={owner,generation:1,role:'candidate',verified:true};
let rows=[],calls=0;
const w=createCandidateAlertWorkspace({enabled:true,document,root,getSession:()=>session,newId:()=>owner,request:async(_path,method)=>{assert.equal(method,'GET');calls++;return rows;}});
const texts=()=>all(root).map(n=>n.textContent);
const button=t=>all(root).find(n=>n.tag==='button'&&n.textContent===t);
const fixtures=[["en","Load / refresh alerts","Create paused alert","Saved alerts","Create a paused alert to get started. Review and confirm before saving.","Alerts loaded. Review your preferences below.","You have reached the 30-alert limit. Delete an existing alert before creating another."],["km","ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព","បង្កើតការជូនដំណឹងដែលផ្អាក","ការជូនដំណឹងដែលបានរក្សាទុក","បង្កើតការជូនដំណឹងដែលផ្អាក ដើម្បីចាប់ផ្តើម។ សូមពិនិត្យ និងបញ្ជាក់មុនរក្សាទុក។","បានផ្ទុកការជូនដំណឹង។ សូមពិនិត្យចំណូលចិត្តខាងក្រោម។","អ្នកបានឈានដល់ដែនកំណត់ ៣០។ សូមលុបការជូនដំណឹងមួយ មុនបង្កើតថ្មី។"],["zh-Hans","加载 / 刷新提醒","创建暂停的提醒","已保存提醒","创建一个暂停的提醒以开始。保存前请审核并确认。","提醒已加载。请查看下方偏好设置。","已达到 30 条提醒上限。请先删除现有提醒再创建。"]];
for(const [locale,refresh,create,count,empty,ready,limit] of fixtures){
 const start=calls;rows=[];assert.equal(w.sync(locale),true);assert.equal(calls,start);
 assert.ok(!texts().some(t=>t.startsWith(count+':')));
 await button(refresh).events.click();
 assert.ok(texts().includes(count+': 0 / 30'));assert.ok(texts().includes(empty));assert.equal(button(create).disabled,false);
 rows=Array.from({length:30},(_,i)=>({id:'97000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),user_id:owner,keyword:'Engineer',industry:'',location:'',experience:'',frequency:'daily',paused:true}));
 await button(refresh).events.click();
 assert.ok(texts().includes(count+': 30 / 30'));assert.ok(texts().includes(ready));assert.ok(texts().includes(limit));assert.ok(!texts().includes(empty));assert.equal(button(create).disabled,true);
 await button(create).events.click();assert.equal(calls,start+2);
 rows=rows.slice(0,29);await button(refresh).events.click();
 assert.ok(texts().includes(count+': 29 / 30'));assert.ok(!texts().includes(limit));assert.equal(button(create).disabled,false);
 assert.equal(calls,start+3);
}
console.log('PASS UX-R01: localized empty, loaded, full and below-quota states; explicit refresh only');
