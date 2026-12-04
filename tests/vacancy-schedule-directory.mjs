import assert from 'node:assert/strict';
import {createVacancyScheduleDirectory,projectSchedulePage,validateScheduleFilter} from '../server/proposals/vacancy-schedule-directory.mjs';
import {createVacancyScheduleDirectoryHandler} from '../server/proposals/vacancy-schedule-directory-http.mjs';
import {createRecruitmentAdminRouter} from '../server/proposals/recruitment-admin-router.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',revision='94000000-0000-4000-8000-000000000003',asOf='2026-12-04',now=()=>Date.parse(asOf+'T00:00:00Z');
const r={source_id:'fixture',permission_through:asOf,import_allowed:true,retrieval_allowed:true,reservation_held:false,revision,enabled:true,utc_minute:600,permission_reference:'SECRET'};
const f={limit:1},rows=[r,{...r,source_id:'other',revision:null,enabled:null,utc_minute:null}];
const p=projectSchedulePage(rows,f,asOf);assert.equal(p.nextCursor,'fixture');assert.equal(p.records[0].status,'verification-required');assert.equal(p.executionAuthorized,false);assert.ok(!JSON.stringify(p).includes('SECRET'));
for(const [change,status] of [[{reservation_held:true},'unresolved-attempt'],[{permission_through:'2026-12-03'},'permission-expired'],[{retrieval_allowed:false},'source-disabled'],[{enabled:false},'schedule-disabled'],[{revision:null,enabled:null,utc_minute:null},'not-configured']])assert.equal(projectSchedulePage([{...r,...change}],f,asOf).records[0].status,status);
assert.throws(()=>projectSchedulePage([{...r,utc_minute:1440}],f,asOf));assert.throws(()=>projectSchedulePage(rows.slice().reverse(),f,asOf));assert.throws(()=>validateScheduleFilter({actorId:actor}));
const calls=[],client={release:async()=>{},query:async(q,args)=>{calls.push(q);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config'))return {rows:[]};if(q.includes('left join private.vacancy_sync_schedules')){assert.deepEqual(args,[null,2]);assert.ok(q.includes("a.state in ('reserved','uncertain')"));assert.ok(!q.includes('a.actor_id'));return {rows};}throw Error('Unexpected SQL');}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})};
await assert.rejects(createVacancyScheduleDirectory(deps)('token',actor,f));assert.deepEqual(await createVacancyScheduleDirectory({...deps,enabled:true})('token',actor,f),p);
assert.ok(calls.every(q=>!/^(insert|update|delete)/i.test(q)));
const origin='https://fixture.invalid',req=v=>new Request(origin+'/vacancy-import/schedules',{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(v)});
const handler=createVacancyScheduleDirectoryHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),directory:async()=>({...p,private:'SECRET'})});
assert.deepEqual(await (await handler(req(f))).json(),{status:'ok',page:p});assert.equal((await handler(req({actorId:actor}))).status,400);
assert.equal((await createRecruitmentAdminRouter({origin,features:{scheduleDirectory:true}})(req(f))).status,503);
console.log('PASS schedule directory: disabled gate, configured/unconfigured feeds, cross-actor reservation indicator, bounded cursor, no execution or evidence exposure');

