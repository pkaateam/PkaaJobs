import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {mountRecruitmentPhraseWorkspace as mount} from '../client/proposals/ai-multilingual-workspace.mjs';
class Node extends EventTarget{
 constructor(){super();this.children=[];this.attributes={};this.style={};this.value='';this.checked=false;this.disabled=false;this.textContent='';}
 append(...items){this.children.push(...items);}setAttribute(k,v){this.attributes[k]=v;}fire(name){this.dispatchEvent(new Event(name));}
}
function fixture(){
 const panel=new Node();let locale='en',active=true;
 const find=(n,id)=>n.id===id?n:n.children.map(c=>find(c,id)).find(Boolean);
 const document={createElement:()=>new Node(),getElementById:id=>find(panel,id)};
 const view=mount({document,panel,getLocale:()=>locale,isActive:()=>active});
 const at=s=>document.getElementById('localRecruitmentPhrase'+s);
 return {panel,document,view,root:at(''),phrase:at('Choice'),from:at('From'),to:at('To'),consent:at('Consent'),run:at('Run'),clear:at('Clear'),out:at('Result'),locale:v=>locale=v,active:v=>active=v};
}
const choose=(f,from='en',to='km',id='confirm-interview')=>{for(const [node,value] of [[f.phrase,id],[f.from,from],[f.to,to]]){node.value=value;node.fire('change');}};
const consent=f=>{f.consent.checked=true;f.consent.fire('change');};
const generate=f=>{choose(f);consent(f);f.run.fire('click');};
const withdrawn=f=>{assert.equal(f.consent.checked,false);assert.equal(f.run.disabled,true);assert.equal(f.out.textContent,'');};
const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const atRevision=(revision,path)=>execFileSync('git',['show',`${revision}:${path}`],{cwd:root,encoding:'utf8'});
const acceptedPhraseHost=()=>atRevision('54937364984948f205af887284f2da5cb782b1c9','index.html');
test('starts empty and requires fresh consent for known phrase and language pair',()=>{const f=fixture();withdrawn(f);choose(f);f.run.fire('click');withdrawn(f);generate(f);assert.match(f.out.textContent,/interview/);assert.match(f.out.textContent,/\p{Script=Khmer}/u);});
test('all eighteen fixed phrase combinations render source and target text',()=>{const f=fixture();let count=0;for(const id of ['confirm-requirements','confirm-interview','confirm-conditions'])for(const a of ['en','km','zh'])for(const b of ['en','km','zh'])if(a!==b){choose(f,a,b,id);consent(f);f.run.fire('click');assert.ok(f.out.textContent);count++;}assert.equal(count,18);});
test('selection changes, including unannounced changes, invalidate consent',()=>{const f=fixture();generate(f);f.to.value='zh';f.run.fire('click');withdrawn(f);for(const node of [f.phrase,f.from,f.to]){generate(f);node.fire('change');withdrawn(f);}});
test('withdrawal, lifecycle reset, locale change and clear remove result',()=>{const f=fixture();generate(f);f.consent.checked=false;f.consent.fire('change');withdrawn(f);for(const action of [()=>f.view.reset(),()=>f.clear.fire('click'),()=>{f.locale('zh-Hans');f.view.sync();}]){generate(f);action();withdrawn(f);assert.equal(f.phrase.value,'');}});
test('inactive, invalid and same-language inputs abstain',()=>{const f=fixture();for(const [from,to] of [['en','en'],['en','fr'],['zh','zh-CN']]){choose(f,from,to);consent(f);f.run.fire('click');withdrawn(f);}generate(f);f.active(false);f.run.fire('click');withdrawn(f);});
test('accessible result, non-submit controls and duplicate mount prevention',()=>{const f=fixture();assert.equal(f.out.attributes.role,'status');assert.equal(f.out.attributes['aria-live'],'polite');assert.equal(f.run.type,'button');assert.equal(f.clear.type,'button');assert.equal(mount({document:f.document,panel:f.panel,getLocale:()=> 'en',isActive:()=>true}),null);});
test('exact additive index and historical integrity changes preserve accepted revision and original translation code',()=>{
 const prior=path=>atRevision('811cbaec47d5da645f8d42f0d34e12607c7cff25',path);
 const patch=JSON.parse(read('docs/ai-r05-b-index-extension.json'));
 for(const [path,extension] of [['index.html',patch.index],['tests/ai-r03-final-acceptance.test.mjs',patch.historicalTest]]){
  const old=prior(path);assert.equal(old.split(extension.anchor).length,2);
  let current=path==='index.html'?acceptedPhraseHost():read(path);
  if(path==='tests/ai-r03-final-acceptance.test.mjs'){
   const native=JSON.parse(read('docs/ai-r05-d-auth-extension.json')).historicalTest;
   assert.equal(current.split(native.anchor+native.addition).length,2);
   current=current.replace(native.anchor+native.addition,native.anchor);
  }
  assert.equal(current,old.replace(extension.anchor,extension.anchor+extension.addition));
 }
 for(const path of ['docs/ai-r03-final-acceptance.json','docs/ai-r04-final-acceptance.json','client/proposals/ai-multilingual-foundation.mjs','.github/workflows/ai-r01-core-regression.yml','.github/workflows/ai-r04-employer-regression.yml'])assert.equal(read(path),prior(path));
 const hook=patch.index.addition;assert.ok(hook.includes("panel=el('smartTranslate')"));for(const event of ['pkaa-business-reset','pkaa-business-auth-change','pkaa-local-preparation-session-refresh','pagehide','pkaa-auth-locale','close','click','hidden'])assert.ok(hook.includes(event));
 const currentHost=read('index.html');
 const translationPanel=/<section id="smartTranslate"[\s\S]*?<\/section>/;
 const acceptedPanel=acceptedPhraseHost().match(translationPanel)?.[0];
 assert.ok(acceptedPanel);
 assert.equal(currentHost.match(translationPanel)?.[0],acceptedPanel);
 assert.equal(currentHost.split(hook).length,2);
});

