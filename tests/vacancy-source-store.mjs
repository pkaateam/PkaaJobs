import assert from 'node:assert/strict';
import {createVacancySourceStore} from '../server/proposals/vacancy-source-store.mjs';
const a='94000000-0000-4000-8000-000000000001',s='94000000-0000-4000-8000-000000000002',e='94000000-0000-4000-8000-000000000003';
const now=()=>Date.parse('2026-12-03T00:00:00Z');
let existing=null,verified=false,calls=[],releases=[];
const client={release:async v=>releases.push(v),query:async(q,p)=>{
 calls.push(q);
 if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};
 if(q.includes('from auth.users'))return {rows:[{id:a}]};
 if(q.includes('from auth.sessions'))return {rows:[{id:s}]};
 if(q.includes('private.is_admin()'))return {rows:[{actor:a,active:true,administrator:true}]};
 if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.startsWith('select source_id'))return {rows:existing?[existing]:[]};
 if(q.startsWith('insert into private.vacancy_import_sources')){existing={source_id:p[0],origin:p[1],permission_reference:p[2],permission_through:p[3],import_allowed:false};return {rows:[existing]};}
 if(q.startsWith('update private.vacancy_import_sources')){existing={...existing,import_allowed:p[1]};return {rows:[existing]};}
 if(q.startsWith('insert into private.vacancy_import_source_events'))return {rows:[{event_id:p[0]}]};
 throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:a,session_id:s,role:'authenticated',is_anonymous:false,exp:now()/1000+3600}),verifyPermission:async()=>verified};
const input={action:'register',sourceId:'example',eventId:e,origin:'https://jobs.example',permissionReference:'permission-001',permissionThrough:'2026-12-31',confirmation:true};
await assert.rejects(createVacancySourceStore(deps)('token',a,input));
const run=createVacancySourceStore({...deps,enabled:true});
for(const origin of ['http://jobs.example','https://127.0.0.1','https://jobs.example/path','https://jobs.example:444','https://user@jobs.example'])await assert.rejects(run('token',a,{...input,origin}));
assert.equal(calls.length,0);
assert.equal((await run('token',a,input)).importAllowed,false);
const change={action:'enable',sourceId:'example',eventId:e,confirmation:true};
await assert.rejects(run('token',a,change));assert.equal(calls.at(-1),'rollback');
verified=true;const enabled=await run('token',a,change);assert.equal(enabled.importAllowed,true);assert.equal(enabled.retrievalEnabled,false);
assert.equal((await run('token',a,{...change,action:'disable'})).importAllowed,false);
assert.ok(calls.every(q=>!q.includes('public.jobs')));
console.log('PASS source registration disabled by default, independently verified permission enablement and revocation fixtures');