import {startVacancyScheduleDirectory} from '../client/proposals/vacancy-schedule-directory-view.mjs';
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(n=root)=>[n,...n.children.flatMap(nodes)],find=(tag,t)=>nodes().find(n=>n.tag===tag&&n.textContent===t),tick=()=>new Promise(resolve=>setImmediate(resolve));
let user={owner:actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'},locale='en',requests=0,hold=false,release;
const fixture=projectSchedulePage(rows,{limit:25},asOf);
const config={root,document,origin,getLocale:()=>locale,getSession:()=>user,ensureSession:async()=>{},fetchImpl:async(url,o)=>{
 assert.equal(url,origin+'/vacancy-import/schedules');assert.deepEqual(JSON.parse(o.body),{cursor:null,limit:25});requests++;
 const response=new Response(JSON.stringify({status:'ok',page:{...fixture,records:fixture.records.map(v=>({...v,permissionReference:'SECRET'}))}}),{headers:{'content-type':'application/json'}});
 if(hold)return new Promise(resolve=>release=()=>resolve(response));return response;
}};
assert.equal(startVacancyScheduleDirectory(config).sync(),false);assert.equal(requests,0);
const view=startVacancyScheduleDirectory({...config,enabled:true});
find('button','Load schedules').click();await tick();await tick();assert.equal(requests,1);assert.ok(find('p','Scheduled UTC time: 10:00'));assert.ok(find('p','Verification required'));assert.ok(find('p','Not configured'));assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')));
const detached=find('button','Load schedules');locale='zh';view.sync();detached.click();await tick();assert.equal(requests,1);assert.ok(find('h3','每日同步计划'));
locale='en';view.sync();hold=true;find('button','Load schedules').click();await tick();user={...user,generation:2,verifiedAdmin:false};view.sync();release();await tick();await tick();assert.equal(root.children.length,0);view.destroy();
console.log('PASS schedule dashboard read-only display, localization, minimized data and stale session denial');

user={owner:actor,generation:3,verifiedAdmin:true,accessToken:'a.b.c'};hold=false;
const eventId='94000000-0000-4000-8000-000000000004';let changes=0,fail=false;
const editView=startVacancyScheduleDirectory({...config,enabled:true,allowChange:true,makeId:()=>eventId,fetchImpl:async(url,o)=>{
 if(url.endsWith('/schedules'))return config.fetchImpl(url,o);
 assert.equal(url,origin+'/vacancy-import/schedule-change');const v=JSON.parse(o.body);changes++;
 assert.deepEqual(v,{sourceId:'other',eventId,expectedRevision:null,enabled:false,utcMinute:615,confirmation:true});
 if(fail)throw Error('Unconfirmed');return new Response(JSON.stringify({sourceId:v.sourceId,revision:v.eventId,enabled:false,utcMinute:v.utcMinute,status:'recorded',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false}),{headers:{'content-type':'application/json'}});
}});
const settle=async()=>{await tick();await tick();};
find('button','Load schedules').click();await settle();
function edit(){
 find('button','Register disabled schedule').click();
 const time=nodes().find(n=>n.type==='time'),checks=nodes().filter(n=>n.type==='checkbox'),save=find('button','Record schedule');
 assert.equal(checks[0].disabled,true);assert.equal(save.disabled,true);
 checks[1].checked=true;checks[1].events.change();time.value='10:15';time.events.input();assert.equal(save.disabled,true);
 checks[1].checked=true;checks[1].events.change();save.click();
}
edit();await settle();assert.equal(changes,1);assert.ok(find('p','Configuration recorded. Reload before further changes. No execution authorized.'));
find('button','Load schedules').click();await settle();fail=true;edit();await settle();assert.equal(changes,2);
find('button','Load schedules').click();await settle();assert.equal(find('button','Register disabled schedule').disabled,true);assert.equal(find('button','Edit schedule').disabled,true);
editView.destroy();
console.log('PASS schedule configuration controls: explicit confirmation, disabled initial registration, uncertain write lock');

user={owner:actor,generation:4,verifiedAdmin:true,accessToken:'a.b.c'};
const journal=new Map(),storage={getItem:k=>journal.get(k)??null,setItem:(k,v)=>journal.set(k,v),removeItem:k=>journal.delete(k)},journalKey='pkaajobs:schedule-pending:v1:'+actor;
const savedRef={sourceId:'other',eventId,expectedRevision:null,enabled:false,utcMinute:615};
let writes=0,receipts=0,observed=false;
const recoveryOpts={...config,enabled:true,allowChange:true,allowReceipt:true,persistentRecovery:true,getStorage:()=>storage,makeId:()=>eventId,fetchImpl:async(url,o)=>{
 if(url.endsWith('/schedules'))return config.fetchImpl(url,o);
 const v=JSON.parse(o.body);
 if(url.endsWith('/schedule-change')){writes++;assert.deepEqual(JSON.parse(storage.getItem(journalKey)),savedRef);assert.deepEqual(v,{...savedRef,confirmation:true});throw Error('Unconfirmed');}
 assert.equal(url,origin+'/vacancy-import/schedule-receipt');receipts++;assert.deepEqual(v,savedRef);
 return new Response(JSON.stringify({...savedRef,scope:'own-schedule-change-receipt',historicalOnly:true,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false,status:observed?'recorded':'not-observed',...(observed?{createdAt:'2026-12-04T00:00:00.123456Z'}:{})}),{headers:{'content-type':'application/json'}});
}};
let recoveryView=startVacancyScheduleDirectory(recoveryOpts);
find('button','Load schedules').click();await settle();edit();await settle();assert.equal(writes,1);assert.equal(journal.size,1);
recoveryView.destroy();user={...user,generation:5};recoveryView=startVacancyScheduleDirectory(recoveryOpts);
find('button','Check schedule receipt').click();await settle();assert.equal(receipts,1);assert.equal(journal.size,1);
find('button','Load schedules').click();await settle();assert.equal(find('button','Edit schedule').disabled,true);
observed=true;find('button','Check schedule receipt').click();await settle();assert.equal(receipts,2);assert.equal(writes,1);assert.equal(journal.size,0);
assert.ok(find('p','Historical change confirmed. Reload current configuration. No execution authorized.'));recoveryView.destroy();
storage.setItem(journalKey,'malformed');recoveryView=startVacancyScheduleDirectory(recoveryOpts);
find('button','Load schedules').click();await settle();assert.equal(find('button','Register disabled schedule').disabled,true);assert.equal(writes,1);recoveryView.destroy();
console.log('PASS persistent schedule recovery: pre-write reservation, missing receipt lock, exact reconciliation and malformed storage denial');
