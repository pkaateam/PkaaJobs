import assert from 'node:assert/strict';
import {startVacancyImportAdmin} from '../client/proposals/vacancy-import-admin-view.mjs';
const id=n=>'94000000-0000-4000-8000-'+String(n).padStart(12,'0'),owner=id(1),batchId=id(2),eventId=id(3),origin='https://fixture.invalid';
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'},locale='en',calls=[],hold=false,release;
const row={batchId,rowIndex:0,outcome:'pending-review',reason:'new',title:'<img onerror=bad>',company:'Example',location:'Phnom Penh',closingDate:'2026-12-31',reviewDate:'2026-12-03',decision:null,availableDecisions:['publish'],secret:'PRIVATE'};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const page=()=>json({status:'ok',page:{records:[row],totals:{'pending-review':1,duplicate:0,'conflict-review':0,'possible-duplicate-review':0,rejected:0},awaitingReview:1,nextCursor:null,publicationEnabled:false,statisticsScope:'private-import-rows-date-range'}});
const options={origin,root,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,makeId:()=>eventId,fetchImpl:async(url,opts)=>{calls.push(JSON.parse(opts.body));if(hold)return new Promise(r=>release=r);if(url.endsWith('/history'))return page();assert.deepEqual(calls.at(-1),{batchId,rowIndex:0,eventId,expectedOutcome:'pending-review',decision:'retain-for-draft',confirmation:true});return json({status:'recorded',batchId,rowIndex:0,eventId,decision:'retain-for-draft',publicationEnabled:false},201);}};
assert.equal(startVacancyImportAdmin(options).sync(),false);
const view=startVacancyImportAdmin({...options,enabled:true});find('button','Search').click();await tick();await tick();
assert.ok(find('h4','<img onerror=bad>'));assert.ok(!find('button','publish'));assert.ok(!nodes().some(n=>n.textContent.includes('PRIVATE')));
find('button','Retain for draft').click();const submit=find('button','Record decision');assert.equal(submit.disabled,true);submit.click();assert.equal(calls.length,1);
const checkbox=nodes().filter(n=>n.type==='checkbox').at(-1);checkbox.checked=true;checkbox.events.change();submit.click();await tick();await tick();assert.equal(calls.length,2);assert.ok(find('p','Review recorded. Refresh to see current records.'));
locale='km';view.sync();assert.ok(find('h3','មជ្ឈមណ្ឌលគ្រប់គ្រងការប្រមូលការងារ'));locale='zh';view.sync();assert.ok(find('h3','职位聚合管理中心'));
locale='en';view.sync();hold=true;find('button','Search').click();await tick();session={...session,generation:2,verifiedAdmin:false};view.sync();release(page());await tick();await tick();assert.equal(root.children.length,0);view.destroy();
console.log('PASS import dashboard fixture: text-only rendering, confirmed decisions, three locales and session clearing');
