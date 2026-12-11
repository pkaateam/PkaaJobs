import assert from 'node:assert/strict';
import {createApplicationMessagingWorkspace as make} from '../client/proposals/application-messaging-workspace.mjs';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.events={};this.value='';}
 append(...n){this.children.push(...n);}
 replaceChildren(...n){this.children=n;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
 set innerHTML(_){throw Error('Unsafe HTML');}
}
const document={createElement:t=>new Element(t)},root=new Element('root');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const base={owner:id(1),generation:1,role:'candidate',verified:true};
let session=base,calls=[];
const actions={latest:async()=>calls.push('latest'),older:async()=>calls.push('older'),send:async body=>calls.push(body)};
const config={document,root,getSession:()=>session,actions};
const applicationId=id(3),body='<img src=x onerror=alert(1)> ខ្មែរ 中文';
const thread={applicationId,owner:base.owner,generation:1,participantId:id(2),hasEarlier:true,messages:[{id:id(4),application_id:applicationId,sender_id:id(2),body,created_at:'2026-12-03T00:00:00Z'}]};
const state={status:'ready',applicationId,thread,latest:true,canSend:true,pending:false};
const all=(n=root)=>[n,...n.children.flatMap(all)];
const find=tag=>all().find(n=>n.tag===tag);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
assert.equal(make(config).render(state),false);assert.equal(find('form'),undefined);
const w=make({...config,enabled:true});
assert.equal(w.render(state),true);assert.ok(all().some(n=>n.textContent===body));assert.equal(find('form').children.length,2);
const status=all().find(n=>n.attributes.role==='status');assert.equal(status.attributes['aria-live'],'polite');
const submit=()=>find('form').events.submit({preventDefault(){}});
find('textarea').value=' ';submit();assert.equal(calls.length,0);assert.match(status.textContent,/2,000/);
find('textarea').value='New message';submit();submit();await tick();assert.deepEqual(calls,['New message']);
w.render(state,'km');assert.equal(root.children[0].attributes.lang,'km');w.render(state,'zh');assert.equal(root.children[0].attributes.lang,'zh-Hans');
const stale=find('form'),staleInput=find('textarea');staleInput.value='Stale draft';session={...base,generation:2};stale.events.submit({preventDefault(){}});await tick();assert.equal(calls.length,1);
assert.throws(()=>w.render(state));assert.equal(root.children.length,0);
session=base;w.render({...state,pending:true,canSend:false});assert.equal(find('form'),undefined);
w.render({...state,latest:false,canSend:false});assert.equal(find('form'),undefined);
w.render(state);const older=all().find(n=>n.tag==='button'&&n.textContent==='Earlier messages');older.events.click();await tick();assert.equal(calls.at(-1),'older');
w.render(state);const old=all().find(n=>n.tag==='button'&&n.textContent==='Latest messages');w.reset();old.events.click();await tick();assert.equal(calls.at(-1),'older');assert.equal(root.children.length,0);
// LANG-R01: outer workspace and nested thread use the same supported locale.
for(const [locale,lang,title] of [['zh-Hans','zh-Hans','消息'],['zh','zh-Hans','消息'],['km','km','សារ'],['en','en','Messages'],['zh-Hant','en','Messages'],['unknown','en','Messages'],[null,'en','Messages'],[{},'en','Messages']]){
 assert.equal(w.render(state,locale),true);
 const sections=all().filter(n=>n.tag==='section');
 assert.equal(sections.length,2);
 assert.ok(sections.every(n=>n.attributes.lang===lang));
 assert.equal(sections[0].children[0].textContent,title);
 assert.ok(all().some(n=>n.textContent===body));
}
console.log('PASS LANG-R01 nested workspace locale consistency and original message preservation');
console.log('PASS review workspace: safe text, locales, explicit composition, paging and stale controls');
