import assert from 'node:assert/strict';
import {startVacancyFeedAdmin} from '../client/proposals/vacancy-feed-admin-view.mjs';
const origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001',batchId='94000000-0000-4000-8000-000000000002',sourceId='fixture';
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
const page={asOf:'2026-12-04',expiryWarningDays:30,records:[{sourceId,origin:'https://jobs.example',permissionThrough:'2026-12-31',importAllowed:true,permissionStatus:'expiring-soon',feedConfigured:true,retrievalConfigured:true,permissionIndependentlyVerified:false}],nextCursor:null,scope:'private-source-configuration',publicationEnabled:false};
const journal=new Map(),storage={getItem:k=>journal.get(k)??null,setItem:(k,v)=>journal.set(k,v),removeItem:k=>journal.delete(k)};
let session={owner,generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'},calls=[],fail=true,missing=true;
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const counts={'pending-review':1,duplicate:0,'conflict-review':0,'possible-duplicate-review':0,rejected:0};
const opts={origin,root,document,getSession:()=>session,ensureSession:async()=>{},getStorage:()=>storage,makeId:()=>batchId,fetchImpl:async(url,o)=>{const v=JSON.parse(o.body);calls.push([url,v]);if(url.endsWith('/sources'))return json({status:'ok',page});if(url.endsWith('/synchronize')){assert.deepEqual(v,{sourceId,batchId,confirmation:true});if(fail)throw Error('Network');return json({sourceId,batchId,status:'empty',persisted:false,counts:{},publicationEnabled:false,retryAuthorized:false});}assert.ok(url.endsWith('/sync-receipt'));assert.deepEqual(v,{sourceId,batchId});return json({sourceId,batchId,status:missing?'not-observed':'recorded',persisted:!missing,counts,publicationEnabled:false,retryAuthorized:false});}};
assert.equal(startVacancyFeedAdmin(opts).sync(),false);
let view=startVacancyFeedAdmin({...opts,enabled:true,allowSync:true,allowReceipt:true});
find('button','Load sources').click();await tick();await tick();assert.equal(find('button','Disable feed retrieval'),undefined);
function submit(){find('button','Synchronize once').click();const check=nodes().find(n=>n.type==='checkbox'),b=find('button','Execute confirmed operation');assert.equal(b.disabled,true);check.checked=true;check.events.change();b.click();}
submit();await tick();await tick();assert.equal(journal.size,1);assert.equal(calls.length,2);view.destroy();
view=startVacancyFeedAdmin({...opts,enabled:true,allowSync:true,allowReceipt:true});
find('button','Check synchronization receipt').click();await tick();await tick();assert.equal(journal.size,1);assert.ok(find('p','No matching batch observed. Further reconciliation required.'));
missing=false;find('button','Check synchronization receipt').click();await tick();await tick();assert.equal(journal.size,0);assert.ok(find('p','Operation confirmed. Reload sources.'));
find('button','Load sources').click();await tick();await tick();fail=false;submit();await tick();await tick();assert.equal(journal.size,0);assert.ok(find('p','Feed returned no vacancies. No batch recorded.'));
session={...session,generation:2,verifiedAdmin:false};view.sync();assert.equal(root.children.length,0);view.destroy();
// Durable recovery can clear an exact terminal empty reference, but not absence.
session={owner,generation:3,verifiedAdmin:true,accessToken:'fixture.test.token'};
const journalKey='pkaajobs:feed-sync-pending:v1:'+owner;
storage.setItem(journalKey,JSON.stringify({sourceId,batchId}));
let durableStatus='unresolved',durableCalls=0;
const durableOpts={...opts,enabled:true,allowSync:true,allowReceipt:true,fetchImpl:async(url,o)=>{
 assert.ok(url.endsWith('/sync-recovery'));assert.deepEqual(JSON.parse(o.body),{sourceId,batchId,confirmation:true});durableCalls++;
 return json({sourceId,batchId,status:durableStatus,reservationResolved:['empty','recorded'].includes(durableStatus),publicationEnabled:false,retryAuthorized:false,...(durableStatus==='recorded'?{counts}:{})});
}};
view=startVacancyFeedAdmin(durableOpts);assert.equal(find('button','Reconcile saved reference'),undefined);view.destroy();
view=startVacancyFeedAdmin({...durableOpts,allowRecovery:true});
function recoverSaved(){find('button','Reconcile saved reference').click();const checkbox=nodes().find(n=>n.type==='checkbox'),submit=find('button','Execute confirmed operation');assert.equal(submit.disabled,true);submit.click();checkbox.checked=true;checkbox.events.change();submit.click();}
recoverSaved();await tick();await tick();assert.equal(durableCalls,1);assert.equal(journal.size,1);
durableStatus='not-observed';recoverSaved();await tick();await tick();assert.equal(journal.size,1);
durableStatus='empty';recoverSaved();await tick();await tick();assert.equal(durableCalls,3);assert.equal(journal.size,0);assert.ok(find('p','Feed returned no vacancies. No batch recorded.'));
view.destroy();
storage.setItem(journalKey,JSON.stringify({sourceId,batchId}));durableStatus='recorded';
view=startVacancyFeedAdmin({...durableOpts,allowRecovery:true});
find('button','Reconcile saved reference').click();
const staleCheck=nodes().find(n=>n.type==='checkbox'),staleSubmit=find('button','Execute confirmed operation');staleCheck.checked=true;staleCheck.events.change();
session={...session,generation:4};view.sync();staleSubmit.click();await tick();assert.equal(durableCalls,3);assert.equal(journal.size,1);
recoverSaved();await tick();await tick();assert.equal(durableCalls,4);assert.equal(journal.size,0);view.destroy();
console.log('PASS feed workspace: explicit confirmation, persistent recovery, missing receipt lock, confirmed empty feed, session cleanup');
