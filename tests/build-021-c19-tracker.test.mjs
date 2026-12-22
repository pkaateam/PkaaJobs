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

test('received and combined pages reject unordered rows including equal-time UUID reversal',async()=>{
 for(const scope of ['received','all']){
  const {ctx,state,root}=fixture();
  const r=n=>row(n,'applicant','owner');
  state.rows=[r(1),r(2)];await ctx.openApplicationHistory('',scope);
  assert.equal(state.rendered.length,0);assert.match(root().children[0].textContent,/unavailable/);
  state.rows=[r(2),r(1)];await ctx.openApplicationHistory('',scope);
  assert.equal(state.rendered.length,2);assert.equal(root().children[0].tag,'article');
 }
});
test('received continuation rejects records at or beyond exact cursor, including sub-millisecond ordering',async()=>{
 const {ctx,state,root,button}=fixture();
 const r=(n,time='2026-12-01T00:00:00.123456Z')=>({...row(n,'applicant','owner'),applied_at:time});
 state.rows=Array.from({length:101},(_,i)=>r(201-i));await ctx.openApplicationHistory('','received');
 assert.equal(state.rendered.length,100);state.rendered=[];
 // cursor row is 102; same millisecond but one microsecond newer must not render.
 state.rows=[r(1,'2026-12-01T00:00:00.123457Z')];await button('Next page').onclick();
 assert.match(root().children[0].textContent,/unavailable/);assert.equal(state.rendered.length,0);
 state.rows=[r(102)];await root().children.find(n=>n.textContent==='Retry').onclick();
 assert.match(root().children[0].textContent,/unavailable/);assert.equal(state.rendered.length,0);
 state.rows=[r(101,'2026-12-01T07:00:00.123456+07:00')];
 await root().children.find(n=>n.textContent==='Retry').onclick();
 assert.equal(state.rendered.length,1);assert.equal(root().children[0].tag,'article');
 assert.match(navText(root),/Page 2/);
});
function navText(root){return root().children.at(-1).children[0].textContent;}
test('combined status-filter feedback is forwarded only to received rows',async()=>{
 const {ctx,state}=fixture();
 state.rows=[row(2),row(1,'applicant','owner')];
 await ctx.openApplicationHistory('submitted','all');
 assert.deepEqual(state.rendered.map(r=>r.filter),['','submitted']);
 state.rendered=[];await ctx.openApplicationHistory('','all');
 assert.deepEqual(state.rendered.map(r=>r.filter),['','']);
});
