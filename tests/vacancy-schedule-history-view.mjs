import assert from 'node:assert/strict';
import {startRecruitmentAdmin} from '../client/proposals/recruitment-admin-bootstrap.mjs';
const owner='94000000-0000-4000-8000-000000000001',eventId='94000000-0000-4000-8000-000000000002',origin='https://fixture.invalid';
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(n=root)=>[n,...n.children.flatMap(nodes)],find=(tag,t)=>nodes().find(n=>n.tag===tag&&n.textContent===t),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'a.b.c'},calls=0,hold=false,release,locale='en';
const ref={sourceId:'fixture',eventId,expectedRevision:null,enabled:false,utcMinute:600},journal=new Map([['pkaajobs:schedule-pending:v1:'+owner,JSON.stringify(ref)]]),storage={getItem:k=>journal.get(k)??null,setItem:(k,v)=>journal.set(k,v),removeItem:k=>journal.delete(k)};
const opts={enabled:true,features:{schedules:true},scheduleRoot:root,origin,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,getStorage:()=>storage,persistentScheduleRecovery:true,allowScheduleReceipt:true,fetchImpl:async(url,o)=>{
 assert.equal(url,origin+'/vacancy-import/schedule-history');const v=JSON.parse(o.body);assert.deepEqual(v,{sourceId:'fixture',cursor:null,limit:25});calls++;
 const response=new Response(JSON.stringify({status:'ok',page:{scope:'own-schedule-configuration-history',historicalOnly:true,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false,sourceId:'fixture',records:[{...ref,priorEnabled:null,priorUtcMinute:null,createdAt:'2026-12-04T00:00:00.123456Z',private:'SECRET'}],nextCursor:null}}),{headers:{'content-type':'application/json'}});
 if(hold)return new Promise(r=>release=()=>r(response));return response;
}};
let view=startRecruitmentAdmin(opts);assert.equal(find('button','Load schedule history'),undefined);view.destroy();
view=startRecruitmentAdmin({...opts,allowScheduleHistory:true});
const input=nodes().find(n=>n.tag==='input');input.value='fixture';input.events.input();find('button','Load schedule history').click();await tick();await tick();assert.equal(calls,1);assert.ok(find('p','Recorded configuration: Disabled / 10:00 UTC'));assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')));assert.equal(journal.size,1);assert.ok(find('button','Check schedule receipt'));
const detached=find('button','Load schedule history');locale='zh';view.sync();detached.click();assert.equal(calls,1);
locale='en';view.sync();hold=true;find('button','Load schedule history').click();await tick();session={...session,generation:2,verifiedAdmin:false};view.sync();release();await tick();await tick();assert.equal(root.children.length,0);assert.equal(journal.size,1);view.destroy();
console.log('PASS schedule history workspace: independent gate, minimized historical records, unchanged recovery lock and late response denial');
