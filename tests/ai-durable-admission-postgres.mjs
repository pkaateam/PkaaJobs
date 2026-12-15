// Disposable CI only. No hosted access, no real identities.
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {createDurableLocalAdmission,createGovernedLocalAdministratorAdvisory} from '../server/proposals/ai-durable-admission.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_DB_OPT_IN,'disposable-ai-admission-only');
const args=['-X','-qAt','-h','127.0.0.1','-p','55433','-U','postgres','-d','pkaa_ai_fixture','-v','ON_ERROR_STOP=1'];
const env={PATH:process.env.PATH,PGPASSWORD:'ai-fixture-only',PGCONNECT_TIMEOUT:'3',PGOPTIONS:'-c statement_timeout=3000 -c lock_timeout=2000'};
const sql=q=>execFileSync('psql',[...args,'-c',q],{env,encoding:'utf8',timeout:6000,stdio:['ignore','pipe','pipe']}).trim();
const asyncSql=promisify(execFile);
assert.equal(sql('select current_database()'),'pkaa_ai_fixture');
assert.equal(sql("select to_regnamespace('pkaa_ai_review') is null"),'t');
assert.equal(sql('show server_version_num'),'160016');
sql('create role pkaa_ai_admission nologin; create role pkaa_ai_untrusted nologin;');
try{
 sql(readFileSync(new URL('../database/review/ai-local-admission.sql',import.meta.url),'utf8'));
 assert.throws(()=>sql('set role pkaa_ai_untrusted; select pkaa_ai_review.reserve_local_guidance();'));
 assert.throws(()=>sql('set role pkaa_ai_admission; select * from pkaa_ai_review.daily_budget;'));
 assert.throws(()=>sql('set role pkaa_ai_admission; update pkaa_ai_review.daily_budget set used=0;'));
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='pkaa_ai_review.daily_budget'::regclass"),'t');
 assert.equal(sql("select count(*) from information_schema.columns where table_schema='pkaa_ai_review' and table_name='daily_budget'"),'3');
 console.log('PASS restricted role, no direct counter access, RLS and minimal schema');
 const reserve='select pkaa_ai_review.reserve_local_guidance() as admitted';
 async function executeCommitted(q,params,{signal}){
  assert.equal(q,reserve);assert.deepEqual(params,[]);
  const {stdout}=await asyncSql('psql',[...args,'-c','set role pkaa_ai_admission; '+q],{env,encoding:'utf8',timeout:6000,signal});
  const value=stdout.trim();assert.match(value,/^[tf]$/);
  return {rowCount:1,rows:[{admitted:value==='t'}]};
 }
 const request={task:'public-review-guidance',units:1};
 const admission=()=>createDurableLocalAdmission({enabled:true,executeCommitted});
 // Eight independent server compositions, actual concurrent connections.
 const workers=Array.from({length:8},admission);
 const results=(await Promise.all(workers.map(async a=>{
  const values=[];for(let i=0;i<5;i++)values.push(await a(request,{signal:new AbortController().signal}));return values;
 }))).flat();
 assert.equal(results.filter(Boolean).length,30);assert.equal(results.filter(x=>!x).length,10);
 assert.equal(sql('select used from pkaa_ai_review.daily_budget'),'30');
 assert.equal(await admission()(request,{signal:new AbortController().signal}),false);
 console.log('PASS 40 concurrent physical requests: 30 admitted, 10 denied; fresh composition remains exhausted');
 // Deliberate fixture-only clock states, no production clock manipulation.
 sql("update pkaa_ai_review.daily_budget set utc_day=(clock_timestamp() at time zone 'UTC')::date+1");
 assert.equal(await admission()(request,{signal:new AbortController().signal}),false);
 assert.equal(sql('select used from pkaa_ai_review.daily_budget'),'30');
 sql("update pkaa_ai_review.daily_budget set utc_day=(clock_timestamp() at time zone 'UTC')::date-1");
 const fixture={identity:{rolesVerified:true,roles:['admin']},overview:{pending_verifications:2,vacancy_health:{pending:3}},incidents:{open:4,active_critical:1}};
 const advise=createGovernedLocalAdministratorAdvisory({enabled:true,executeCommitted,timeoutMs:5000});
 const result=await advise(fixture,'km');assert.equal(result.guidance.source,'model-selection');assert.equal(result.guidance.humanReviewRequired,true);
 assert.equal(sql('select used from pkaa_ai_review.daily_budget'),'1');
 assert.equal(sql('select count(*) from pkaa_ai_review.daily_budget'),'1');
 sql('delete from pkaa_ai_review.daily_budget');
 assert.equal(await admission()(request,{signal:new AbortController().signal}),false);
 console.log('PASS backward clock denial, UTC rollover, actual model composition, missing row denial');
}finally{
 sql('drop schema if exists pkaa_ai_review cascade; drop role pkaa_ai_admission; drop role pkaa_ai_untrusted;');
 assert.equal(sql("select to_regnamespace('pkaa_ai_review') is null and not exists(select 1 from pg_roles where rolname in ('pkaa_ai_admission','pkaa_ai_untrusted'))"),'t');
 console.log('PASS exact synthetic schema and role cleanup');
}
