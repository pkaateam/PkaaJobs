import assert from 'node:assert/strict';
import {renderApplicationThread as render} from '../client/proposals/application-messaging-view.mjs';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 set innerHTML(_){throw Error('Unsafe HTML assignment');}
}
const document={createElement:t=>new Element(t)},root=new Element('root');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const session={owner:id(1),generation:1,role:'candidate',verified:true};
const body='<img src=x onerror=alert(1)> & Khmer ខ្មែរ';
const message={id:id(4),application_id:id(3),sender_id:id(2),body,created_at:'2026-12-03T00:00:00Z'};
const thread={applicationId:id(3),owner:id(1),generation:1,participantId:id(2),hasEarlier:true,messages:[message]};
const run=(over={})=>render({document,root,session,thread,...over});
assert.equal(run(),true);
const section=root.children[0],list=section.children.find(x=>x.tag==='ol');
assert.equal(list.children[0].children[1].textContent,body);
assert.equal(list.children[0].children[1].children.length,0);
assert.equal(list.children[0].children[2].attributes.datetime,message.created_at);
assert.equal(list.children[0].children[0].textContent,'Other participant');
assert.equal(run({locale:'km'}),true);assert.equal(root.children[0].attributes.lang,'km');
assert.equal(run({locale:'zh'}),true);assert.equal(root.children[0].attributes.lang,'zh-Hans');
assert.equal(run({locale:'unknown'}),true);assert.equal(root.children[0].attributes.lang,'en');
assert.equal(run({session:null}),false);assert.equal(root.children[0].children.some(x=>x.tag==='ol'),false);
assert.equal(run({session:{...session,role:'admin'}}),false);
for(const t of [{...thread,owner:id(9)},{...thread,generation:2},{...thread,participantId:id(1)},{...thread,messages:[{...message,sender_id:id(9)}]},{...thread,messages:[{...message,application_id:id(9)}]},{...thread,messages:[message,message]},{...thread,messages:[{...message,body:'   '}]},{...thread,messages:[{...message,body:'x'.repeat(2001)}]},{...thread,messages:[{...message,created_at:'invalid'}]},{...thread,messages:Array(51).fill(message)}]){
 run();assert.throws(()=>run({thread:t}));assert.equal(root.children.length,0,'Previous account content not cleared');
}
assert.equal(run({thread:{...thread,messages:[]}}),true);
assert.equal(root.children[0].children.some(x=>x.textContent==='No messages yet.'),true);
assert.equal(run({thread:{...thread,messages:[{...message,sender_id:session.owner}]}}),true);
assert.equal(root.children[0].children.find(x=>x.tag==='ol').children[0].children[0].textContent,'You');
// LANG-R01: match the main website's canonical Simplified Chinese locale.
for(const [locale,lang,heading] of [['zh-Hans','zh-Hans','求职申请对话'],['zh','zh-Hans','求职申请对话'],['km','km','ការសន្ទនាអំពីពាក្យសុំការងារ'],['en','en','Application conversation'],['zh-Hant','en','Application conversation'],['unknown','en','Application conversation'],[null,'en','Application conversation'],[{},'en','Application conversation']]){
 assert.equal(run({locale}),true);
 const section=root.children[0];
 assert.equal(section.attributes.lang,lang);
 assert.equal(section.children[0].textContent,heading);
 assert.equal(section.children.find(x=>x.tag==='ol').children[0].children[1].textContent,body);
}
console.log('PASS LANG-R01 thread locale aliases, fallback and original message preservation');
console.log('PASS localized review-only message presentation, safe text, identity binding and malformed response rejection');
