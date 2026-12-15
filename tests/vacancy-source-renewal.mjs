import assert from 'node:assert/strict';
import {createVacancySourceRenewal,validateSourceRenewal} from '../server/proposals/vacancy-source-renewal.mjs';
import {createVacancySourceRenewalHandler} from '../server/proposals/vacancy-source-renewal-http.mjs';
import {createRecruitmentAdminRouter} from '../server/proposals/recruitment-admin-router.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',eventId='94000000-0000-4000-8000-000000000003',now=()=>Date.parse('2026-12-04T00:00:00Z');
const v={sourceId:'fixture',eventId,expectedThrough:'2026-12-31',permissionThrough:'2027-12-31',permissionReference:'new-evidence',confirmation:true};
let verified=false,importAllowed=false,feedAllowed=false,through=v.expectedThrough,reference='old-evidence',writes=0,calls=[];
const client={release:async()=>{},query:async(q,p)=>{
 calls.push(q);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.startsWith('select source_id,origin'))return {rows:[{source_id:'fixture',origin:'https://jobs.example',permission_reference:reference,permission_through:through,import_allowed:importAllowed}]};
 if(q.startsWith('select source_id,retrieval_allowed'))return {rows:[{source_id:'fixture',retrieval_allowed:feedAllowed}]};
 if(q.startsWith('update private.vacancy_import_sources')){writes++;reference=p[1];through=p[2];return {rows:[{source_id:'fixture',permission_through:through,import_allowed:false}]};}
 if(q.startsWith('insert into private.vacancy_source_renewal_events')){assert.deepEqual(p,[eventId,'fixture',actor,'old-evidence','new-evidence','2026-12-31','2027-12-31']);return {rows:[{event_id:eventId}]};}throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600}),verifyPermission:async p=>{assert.equal(p.permissionReference,v.permissionReference);return verified;}};
await assert.rejects(createVacancySourceRenewal(deps)('token',actor,v));
assert.throws(()=>validateSourceRenewal({...v,permissionThrough:v.expectedThrough}));
const run=createVacancySourceRenewal({...deps,enabled:true});
await assert.rejects(run('token',actor,v));verified=true;importAllowed=true;await assert.rejects(run('token',actor,v));importAllowed=false;feedAllowed=true;await assert.rejects(run('token',actor,v));feedAllowed=false;assert.equal(writes,0);
const receipt=await run('token',actor,v);assert.equal(receipt.permissionThrough,v.permissionThrough);assert.equal(receipt.importAllowed,false);assert.equal(receipt.retrievalConfigured,false);assert.equal(writes,1);await assert.rejects(run('token',actor,v));assert.equal(writes,1);
const origin='https://fixture.invalid',req=x=>new Request(origin+'/vacancy-import/source-renewal',{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(x)});
const handler=createVacancySourceRenewalHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),renew:async()=>({...receipt,permissionReference:'SECRET'})});
assert.deepEqual(await (await handler(req(v))).json(),receipt);assert.equal((await handler(req({...v,confirmation:false}))).status,400);
assert.equal((await createRecruitmentAdminRouter({origin,features:{sourceRenewal:true}})(req(v))).status,503);
console.log('PASS permission renewal: independent verification, disabled source/feed, stale revision rejection, private audit and safe receipt');
