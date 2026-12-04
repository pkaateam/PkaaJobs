import assert from 'node:assert/strict';
import {startVacancyCsvWorkspace} from '../client/proposals/vacancy-csv-workspace.mjs';
import {vacancyCsvHeader} from '../client/proposals/vacancy-csv-intake.mjs';
const origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001',batchId='94000000-0000-4000-8000-000000000002';
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
const file=new Blob([vacancyCsvHeader.join(',')+'\nfixture,one,https://jobs.example/1,<img onerror=bad>,Example,Phnom Penh,2026-12-31']);
let session={owner,generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'},calls=0,fail=false,hold=false,release,locale='en';
const response=()=>new Response(JSON.stringify({status:'recorded',batchId,persisted:true,publicationEnabled:false,results:[{index:0,status:'pending-review',reason:'new'}]}),{status:201,headers:{'content-type':'application/json'}});
const opts={origin,document,root,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,makeId:()=>batchId,fetchImpl:async(url,o)=>{calls++;assert.equal(url,origin+'/vacancy-import/batches');assert.equal(JSON.parse(o.body).batchId,batchId);if(hold)return new Promise(r=>release=r);if(fail)throw Error('Network failure');return response();}};
assert.equal(startVacancyCsvWorkspace(opts).sync(),false);
const view=startVacancyCsvWorkspace({...opts,enabled:true});
async function preview(){const input=nodes().find(n=>n.type==='file');input.files=[file];input.events.change();await tick();await tick();}
await preview();assert.equal(calls,0);assert.ok(find('p','<img onerror=bad> · Example · Phnom Penh'));
function submit(){const check=nodes().find(n=>n.type==='checkbox'),button=find('button','Submit private review batch');assert.equal(button.disabled,true);button.click();check.checked=true;check.events.change();button.click();}
submit();await tick();await tick();assert.equal(calls,1);assert.ok(find('p','Private batch recorded. Review the import history.'));
await preview();fail=true;submit();await tick();await tick();assert.equal(calls,2);assert.ok(nodes().find(n=>n.type==='file').disabled);assert.ok(find('p','Batch reference: '+batchId));assert.equal(find('button','Submit private review batch'),undefined);
session={...session,generation:2};view.sync();fail=false;hold=true;await preview();submit();await tick();session={...session,generation:3,verifiedAdmin:false};view.sync();release(response());await tick();await tick();assert.equal(root.children.length,0);view.destroy();
console.log('PASS CSV local preview, explicit confirmation, private receipt, uncertain-write lock and logout clearing');
