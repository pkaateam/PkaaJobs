import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
function block(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b);}
const actual=block(' function vacancyPublicationKey(',' function currentVacancyExpiry(')+block(' function candidateApplicationPageOrdered(',' function candidateApplicationHistorySnapshot(')+block(' async function openApplicationHistory('," handle('cloudHistory',()=>openApplicationHistory());");
function element(tag){return {tag,children:[],value:'',textContent:'',disabled:false,append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},contains(node){return this===node||this.children.some(x=>x.contains?.(node));},setAttribute(){}};}
function row(n,applicant='owner',company='other',status='submitted'){return {id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),applicant_id:applicant,status,applied_at:'2026-12-01T00:00:00Z',jobs:{title:'Fixture',companies:{name:'Company',owner_id:company}}};}
function fixture(){
 const output=element('main'),state={candidate:true,employer:true,rows:[],calls:[],rendered:[],failure:false,hold:false};
 const ctx={account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,requireUser(){},el:()=>output,canApplyAsCandidate:()=>state.candidate,canPostAsEmployer:()=>state.employer,hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],tr:x=>x,applicationStageLabel:x=>x,document:{createElement:element},api:async path=>{state.calls.push(path);if(state.hold)return new Promise(resolve=>{state.release=()=>resolve(state.rows);});if(state.failure)throw Error('synthetic read failure');return state.rows;},displayApplication:(r,_owner,_generation,_refresh,filter)=>{state.rendered.push({id:r.id,filter});const e=element('article');e.textContent=r.id;return e;}};
 runInNewContext(actual,ctx);
 const root=()=>output.children[0],nav=()=>root().children.at(-1),button=name=>nav().children.find(x=>x.textContent===name);
 return {ctx,state,output,root,nav,button};
}


test('single-row history rejects impossible calendar dates and midnight overflow for every participant scope',async()=>{
 for(const scope of ['mine','received','all']){
  const {ctx,state,root}=fixture();
  const base=scope==='mine'?row(1):row(1,'applicant','owner');
  for(const time of ['2026-02-30T00:00:00Z','2026-12-01T24:00:00Z','2026-04-31T12:00:00+07:00']){
   state.rows=[{...base,applied_at:time}];await ctx.openApplicationHistory('',scope);
   assert.equal(state.rendered.length,0,scope+' '+time);
   assert.match(root().children[0].textContent,/unavailable/);
  }
  state.rows=[{...base,applied_at:'2024-02-29T23:59:59.123456+07:00'}];
  await root().children.find(n=>n.textContent==='Retry').onclick();
  assert.equal(state.rendered.length,1);
  assert.equal(root().children[0].tag,'article');
 }
});

test('history rejects mismatching title or company and retries with the selected filters intact',async()=>{
 for(const scope of ['mine','received','all']){
  const {ctx,state,root,nav,button}=fixture();
  const base=scope==='mine'?row(1):row(1,'applicant','owner');
  state.rows=[base];await ctx.openApplicationHistory('',scope);
  const search=()=>nav().children.filter(n=>n.tag==='label').map(n=>n.children[0]).filter(n=>n.type==='search');
  state.rendered=[];search()[0].value='Engineer';search()[1].value='Acme';
  state.rows=[{...base,jobs:{...base.jobs,title:'Accountant',companies:{...base.jobs.companies,name:'ACME Ltd'}}}];
  await button('Apply filter').onclick();
  assert.equal(state.rendered.length,0,scope+' title mismatch');assert.match(root().children[0].textContent,/unavailable/);
  assert.deepEqual(search().map(x=>x.value),['Engineer','Acme']);
  state.rows=[{...base,jobs:{...base.jobs,title:'ENGINEER',companies:{...base.jobs.companies,name:'Other Ltd'}}}];
  await root().children.find(n=>n.textContent==='Retry').onclick();
  assert.equal(state.rendered.length,0,scope+' company mismatch');
  state.rows=[{...base,jobs:{...base.jobs,title:'Civil ENGINEER',companies:{...base.jobs.companies,name:'ACME Ltd'}}}];
  await root().children.find(n=>n.textContent==='Retry').onclick();
  assert.equal(state.rendered.length,1);assert.deepEqual(search().map(x=>x.value),['Engineer','Acme']);
  assert.match(state.calls.at(-1),/jobs.title=ilike\.\*Engineer\*/);
 }
});

test('literal Khmer and Chinese searches verify both visible fields',async()=>{
 const {ctx,state,nav,button}=fixture();
 const base=row(1,'applicant','owner');
 state.rows=[base];await ctx.openApplicationHistory('','received');
 const fields=nav().children.filter(n=>n.tag==='label').map(n=>n.children[0]).filter(n=>n.type==='search');
 fields[0].value='វិស្វករ';fields[1].value='建筑';
 state.rendered=[];
 state.rows=[{...base,jobs:{...base.jobs,title:'វិស្វករសំណង់',companies:{...base.jobs.companies,name:'建筑公司'}}}];
 await button('Apply filter').onclick();
 assert.equal(state.rendered.length,1);
});