test('native multilingual fixture extension retains exact prior Auth and integrity test content',()=>{
 const prior=path=>atRevision('bb11e53da36d6d4179757c4563aa007ca6286c0e',path);
 const patch=JSON.parse(read('docs/ai-r05-d-auth-extension.json'));
 assert.equal(patch.extensions.length,2);
 for(const [path,blocks] of [['tests/ai-local-auth-acceptance.mjs',patch.extensions],['tests/ai-r03-final-acceptance.test.mjs',[patch.historicalTest]],['tests/ai-r04-final-acceptance.test.mjs',[patch.employerIntegrityTest]]]){
  let current=read(path);
  for(const {anchor,addition} of blocks){assert.equal(current.split(anchor+addition).length,2);current=current.replace(anchor+addition,anchor);}
  assert.equal(current,prior(path));
 }
 for(const path of ['index.html','client/proposals/ai-multilingual-foundation.mjs','client/proposals/ai-multilingual-workspace.mjs','tests/ai-multilingual-browser-acceptance.mjs','docs/ai-r03-final-acceptance.json','docs/ai-r04-final-acceptance.json','.github/workflows/ai-r01-core-regression.yml','.github/workflows/ai-r04-employer-regression.yml','.github/workflows/ai-r05-multilingual-regression.yml']){
  const before=prior(path);
  if(path==='.github/workflows/ai-r05-multilingual-regression.yml'){
   const anchor='node --test tests/ai-multilingual-foundation.test.mjs tests/ai-multilingual-workspace.test.mjs';
   assert.equal(before.split(anchor).length,2);
   assert.equal(read(path),before.replace(anchor,anchor+' tests/ai-r05-final-acceptance.test.mjs'));
  }else assert.equal(path==='index.html'?acceptedPhraseHost():read(path),before);
 }
});
