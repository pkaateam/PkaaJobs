import assert from 'node:assert/strict';
import {startRecruitmentAdmin} from '../client/proposals/recruitment-admin-bootstrap.mjs';
const origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001',eventId='94000000-0000-4000-8000-000000000002',sourceId='fixture';
const row={sourceId,revision:null,enabled:null,utcMinute:null,permissionThrough:'2026-12-31',importAllowed:true,retrievalConfigured:true,reservationHeld:false,status:'not-configured',executionAuthorized:false,permissionIndependentlyVerified:false,private:'SECRET'};
const page={asOf:'2026-12-04',scope:'private-schedule-configuration',records:[row],nextCursor:null,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'},writes=0,reads=0;
const json=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
const opts={origin,document,scheduleRoot:root,enabled:true,features:{schedules:true},getSession:()=>session,ensureSession:async()=>{},makeId:()=>eventId,fetchImpl:async(url,o)=>{const v=JSON.parse(o.body);if(url.endsWith('/schedules')){reads++;assert.deepEqual(v,{cursor:null,limit:25});return json({status:'ok',page});}assert.ok(url.endsWith('/schedule-change'));writes++;assert.deepEqual(v,{sourceId,eventId,expectedRevision:null,enabled:false,utcMinute:600,confirmation:true});return json({sourceId,revision:eventId,enabled:false,utcMinute:600,status:'recorded',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false});}};
assert.equal(startRecruitmentAdmin({...opts,enabled:false}).sync(),false);
assert.throws(()=>startRecruitmentAdmin({...opts,features:{schedules:true,sourceHealth:true},healthRoot:root}));
let view=startRecruitmentAdmin(opts);find('button','Load schedules').click();await tick();await tick();assert.equal(find('button','Register disabled schedule'),undefined);view.destroy();
view=startRecruitmentAdmin({...opts,allowScheduleChange:true});find('button','Load schedules').click();await tick();await tick();assert.equal(reads,2);assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')));
find('button','Register disabled schedule').click();const time=nodes().find(n=>n.type==='time'),[enabled,check]=nodes().filter(n=>n.type==='checkbox'),submit=find('button','Record schedule');
assert.equal(enabled.disabled,true);time.value='10:00';time.events.input();assert.equal(submit.disabled,true);check.checked=true;check.events.change();submit.click();await tick();await tick();assert.equal(writes,1);assert.ok(find('p','Configuration recorded. Reload before further changes. No execution authorized.'));
session={...session,generation:2,verifiedAdmin:false};view.sync();assert.equal(root.children.length,0);view.destroy();
console.log('PASS schedule host composition: distinct roots, independent change gate, disabled initial registration and session cleanup');
