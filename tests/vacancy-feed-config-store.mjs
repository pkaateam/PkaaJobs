import assert from 'node:assert/strict';
import {createVacancyFeedConfigStore} from '../server/proposals/vacancy-feed-config-store.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',eventId='94000000-0000-4000-8000-000000000003';
const now=()=>Date.parse('2026-12-04T00:00:00Z'),sourceId='fixture',feedUrl='https://jobs.example/feed.json';
let source={source_id:sourceId,origin:'https://jobs.example',permission_reference:'proof-1',permission_through:'2026-12-31',import_allowed:true},old=null,verified=false,calls=[],auditFail=false;
const client={release:async()=>{},query:async(q,p)=>{
 calls.push(q);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.startsWith('select source_id,origin'))return {rows:[source]};if(q.startsWith('select source_id,feed_url'))return {rows:old?[old]:[]};
 if(q.startsWith('insert into private.vacancy_import_feed_configs')){old={source_id:p[0],feed_url:p[1],retrieval_allowed:false};return {rows:[old]};}
 if(q.startsWith('update private.vacancy_import_feed_configs')){old={...old,retrieval_allowed:p[1]};return {rows:[old]};}
 if(q.startsWith('insert into private.vacancy_import_feed_events'))return {rows:auditFail?[]:[{event_id:p[0]}]};
 throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600}),verifyPermission:async v=>{assert.equal(v.feedUrl,feedUrl);return verified;}};
const base={sourceId,eventId,confirmation:true},register={...base,action:'register',feedUrl},enable={...base,action:'enable'},disable={...base,action:'disable'};
await assert.rejects(createVacancyFeedConfigStore(deps)('token',actor,register));
const run=createVacancyFeedConfigStore({...deps,enabled:true});
for(const url of ['https://foreign.example/feed','http://jobs.example/feed','https://jobs.example/feed?q=1','https://jobs.example/feed#frag','https://user@jobs.example/feed','https://jobs.example:444/feed'])await assert.rejects(run('token',actor,{...register,feedUrl:url}));
assert.equal((await run('token',actor,register)).retrievalConfigured,false);
await assert.rejects(run('token',actor,enable));verified=true;source.import_allowed=false;await assert.rejects(run('token',actor,enable));source.import_allowed=true;
assert.equal((await run('token',actor,enable)).retrievalConfigured,true);
source.permission_through='2026-11-30';assert.equal((await run('token',actor,disable)).retrievalConfigured,false);
source.permission_through='2026-12-31';auditFail=true;await assert.rejects(run('token',actor,enable));assert.equal(calls.at(-1),'rollback');
assert.ok(calls.every(q=>!q.includes('public.jobs')));
console.log('PASS feed config registration, exact authorized URL, independent enablement, expiry revocation and audit failure fixtures');
