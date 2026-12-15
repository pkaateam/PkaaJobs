import assert from 'node:assert/strict';
import {startVacancySyncAttempts,validateAttemptPage} from '../client/proposals/vacancy-sync-attempt-view.mjs';
const origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001',batchId='94000000-0000-4000-8000-000000000002',sourceId='fixture';
const f={sourceId:null,state:'unresolved',cursor:null,limit:25},r={batchId,sourceId,state:'uncertain',startedAt:'2026-12-04T00:00:00.123456Z',finishedAt:null,reservationHeld:true,retryAuthorized:false,private:'SECRET'};
const page={sourceId:null,state:'unresolved',records:[r],pageCounts:{reserved:0,uncertain:1,recorded:0,empty:0},nextCursor:null,scope:'own-durable-sync-attempts',publicationEnabled:false,retryAuthorized:false};
assert.throws(()=>validateAttemptPage({...page,records:[{...r,reservationHeld:false}]},f));assert.throws(()=>validateAttemptPage({...page,pageCounts:{...page.pageCounts,uncertain:0}},f));
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'},calls=[],resolved=false,hold=false,release,locale='en';
const json=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
const opts={origin,root,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl:async(url,o)=>{const v=JSON.parse(o.body);calls.push(v);if(url.endsWith('/sync-attempts')){assert.deepEqual(v,f);if(hold)return new Promise(r=>release=r);return json({status:'ok',page});}assert.ok(url.endsWith('/sync-recovery'));assert.deepEqual(v,{batchId,sourceId,confirmation:true});return json({batchId,sourceId,status:resolved?'empty':'unresolved',reservationResolved:resolved,retryAuthorized:false,publicationEnabled:false});}};
assert.equal(startVacancySyncAttempts(opts).sync(),false);
let view=startVacancySyncAttempts({...opts,enabled:true});find('button','Load attempts').click();await tick();await tick();assert.equal(find('button','Reconcile attempt'),undefined);view.destroy();
view=startVacancySyncAttempts({...opts,enabled:true,allowRecovery:true});
find('button','Load attempts').click();await tick();await tick();assert.ok(find('p',batchId));assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')));
function confirm(){find('button','Reconcile attempt').click();const check=nodes().find(n=>n.type==='checkbox'),b=find('button','Confirm reconciliation');assert.equal(b.disabled,true);check.checked=true;check.events.change();b.click();}
confirm();await tick();await tick();assert.ok(find('p','Completion not confirmed. Reservation may remain held; no retry authorized.'));assert.equal(find('button','Reconcile attempt'),undefined);
find('button','Load attempts').click();await tick();await tick();resolved=true;confirm();await tick();await tick();assert.ok(find('p','Completion confirmed. Refresh the attempt directory.'));
locale='km';view.sync();assert.ok(find('h3','ការសាកល្បងសមកាលកម្ម'));locale='en';view.sync();hold=true;find('button','Load attempts').click();await tick();session={...session,generation:2,verifiedAdmin:false};view.sync();release(json({status:'ok',page}));await tick();await tick();assert.equal(root.children.length,0);view.destroy();
// Detached controls must not issue requests as a newly verified account.
hold=false;session={owner,generation:3,verifiedAdmin:true,accessToken:'fixture.test.token'};
view=startVacancySyncAttempts({...opts,enabled:true,allowRecovery:true});
const detachedLoad=find('button','Load attempts');
session={...session,generation:4};view.sync();
const beforeDetached=calls.length;detachedLoad.click();await tick();assert.equal(calls.length,beforeDetached);
find('button','Load attempts').click();await tick();await tick();
find('button','Reconcile attempt').click();
const detachedCancel=find('button','Cancel'),detachedConfirm=find('button','Confirm reconciliation'),detachedCheck=nodes().find(n=>n.type==='checkbox');
detachedCheck.checked=true;detachedCheck.events.change();
locale='zh-Hans';view.sync();assert.ok(find('h3','同步尝试'));
detachedCancel.click();detachedConfirm.click();await tick();
assert.equal(calls.length,beforeDetached+1);
assert.ok(find('button','确认核对'));assert.equal(find('button','确认核对').disabled,true);
view.destroy();
console.log('PASS attempt monitoring dashboard: minimized rows, explicit recovery gate, unresolved lock, terminal confirmation and session isolation');
