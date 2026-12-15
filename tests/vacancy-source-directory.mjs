import assert from 'node:assert/strict';
import {projectSourcePage,createVacancySourceDirectory} from '../server/proposals/vacancy-source-directory.mjs';
import {createVacancySourceDirectoryHandler} from '../server/proposals/vacancy-source-directory-http.mjs';
const asOf='2026-12-04',now=()=>Date.parse(asOf+'T00:00:00Z'),actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002';
const row=(source_id,permission_through,import_allowed)=>({source_id,origin:'https://jobs.example',permission_through,import_allowed,feed_configured:true,retrieval_allowed:false,permission_reference:'PRIVATE'});
const rows=[row('a','2026-12-03',true),row('b','2026-12-31',true),row('c','2027-02-01',false),row('d','2027-02-01',true)];
const p=projectSourcePage(rows,{limit:4},asOf);
assert.deepEqual(p.records.map(r=>r.permissionStatus),['expired','expiring-soon','disabled','configured-enabled']);assert.ok(p.records.every(r=>r.permissionIndependentlyVerified===false));assert.ok(!JSON.stringify(p).includes('PRIVATE'));assert.equal(projectSourcePage(rows.slice(0,3),{limit:2},asOf).nextCursor,'b');assert.throws(()=>projectSourcePage([rows[1],rows[0]],{},asOf));
let calls=[];const client={release:async()=>{},query:async(q,args)=>{
 calls.push(q);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config'))return {rows:[]};if(q.startsWith('select s.source_id')){assert.deepEqual(args,[null,5]);return {rows};}throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})};
await assert.rejects(createVacancySourceDirectory(deps)('token',actor,{}));
assert.deepEqual(await createVacancySourceDirectory({...deps,enabled:true})('token',actor,{limit:4}),p);
assert.ok(calls.every(q=>!/^(insert|update|delete)/i.test(q)));
const origin='https://fixture.invalid',request=(v={limit:4})=>new Request(origin+'/vacancy-import/sources',{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(v)});
const run=createVacancySourceDirectoryHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),directory:async()=>({...p,private:'PRIVATE'})});
const response=await run(request());assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:'ok',page:p});assert.equal((await run(request({limit:51}))).status,400);
console.log('PASS authorized source directory: expiry, independent verification disclaimer, pagination, private fields and protected read-only API');
