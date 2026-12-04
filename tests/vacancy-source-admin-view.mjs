import assert from 'node:assert/strict';
import {startVacancySourceAdmin,validateSourcePage} from '../client/proposals/vacancy-source-admin-view.mjs';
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
console.log('PASS source workspace: minimized records, independent action gates, explicit confirmation, uncertain change lock, localization and session cleanup');
