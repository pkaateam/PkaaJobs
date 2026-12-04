import assert from 'node:assert/strict';
import {startVacancySourceHealth,validateSourceHealthReport,buildSourceHealthCsv} from '../client/proposals/vacancy-source-health-view.mjs';
import {startRecruitmentAdmin} from '../client/proposals/recruitment-admin-bootstrap.mjs';
const origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001',f={sourceId:'fixture',from:'2026-12-01',through:'2026-12-04'};
const r={...f,asOf:'2026-12-04',scope:'own-sync-attempts-and-committed-feed-rows',permissionThrough:'2026-12-31',permissionStatus:'expiring-soon',importAllowed:true,feedConfigured:true,retrievalConfigured:true,permissionIndependentlyVerified:false,attempts:{reserved:1,uncertain:0,recorded:1,empty:1},attemptTotal:3,terminalAttempts:2,batchTotal:1,rows:{'pending-review':1,duplicate:1,'conflict-review':0,'possible-duplicate-review':0,rejected:1},rowTotal:3,freshness:{expired:1,'closing-soon':1,'open-date':0},closingSoonDays:7,publicationEnabled:false,retryAuthorized:false,mutated:false,private:'SECRET'};
assert.ok(!JSON.stringify(validateSourceHealthReport(r,f)).includes('SECRET'));
const file=buildSourceHealthCsv({...r,token:'PRIVATE_TOKEN',actorId:owner,feedUrl:'https://private.invalid',permissionReference:'PRIVATE_REFERENCE'},f);
assert.equal(file.filename,'pkaajobs-source-health-fixture-2026-12-01-2026-12-04.csv');
assert.ok(file.csv.startsWith('"section","metric","value"\r\n'));
assert.ok(file.csv.includes('"metadata","independent_permission_verification","false"'));
assert.ok(file.csv.includes('"quality","rejected","1"'));
assert.ok(!/SECRET|PRIVATE_TOKEN|PRIVATE_REFERENCE|private\.invalid|94000000/.test(file.csv));
assert.throws(()=>buildSourceHealthCsv({...r,sourceId:'=cmd'}, {...f,sourceId:'=cmd'}));
for(const bad of [{...r,permissionStatus:'expired'},{...r,rowTotal:4},{...r,attemptTotal:4},{...r,permissionIndependentlyVerified:true},{...r,sourceId:'other'}])assert.throws(()=>validateSourceHealthReport(bad,f));
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'},calls=0,locale='en',hold=false,release,downloads=[];
const json=()=>new Response(JSON.stringify({status:'ok',report:r}),{headers:{'content-type':'application/json'}});
const opts={origin,document,root,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl:async(url,o)=>{calls++;assert.equal(url,origin+'/vacancy-import/source-health');assert.deepEqual(JSON.parse(o.body),f);if(hold)return new Promise(r=>release=r);return json();}};
assert.equal(startVacancySourceHealth(opts).sync(),false);const view=startRecruitmentAdmin({...opts,enabled:true,features:{sourceHealth:true},healthRoot:root,allowHealthExport:true,download:f=>downloads.push(f)});
find('button','Load source health').click();assert.equal(calls,0);
const inputs=nodes().filter(n=>n.tag==='input');for(const [i,k] of ['sourceId','from','through'].entries()){inputs[i].value=f[k];inputs[i].events.input();}
find('button','Load source health').click();await tick();await tick();assert.equal(calls,1);assert.ok(find('p','Permission expires within 30 days'));assert.equal(nodes().filter(n=>n.tag==='meter').length,12);assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')));
assert.equal(downloads.length,0);find('button','Export fresh CSV').click();await tick();await tick();assert.equal(calls,2);assert.deepEqual(downloads,[file]);assert.ok(find('p','CSV download requested. Keep this private report secure.'));
locale='zh';view.sync();assert.ok(find('h3','来源健康与质量'));locale='en';view.sync();
const edit=nodes().find(n=>n.tag==='input');edit.events.input();assert.equal(nodes().filter(n=>n.tag==='meter').length,0);
find('button','Load source health').click();await tick();await tick();
hold=true;find('button','Export fresh CSV').click();await tick();session={...session,generation:2,verifiedAdmin:false};view.sync();release(json());await tick();await tick();assert.equal(root.children.length,0);assert.equal(downloads.length,1);view.destroy();
console.log('PASS source health dashboard: scoped counts, expiry warning, separate cohort meters, safe rendering and auth cleanup');
