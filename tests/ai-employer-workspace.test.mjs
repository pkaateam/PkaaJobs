import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountEmployerWorkspace as mount} from '../client/proposals/ai-employer-workspace.mjs';
class Node extends EventTarget{constructor(tag=''){super();this.tag=tag;this.children=[];this.attributes={};this.style={};this.hidden=false;this.open=true;this.value='';this.checked=false;this.disabled=false;this.textContent='';}append(...items){this.children.push(...items);}setAttribute(k,v){this.attributes[k]=v;}fire(name){this.dispatchEvent(new Event(name));}}
function fixture(verified=true){
 const panel=new Node('details');let allow=verified,lang='en';
 const find=(n,id)=>n.id===id?n:n.children.map(c=>find(c,id)).find(Boolean);
 const document={createElement:t=>new Node(t),getElementById:id=>find(panel,id)};
 const view=mount({document,panel,getLocale:()=>lang,isAllowed:()=>allow});
 const at=s=>document.getElementById('localEmployerPreparation'+s);
 return {panel,document,view,root:at(''),goal:at('Goal'),consent:at('Consent'),run:at('Run'),clear:at('Clear'),out:at('Result'),allow:v=>allow=v,lang:v=>lang=v};
}
const choose=(f,v='duties')=>{f.goal.value=v;f.goal.fire('change');};
const generate=f=>{choose(f);f.consent.checked=true;f.consent.fire('change');f.run.fire('click');};
const empty=f=>{assert.equal(f.out.textContent,'');assert.equal(f.consent.checked,false);assert.equal(f.run.disabled,true);};
test('unverified employer workspace hidden; positive verified role reveals empty component',()=>{const f=fixture(false);assert.equal(f.root.hidden,true);generate(f);empty(f);f.allow(true);f.view.sync();assert.equal(f.root.hidden,false);empty(f);});
test('explicit consent and selected goal required; all three localized outputs',()=>{const f=fixture();const results=[];for(const lang of ['en','km','zh-Hans']){f.lang(lang);f.view.sync();choose(f);f.run.fire('click');empty(f);generate(f);results.push(f.out.textContent);}assert.equal(new Set(results).size,3);assert.ok(results.every(Boolean));});
test('withdrawal, goal changes and clear remove previous result',()=>{const f=fixture();generate(f);assert.ok(f.out.textContent);f.consent.checked=false;f.consent.fire('change');empty(f);generate(f);choose(f,'conditions');empty(f);generate(f);f.clear.fire('click');empty(f);});
test('role changes, refresh invalidation and closed panel fail closed',()=>{const f=fixture();generate(f);f.view.invalidate();empty(f);generate(f);f.allow(false);f.view.sync();empty(f);assert.equal(f.root.hidden,true);f.allow(true);f.view.sync();f.panel.open=false;generate(f);empty(f);});
test('non-submit buttons, accessible live region, duplicate mount prevention',()=>{const f=fixture();assert.equal(f.run.type,'button');assert.equal(f.clear.type,'button');assert.equal(f.out.attributes.role,'status');assert.equal(f.out.attributes['aria-live'],'polite');assert.equal(mount({document:f.document,panel:f.panel,getLocale:()=> 'en',isAllowed:()=>true}),null);});
test('actual index mounts only verified employer workspace and binds lifecycle',()=>{const h=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.ok(h.includes("import('./client/proposals/ai-employer-workspace.mjs')"));assert.ok(h.includes("const panel=el('employerVacancies')"));assert.ok(h.includes("currentUser?.id===account.user.id&&canPostAsEmployer()"));for(const e of ['pkaa-business-auth-change','pkaa-business-reset','pkaa-auth-locale','pkaa-local-preparation-session-refresh','pagehide','toggle'])assert.match(h,new RegExp("addEventListener\\('"+e+"',view\\.(?:sync|invalidate)\\)"));});
