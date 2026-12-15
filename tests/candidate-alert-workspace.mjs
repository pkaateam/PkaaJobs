import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCandidateAlertWorkspace} from '../client/proposals/candidate-alert-workspace.mjs';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.value='';this.disabled=false;this.events={};this.attributes={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
 set innerHTML(_){throw Error('Unsafe HTML');}
}
const root=new Element('root'),document={createElement:t=>new Element(t)};
const all=n=>[n,...n.children.flatMap(all)],button=t=>all(root).find(n=>n.tag==='button'&&n.textContent===t);
const click=t=>{const n=button(t);assert.ok(n,'Missing control '+t);return n.events.click();};
const owner='97000000-0000-4000-8000-000000000001',other='97000000-0000-4000-8000-000000000002',id='97000000-0000-4000-8000-000000000003';
let session={owner,generation:1,role:'candidate',verified:true},calls=[],data=[],defer=null,delay=false,fail=false;
const request=async(path,method,body)=>{
 const q=new URL(path,'https://fixture.invalid').searchParams,u=q.get('user_id').slice(3);
 calls.push({method,body,u});assert.equal(u,session.owner);
 if(delay){delay=false;return new Promise(resolve=>{defer=resolve;});}
 if(method==='GET')return data.filter(r=>r.user_id===u);
 if(fail)throw Error('Private raw provider error');
 if(method==='POST'){assert.equal(body.paused,true);data.push(body);return [body];}
 const old=data.find(r=>r.id===q.get('id').slice(3)&&r.user_id===u);assert.ok(old);
 if(method==='DELETE'){data=data.filter(r=>r!==old);return [old];}
 Object.assign(old,body);return [old];
};
const config={document,root,getSession:()=>session,request,newId:()=>id};
const disabled=createCandidateAlertWorkspace(config);assert.equal(disabled.sync(),false);assert.equal(calls.length,0);
const w=createCandidateAlertWorkspace({...config,enabled:true});assert.equal(w.sync(),true);assert.equal(calls.length,0);
await click('Load / refresh alerts');assert.equal(calls.length,1);
const fields=all(root).filter(n=>n.tag==='input');fields[0].value='<img onerror=alert(1)>';
click('Create paused alert');assert.equal(calls.length,1);click('Cancel');assert.equal(calls.length,1);
all(root).filter(n=>n.tag==='input')[0].value='Engineer';
click('Create paused alert');await click('Confirm change');assert.equal(calls.length,2);assert.equal(data[0].keyword,'Engineer');assert.equal(data[0].paused,true);
assert.equal(button('Create paused alert'),undefined);await click('Load / refresh alerts');
const stale=button('Resume');click('Resume');assert.equal(calls.length,3);await stale.events.click();assert.equal(calls.length,3);
await click('Confirm change');assert.equal(data[0].paused,false);
await click('Load / refresh alerts');click('Review edit');await click('Confirm change');assert.equal(calls.at(-1).method,'PATCH');
await click('Load / refresh alerts');click('Delete');click('Cancel');assert.equal(data.length,1);
click('Delete');fail=true;await click('Confirm change');assert.equal(data.length,1);assert.ok(!all(root).some(n=>n.textContent.includes('Private raw provider error')));assert.equal(button('Delete'),undefined);
fail=false;await click('Load / refresh alerts');click('Delete');await click('Confirm change');assert.equal(data.length,0);
await click('Load / refresh alerts');const old=button('Create paused alert');delay=true;const pending=click('Load / refresh alerts');
session={owner:other,generation:2,role:'candidate',verified:true};assert.equal(w.sync('km'),true);defer([{id,user_id:owner,keyword:'Private owner',industry:'',location:'',experience:'',frequency:'daily',paused:true}]);assert.equal(await pending,false);
assert.equal(root.children[0].attributes.lang,'km');assert.ok(!all(root).some(n=>n.textContent.includes('Private owner')));const count=calls.length;await old.events.click();assert.equal(calls.length,count);
assert.equal(w.sync('zh-Hans'),true);assert.equal(root.children[0].attributes.lang,'zh-Hans');assert.ok(button('加载 / 刷新提醒'));
session={owner:other,generation:3,role:'employer',verified:true};assert.equal(w.sync(),false);assert.equal(root.hidden,true);assert.equal(root.children.length,0);
session={owner,generation:4,role:'candidate',verified:true};w.sync();delay=true;const logout=click('Load / refresh alerts');w.reset();session=null;defer([]);assert.equal(await logout,false);assert.equal(root.hidden,true);assert.equal(root.children.length,0);
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.ok(html.includes('const candidateCloudAlertsReleased=false;'));assert.ok(html.includes('createCandidateAlertWorkspace({enabled:candidateCloudAlertsReleased'));assert.ok(html.includes('window.addEventListener(\'pkaa-business-reset\',()=>{resetPending=true;reset();});'));assert.ok(html.includes('Device-only alerts for verified candidates.'));
console.log('PASS gated candidate alert workspace: explicit confirmation, CRUD, failure refresh, stale controls, account switch, logout, locale and preserved device UI (synthetic DOM)');
