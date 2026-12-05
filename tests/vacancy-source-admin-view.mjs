import assert from 'node:assert/strict';
import {startVacancySourceAdmin,validateSourcePage,buildRenewalHistoryCsv} from '../client/proposals/vacancy-source-admin-view.mjs';
const origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001',eventId='94000000-0000-4000-8000-000000000002';
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
const row={sourceId:'fixture',origin:'https://jobs.example',permissionThrough:'2026-12-31',importAllowed:false,permissionStatus:'disabled',feedConfigured:false,retrievalConfigured:false,permissionIndependentlyVerified:false,private:'SECRET'};
const page={asOf:'2026-12-04',expiryWarningDays:30,records:[row],nextCursor:null,scope:'private-source-configuration',publicationEnabled:false};
assert.throws(()=>validateSourcePage({...page,records:[{...row,permissionStatus:'configured-enabled'}]}));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'},calls=[],fail=false,hold=false,release,locale='en';
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const opts={origin,root,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,makeId:()=>eventId,fetchImpl:async(url,o)=>{const v=JSON.parse(o.body);calls.push(v);if(hold)return new Promise(r=>release=r);if(url.endsWith('/sources'))return json({status:'ok',page});if(fail)throw Error('PRIVATE');assert.deepEqual(v,{action:'enable',sourceId:'fixture',eventId,confirmation:true});return json({status:'recorded',sourceId:v.sourceId,eventId,action:v.action,importAllowed:true,retryAuthorized:false,publicationEnabled:false,retrievalEnabled:false});}};
assert.equal(startVacancySourceAdmin(opts).sync(),false);
const view=startVacancySourceAdmin({...opts,enabled:true,allowEnable:true});
find('button','Load sources').click();await tick();await tick();assert.ok(find('h4','fixture'));assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')));assert.equal(find('button','Register disabled source'),undefined);assert.equal(find('button','Renew disabled source permission'),undefined);
function confirm(){find('button','Enable imports').click();const check=nodes().find(n=>n.type==='checkbox'),submit=find('button','Record change');assert.equal(submit.disabled,true);submit.click();check.checked=true;check.events.change();submit.click();}
confirm();await tick();await tick();assert.equal(calls.length,2);assert.ok(find('p','Change recorded. Reload source directory.'));
find('button','Load sources').click();await tick();await tick();fail=true;confirm();await tick();await tick();assert.equal(calls.length,4);
find('button','Load sources').click();await tick();await tick();assert.equal(find('button','Enable imports').disabled,true);
locale='km';view.sync();assert.ok(find('h3','ប្រភពការងារ'));locale='zh';view.sync();assert.ok(find('h3','招聘来源'));
locale='en';view.sync();hold=true;find('button','Load sources').click();await tick();session={...session,generation:2,verifiedAdmin:false};view.sync();release(json({status:'ok',page}));await tick();await tick();assert.equal(root.children.length,0);view.destroy();
// Renewal has its own explicit gate and must not activate imports or retrieval.
session={owner,generation:3,verifiedAdmin:true,accessToken:'fixture.test.token'};hold=false;fail=false;
let renewalCalls=0,renewFail=false,feedOn=false;
const renewalView=startVacancySourceAdmin({...opts,enabled:true,allowRenewal:true,fetchImpl:async(url,o)=>{
 const v=JSON.parse(o.body);
 if(url.endsWith('/sources'))return json({status:'ok',page:{...page,records:[{...row,feedConfigured:feedOn,retrievalConfigured:feedOn}]}});
 assert.ok(url.endsWith('/source-renewal'));renewalCalls++;
 assert.deepEqual(v,{sourceId:'fixture',expectedThrough:'2026-12-31',permissionReference:'renewal-001',permissionThrough:'2027-12-31',eventId,confirmation:true});
 if(renewFail)throw Error('PRIVATE');return json({status:'recorded',sourceId:v.sourceId,eventId,permissionThrough:v.permissionThrough,importAllowed:false,retrievalConfigured:false,publicationEnabled:false,retryAuthorized:false,permissionReference:'PRIVATE'});
}});
feedOn=true;find('button','Load sources').click();await tick();await tick();assert.equal(find('button','Renew disabled source permission'),undefined);
feedOn=false;find('button','Load sources').click();await tick();await tick();
function renew(){find('button','Renew disabled source permission').click();const fields=nodes().filter(n=>n.tag==='input'&&n.type!=='checkbox'),check=nodes().find(n=>n.type==='checkbox'),submit=find('button','Record change');
 fields[0].value='renewal-001';fields[0].events.input();fields[1].value='2027-12-31';fields[1].events.input();assert.equal(submit.disabled,true);check.checked=true;check.events.change();submit.click();}
