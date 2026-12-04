import assert from 'node:assert/strict';
import {createVacancyScheduleStore,validateScheduleChange} from '../server/proposals/vacancy-schedule-store.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',eventId='94000000-0000-4000-8000-000000000003',nextId='94000000-0000-4000-8000-000000000004',disableId='94000000-0000-4000-8000-000000000005',now=()=>Date.parse('2026-12-04T00:00:00Z');
const v={sourceId:'fixture',eventId,expectedRevision:null,enabled:false,utcMinute:600,confirmation:true};
let old=null,verified=false,allowed=true,expires='2026-12-04',writes=0,audits=0;
const client={release:async()=>{},query:async(q,p)=>{
 if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.startsWith('select s.source_id'))return {rows:[{source_id:'fixture',origin:'https://jobs.example',permission_reference:'fixture',permission_through:expires,import_allowed:allowed,feed_url:'https://jobs.example/feed.json',retrieval_allowed:allowed}]};
 if(q.startsWith('select revision'))return {rows:old?[old]:[]};
 if(q.startsWith('insert into private.vacancy_sync_schedules')||q.startsWith('update private.vacancy_sync_schedules')){writes++;old={source_id:p[0],revision:p[1],enabled:p[2],utc_minute:p[3]};return {rows:[old]};}
 if(q.startsWith('insert into private.vacancy_sync_schedule_events')){audits++;assert.equal(p[2],actor);return {rows:[{event_id:p[0]}]};}throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600}),verifyPermission:async p=>{assert.equal(p.feedUrl,'https://jobs.example/feed.json');return verified;}};
assert.throws(()=>validateScheduleChange({...v,enabled:true}));assert.throws(()=>validateScheduleChange({...v,utcMinute:1440}));
await assert.rejects(createVacancyScheduleStore(deps)('token',actor,v));
const run=createVacancyScheduleStore({...deps,enabled:true});
const first=await run('token',actor,v);assert.equal(first.executionAuthorized,false);assert.equal(first.enabled,false);
const enable={...v,eventId:nextId,expectedRevision:eventId,enabled:true};
await assert.rejects(run('token',actor,enable));verified=true;allowed=false;await assert.rejects(run('token',actor,enable));allowed=true;expires='2026-12-03';await assert.rejects(run('token',actor,enable));expires='2026-12-04';
assert.equal((await run('token',actor,enable)).enabled,true);await assert.rejects(run('token',actor,enable));
allowed=false;verified=false;assert.equal((await run('token',actor,{...enable,eventId:disableId,expectedRevision:nextId,enabled:false})).enabled,false);
assert.equal(writes,3);assert.equal(audits,3);console.log('PASS daily schedule configuration: disabled initial state, exact revision, verified enable, disable despite expiry and transactional audit');

import {createVacancyScheduleChangeHandler} from '../server/proposals/vacancy-schedule-http.mjs';
import {createRecruitmentAdminRouter} from '../server/proposals/recruitment-admin-router.mjs';
const origin='https://fixture.invalid',headers={origin,authorization:'Bearer a.b.c','content-type':'application/json'};
const request=(body=v,overrides={})=>new Request(origin+'/vacancy-import/schedule-change',{method:'POST',headers,body:JSON.stringify(body),...overrides});
const recorded={sourceId:v.sourceId,revision:v.eventId,enabled:v.enabled,utcMinute:v.utcMinute,status:'recorded',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
let changes=0;
const handler=createVacancyScheduleChangeHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),change:async(token,a,input)=>{changes++;assert.equal(a,actor);assert.deepEqual(input,v);return {...recorded,private:'SECRET'};}});
assert.equal((await createRecruitmentAdminRouter({origin,features:{scheduleChange:true}})(request())).status,503);
assert.equal((await handler(request({...v,enabled:true}))).status,400);
assert.equal((await handler(request(v,{headers:{...headers,origin:'https://other.invalid'}}))).status,403);
assert.equal((await handler(request(v,{headers:{...headers,authorization:'Bearer invalid'}}))).status,401);
assert.equal(changes,0);
const result=await handler(request());assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'no-store, private');assert.deepEqual(await result.json(),recorded);
for(const bad of [{...recorded,executionAuthorized:true},{...recorded,revision:nextId},{...recorded,retryAuthorized:true},{...recorded,publicationEnabled:true}]){
 const guarded=createVacancyScheduleChangeHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),change:async()=>bad});
 assert.equal((await guarded(request())).status,503);
}
console.log('PASS protected schedule HTTP contract and closed route');
