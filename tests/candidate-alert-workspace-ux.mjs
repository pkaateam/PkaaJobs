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
// UX-R02: show exact action and all six preference fields before confirmation.
for(const [locale,refresh,create,edit,pause,resume,remove,cancel,any,active,paused] of [
 ['en','Load / refresh alerts','Create paused alert','Review edit','Pause','Resume','Delete','Cancel','Any','Active','Paused'],
 ['km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','ផ្អាក','បន្ត','លុប','បោះបង់','ទាំងអស់','សកម្ម','ផ្អាក'],
 ['zh-Hans','加载 / 刷新提醒','创建暂停的提醒','审核编辑','暂停','恢复','删除','取消','不限','启用','已暂停']
]){
 w.sync(locale);rows=[{id:'97000000-0000-4000-8000-000000000010',user_id:owner,keyword:'Engineer',industry:'',location:'Phnom Penh',experience:'',frequency:'daily',paused:true}];
 await button(refresh).events.click();const before=calls;
 const check=(action,status,keyword)=>{
  button(action).events.click();const review=all(root).find(n=>n.tag==='dl');assert.ok(review);
  const parent=all(root).find(n=>n.children.includes(review));assert.equal(parent.children[1].textContent,action);
  assert.equal(review.children.filter(n=>n.tag==='dt').length,6);
  const values=review.children.filter(n=>n.tag==='dd').map(n=>n.textContent);
  assert.equal(values.length,6);assert.equal(values[0],keyword);assert.equal(values[1],any);assert.equal(values[3],any);assert.equal(values[5],status);
  button(cancel).events.click();assert.equal(calls,before);assert.ok(!all(root).some(n=>n.tag==='dl'));
 };
 check(create,paused,any);check(edit,paused,'Engineer');check(resume,active,'Engineer');check(remove,paused,'Engineer');
 rows=[{...rows[0],paused:false}];await button(refresh).events.click();
 button(pause).events.click();const review=all(root).find(n=>n.tag==='dl');assert.equal(review.children.at(-1).textContent,paused);
 assert.equal(all(root).find(n=>n.children.includes(review)).children[1].textContent,pause);
 button(cancel).events.click();assert.equal(calls,before+1);
}
console.log('PASS UX-R02: five explicit confirmation actions, six labeled values, cancel without mutation in three locales');
// UX-R03: local validation keeps draft fields intact and does not request writes.
for(const [locale,refresh,create,edit,cancel,keywordLabel,industryLabel,frequencyLabel] of [
 ['en','Load / refresh alerts','Create paused alert','Review edit','Cancel','Job keywords','Industry','Frequency'],
 ['km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','បោះបង់','ពាក្យគន្លឹះការងារ','វិស័យ','ប្រេកង់'],
 ['zh-Hans','加载 / 刷新提醒','创建暂停的提醒','审核编辑','取消','职位关键词','行业','频率']
]){
 w.sync(locale);rows=[{id:'97000000-0000-4000-8000-000000000010',user_id:owner,keyword:'Engineer',industry:'',location:'Phnom Penh',experience:'',frequency:'daily',paused:true}];
 await button(refresh).events.click();const before=calls;
 for(const action of [create,edit]){
  const control=button(action),form=all(root).find(n=>n.children.includes(control));
  const fields=all(form).filter(n=>n.tag==='input'||n.tag==='select'),feedback=all(form).find(n=>n.attributes.role==='alert');
  fields[0].value='A'.repeat(121);fields[1].value='B'.repeat(101);fields[4].value='invalid';
  assert.equal(control.events.click(),false);assert.equal(calls,before);assert.ok(!all(root).some(n=>n.tag==='dl'));
  for(const i of [0,1,4])assert.equal(fields[i].attributes['aria-invalid'],'true');
  assert.equal(fields[2].attributes['aria-invalid'],'false');assert.equal(fields[0].value.length,121);
  for(const label of [keywordLabel,industryLabel,frequencyLabel])assert.ok(feedback.textContent.includes(label+':'));
  fields[0].value='  '+ 'A'.repeat(120)+'  ';fields[1].value='B'.repeat(100);fields[4].value='weekly';
  control.events.click();assert.equal(calls,before);assert.equal(feedback.textContent,'');
  assert.ok(fields.every(n=>n.attributes['aria-invalid']==='false'));
  const details=all(root).find(n=>n.tag==='dl');assert.ok(details);assert.equal(details.children[1].textContent,'A'.repeat(120));
  button(cancel).events.click();assert.equal(calls,before);
 }
}
console.log('PASS UX-R03: localized invalid fields, retained draft, exact limits, correction and confirmation without writes');