renew();await tick();await tick();assert.equal(renewalCalls,1);assert.ok(find('p','Renewal recorded. Source and retrieval remain disabled at renewal; reload before any other action.'));assert.ok(!nodes().some(n=>n.textContent.includes('PRIVATE')));
find('button','Load sources').click();await tick();await tick();renewFail=true;renew();await tick();await tick();find('button','Load sources').click();await tick();await tick();assert.equal(find('button','Renew disabled source permission').disabled,true);renewalView.destroy();
// Persistent recovery is independently enabled and stores only a minimized reference.
const stored=new Map(),storage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)};
const saved={sourceId:'fixture',eventId,expectedThrough:'2026-12-31',permissionThrough:'2027-12-31'};
const journalKey='pkaajobs:source-renewal-pending:v1:'+owner;
let writes=0,audits=0,auditStatus='not-observed';
session={owner,generation:4,verifiedAdmin:true,accessToken:'fixture.test.token'};
const recoveryOpts={...opts,enabled:true,allowRenewal:true,allowRenewalAudit:true,persistentRenewalRecovery:true,getStorage:()=>storage,fetchImpl:async(url,o)=>{
 const v=JSON.parse(o.body);
 if(url.endsWith('/sources'))return json({status:'ok',page});
 if(url.endsWith('/source-renewal')){writes++;assert.deepEqual(JSON.parse(storage.getItem(journalKey)),saved);throw Error('Unconfirmed');}
 assert.ok(url.endsWith('/renewal-audit'));audits++;assert.deepEqual(v,{mode:'receipt',...saved});
 return json({status:'ok',audit:{...saved,mode:'receipt',scope:'own-source-renewal-audit',historicalOnly:true,publicationEnabled:false,retryAuthorized:false,activationAuthorized:false,status:auditStatus,...(auditStatus==='recorded'?{createdAt:'2026-12-04T00:00:00.123456Z'}:{})}});
}};
let recoveryView=startVacancySourceAdmin(recoveryOpts);
find('button','Load sources').click();await tick();await tick();renew();await tick();await tick();
assert.equal(writes,1);assert.equal(stored.size,1);assert.ok(!storage.getItem(journalKey).includes('renewal-001'));
recoveryView.destroy();session={...session,generation:5};recoveryView=startVacancySourceAdmin(recoveryOpts);
find('button','Check renewal receipt').click();await tick();await tick();assert.equal(audits,1);assert.equal(stored.size,1);
find('button','Load sources').click();await tick();await tick();assert.equal(find('button','Renew disabled source permission').disabled,true);
auditStatus='recorded';find('button','Check renewal receipt').click();await tick();await tick();assert.equal(audits,2);assert.equal(stored.size,0);assert.equal(writes,1);
assert.ok(find('p','Historical renewal confirmed. Reload current source configuration before any change.'));recoveryView.destroy();
storage.setItem(journalKey,'malformed');recoveryView=startVacancySourceAdmin(recoveryOpts);
find('button','Load sources').click();await tick();await tick();assert.equal(find('button','Renew disabled source permission').disabled,true);assert.equal(writes,1);recoveryView.destroy();
// History is owner-scoped, historical only, and never enables renewal or import.
session={owner,generation:6,verifiedAdmin:true,accessToken:'fixture.test.token'};
let historyCalls=0,historyHold=false,historyRelease,historyDownloads=[];
const historyEvent={...saved,createdAt:'2026-12-04T00:00:00.123456Z',permissionReference:'PRIVATE_EVIDENCE'};
const historyView=startVacancySourceAdmin({...opts,enabled:true,allowRenewalHistory:true,allowRenewalExport:true,download:file=>historyDownloads.push(file),fetchImpl:async(url,o)=>{
 assert.ok(url.endsWith('/renewal-audit'));historyCalls++;const input=JSON.parse(o.body);
 assert.deepEqual(input,{mode:'history',sourceId:'fixture',cursor:null,limit:25});
 const response=json({status:'ok',audit:{mode:'history',sourceId:'fixture',scope:'own-source-renewal-audit',historicalOnly:true,publicationEnabled:false,retryAuthorized:false,activationAuthorized:false,records:[historyEvent],nextCursor:null}});
 if(historyHold)return new Promise(resolve=>historyRelease=()=>resolve(response));return response;
}});
const historyInput=nodes().find(n=>n.tag==='input');historyInput.value='fixture';historyInput.events.input();
find('button','Load renewal history').click();await tick();await tick();assert.equal(historyCalls,1);
assert.ok(find('p',eventId));assert.ok(!nodes().some(n=>n.textContent.includes('PRIVATE_EVIDENCE')));
assert.equal(find('button','Renew disabled source permission'),undefined);
const exported=buildRenewalHistoryCsv({sourceId:'fixture',records:[historyEvent]});
assert.ok(exported.csv.includes('historical-page-only'));assert.ok(!exported.csv.includes('PRIVATE_EVIDENCE'));
assert.throws(()=>buildRenewalHistoryCsv({sourceId:null,records:[{...historyEvent,sourceId:'=unsafe'}]}));
find('button','Export fresh audit page CSV').click();await tick();await tick();assert.equal(historyCalls,2);assert.deepEqual(historyDownloads,[exported]);
const oldHistory=find('button','Load renewal history');locale='zh';historyView.sync();oldHistory.click();await tick();assert.equal(historyCalls,2);
locale='en';historyView.sync();historyHold=true;find('button','Export fresh audit page CSV').click();await tick();
session={...session,generation:7,verifiedAdmin:false};historyView.sync();historyRelease();await tick();await tick();assert.equal(root.children.length,0);assert.equal(historyDownloads.length,1);historyView.destroy();
console.log('PASS source workspace: minimized records, independent action gates, explicit confirmation, uncertain change lock, localization and session cleanup');
