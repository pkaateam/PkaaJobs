import test from 'node:test';
import assert from 'node:assert/strict';
import {mountCandidatePreparation} from '../client/proposals/ai-candidate-workspace.mjs';
import {mountEmployerWorkspace} from '../client/proposals/ai-employer-workspace.mjs';

class Node extends EventTarget {
 constructor(){super();this.children=[];this.style={};this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.open=true;this.textContent='';}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(){}
 fire(type){this.dispatchEvent(new Event(type));}
}
function setup(kind){
 let locale='en',active=true;
 let goal,consent,run,out,reset;
 if(kind==='candidate'){
  const nodes=Object.fromEntries(['Goal','Consent','Run','Clear','Result'].map(k=>[k,new Node()]));
  const root=new Node();root.querySelector=id=>nodes[id.replace('#smartLocalPreparation','')];
  const view=mountCandidatePreparation({root,getLocale:()=>locale,isActive:()=>active});
  ({Goal:goal,Consent:consent,Run:run,Result:out}=nodes);reset=view.reset;
 }else{
  const panel=new Node();
  const find=(node,id)=>node.id===id?node:node.children.map(n=>find(n,id)).find(Boolean);
  const document={createElement:()=>new Node(),getElementById:id=>find(panel,id)};
  const view=mountEmployerWorkspace({document,panel,getLocale:()=>locale,isAllowed:()=>active});
  [goal,consent,run,out]=['Goal','Consent','Run','Result'].map(k=>document.getElementById('localEmployerPreparation'+k));reset=view.invalidate;
 }
 const goals=kind==='candidate'?['requirements','practice']:['duties','conditions'];
 const select=()=>{goal.value=goals[0];goal.fire('change');};
 const grant=()=>{consent.checked=true;consent.fire('change');};
 const generate=()=>{select();grant();run.fire('click');assert.ok(out.textContent);};
 const denied=()=>{assert.equal(out.textContent,'');assert.equal(consent.checked,false);assert.equal(run.disabled,true);};
 return {goal,consent,run,out,reset,goals,select,grant,generate,denied,locale:v=>locale=v,active:v=>active=v};
}
for(const kind of ['candidate','employer']){
 for(const lang of ['en','km','zh-Hans']){
  test(kind+' '+lang+': silently changed goal cannot reuse consent; fresh consent recovers',()=>{
   const f=setup(kind);f.locale(lang);f.generate();
   f.goal.value=f.goals[1];f.run.fire('click');f.denied();
   f.goal.value=f.goals[1];f.grant();f.run.fire('click');assert.ok(f.out.textContent);
  });
  test(kind+' '+lang+': silent locale change withdraws consent',()=>{
   const f=setup(kind);f.locale(lang);f.generate();
   f.locale(lang==='en'?'km':'en');f.run.fire('click');f.denied();
   f.generate();
  });
  test(kind+' '+lang+': input, lifecycle reset, and silent checkbox cannot authorize',()=>{
   const f=setup(kind);f.locale(lang);f.generate();
   f.goal.value=f.goals[1];f.goal.fire('input');f.denied();
   f.generate();f.reset();f.denied();
   f.goal.value=f.goals[0];f.consent.checked=true;f.run.fire('click');f.denied();
  });
 }
 test(kind+': inactive or unsupported scope cannot grant consent',()=>{
  const f=setup(kind);f.select();f.active(false);f.grant();f.denied();
  f.active(true);f.locale('unsupported');f.grant();f.denied();
  f.locale('en');f.generate();
 });
}
