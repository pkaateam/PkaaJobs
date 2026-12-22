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
 const ctx={account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,requireUser(){},el:()=>output,canApplyAsCandidate:()=>state.candidate,canPostAsEmployer:()=>state.employer,hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],tr:x=>x,applicationStageLabel:x=>x,document:{createElement:element},api:async path=>{state.calls.push(path);if(state.hold)return new Promise(resolve=>{state.release=()=>resolve(state.rows);});if(state.failure)throw Error('synthetic read failure');return state.rows;},displayApplication:r=>{state.rendered.push(r.id);const e=element('article');e.textContent=r.id;return e;}};
 runInNewContext(actual,ctx);
 const root=()=>output.children[0],nav=()=>root().children.at(-1),button=name=>nav().children.find(x=>x.textContent===name);
 return {ctx,state,output,root,nav,button};
}
test('single-role defaults, no-role denial and received authorization revocation',async()=>{
 const {ctx,state,output,root}=fixture();
 state.candidate=state.employer=false;await ctx.openApplicationHistory();
 assert.equal(state.calls.length,0);
 state.employer=true;state.rows=[row(1,'other','owner')];await ctx.openApplicationHistory();
 assert.match(state.calls.at(-1),/jobs.companies.owner_id=eq.owner/);assert.match(state.calls.at(-1),/status=neq.draft/);
 assert.equal(root().children[0].tag,'article');
 ctx.clearCandidateHistoryIfRevoked(true);assert.equal(output.children.length,1);
 state.employer=false;ctx.clearCandidateHistoryIfRevoked();assert.equal(output.children.length,0);
 state.employer=true;state.hold=true;const pending=ctx.openApplicationHistory('','received');
 state.employer=false;ctx.clearCandidateHistoryIfRevoked();state.release();await pending;
 assert.equal(output.children.length,0);state.hold=false;
 state.candidate=true;state.rows=[row(2)];await ctx.openApplicationHistory();assert.match(state.calls.at(-1),/applicant_id=eq.owner/);
});
test('combined participant history fails closed for foreign and received draft responses',async()=>{
 const {ctx,state,output,root}=fixture();
 state.rows=[row(2),row(1,'other','owner')];await ctx.openApplicationHistory();assert.equal(state.rendered.length,2);
 for(const bad of [row(3,'other','other'),row(3,'other','owner','draft')]){
  state.rendered=[];state.rows=[row(2),bad];await ctx.openApplicationHistory();
  assert.equal(state.rendered.length,0);assert.match(root().children[0].textContent,/unavailable/);
 }
 state.rows=[row(2),row(1,'other','owner')];await ctx.openApplicationHistory();
 state.employer=false;ctx.clearCandidateHistoryIfRevoked();assert.equal(output.children.length,0);
});
test('failed filter invalidates prior paging and refresh resumes attempted page',async()=>{
 const {ctx,state,root,nav,button}=fixture();
 state.rows=Array.from({length:101},(_,i)=>row(201-i));await ctx.openApplicationHistory('','mine');
 state.rows=[row(100)];await button('Next page').onclick();assert.match(state.calls.at(-1),/&or=/);
 nav().children.find(x=>x.tag==='select').value='reviewing';
 state.failure=true;await button('Apply filter').onclick();assert.match(root().children[0].textContent,/unavailable/);
 assert.equal(button('Previous page').disabled,true);const calls=state.calls.length;
 await button('Previous page').onclick();assert.equal(state.calls.length,calls);
 assert.match(state.calls.at(-1),/status=eq.reviewing/);assert.doesNotMatch(state.calls.at(-1),/&or=/);
 state.failure=false;state.rows=[row(5,'owner','other','reviewing')];await button('Refresh applications').onclick();
 assert.match(state.calls.at(-1),/status=eq.reviewing/);assert.doesNotMatch(state.calls.at(-1),/&or=/);
 assert.match(nav().children[0].textContent,/Page 1/);assert.equal(root().children[0].tag,'article');
});
