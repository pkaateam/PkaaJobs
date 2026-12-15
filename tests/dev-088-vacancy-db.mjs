// DEV-088 disposable PostgreSQL acceptance for the captured vacancy moderation contract.
// This is a reference-snapshot fixture, not a live Foundation connection or migration.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable CI fixture only');
const container=process.env.DEV088_FIXTURE_CONTAINER||'';
assert.match(container,/^[a-f0-9]{64}$/,'Disposable PostgreSQL container required');
const root=new URL('../database/reference/',import.meta.url);
const privateCatalog=JSON.parse(readFileSync(new URL('foundation-current-functions-private.json',root),'utf8'));
const publicCatalog=JSON.parse(readFileSync(new URL('foundation-current-functions-public.json',root),'utf8'));
const policyCatalog=JSON.parse(readFileSync(new URL('foundation-current-policies.json',root),'utf8'));
assert.match(policyCatalog.status,/not executable DDL/);
assert.equal(privateCatalog.status,'reference-only; fingerprint-matched definitions; not approved executable restoration');
assert.equal(publicCatalog.status,'reference-only; fingerprint-matched definitions; not approved executable restoration');

// Keep the reference fixture provenance coherent and detect silent edits to
// captured function definitions before any SQL is installed into the fixture.
const referenceCaptureDate='2026-12-03';
for(const catalog of [privateCatalog,publicCatalog,policyCatalog]){
 assert.equal(catalog.capturedOn,referenceCaptureDate,'Reference catalog capture dates must match the reviewed baseline');
}
for(const [catalog,schema] of [[privateCatalog,'private'],[publicCatalog,'public']]){
 assert.equal(catalog.schema,schema,'Captured function catalog schema mismatch');
 assert.ok(Array.isArray(catalog.functions)&&catalog.functions.length>0,'Captured function catalog must not be empty');
 const signatures=new Set();
 for(const item of catalog.functions){
  assert.equal(item.schema_name,schema,'Captured function schema entry mismatch');
  assert.equal(typeof item.function_name,'string');
  assert.equal(typeof item.arguments,'string');
  assert.equal(typeof item.definition,'string');
  assert.match(item.fingerprint,/^[a-f0-9]{32}$/,'Captured function fingerprint must be a lowercase MD5 hex digest');
  const signature=[item.schema_name,item.function_name,item.arguments].join('.');
  assert.ok(!signatures.has(signature),'Duplicate captured function signature: '+signature);
  signatures.add(signature);
  assert.equal(createHash('md5').update(item.definition,'utf8').digest('hex'),item.fingerprint,
   'Captured function definition fingerprint mismatch: '+signature);
 }
}
assert.ok(Array.isArray(policyCatalog.policies)&&policyCatalog.policies.length>0,'Captured policy catalog must not be empty');
{
 const names=new Set();
 for(const policy of policyCatalog.policies){
  const key=[policy.schemaname,policy.tablename,policy.policyname].join('.');
  assert.ok(!names.has(key),'Duplicate captured policy: '+key);
  names.add(key);
  assert.ok(['SELECT','INSERT','UPDATE','DELETE','ALL'].includes(policy.cmd),'Unknown captured policy command: '+key);
  assert.ok(['PERMISSIVE','RESTRICTIVE'].includes(policy.permissive),'Unknown policy mode: '+key);
  assert.ok(typeof policy.roles==='string'&&policy.roles.startsWith('{')&&policy.roles.endsWith('}'),'Malformed policy role list: '+key);
 }
}
console.log('PASS DEV-088 reference snapshot provenance, uniqueness and function fingerprint integrity');
const fn=(catalog,name)=>{const item=catalog.functions.find(x=>x.function_name===name);assert.ok(item,'Missing captured function '+name);return item.definition;};
const db='dev088_fixture';
const psql=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'];
const sql=input=>execFileSync('docker',psql,{input,encoding:'utf8',timeout:20000}).trim().split('\n').at(-1)||'';
const actorAdmin='10000000-0000-4000-8000-000000000001';
const actorCandidate='10000000-0000-4000-8000-000000000002';
const actorUnrelatedEmployer='10000000-0000-4000-8000-000000000003';
const actorUnrelatedCandidate='10000000-0000-4000-8000-000000000004';
const owner='20000000-0000-4000-8000-000000000001';
const adminCompany='30000000-0000-4000-8000-000000000001';
const unverifiedCompany='30000000-0000-4000-8000-000000000002';
const approvalJob='40000000-0000-4000-8000-000000000001';
const rejectionJob='40000000-0000-4000-8000-000000000002';
const unverifiedJob='40000000-0000-4000-8000-000000000003';
const expiredJob='40000000-0000-4000-8000-000000000004';
const selfJob='40000000-0000-4000-8000-000000000005';
const mismatchJob='40000000-0000-4000-8000-000000000006';
const directJob='40000000-0000-4000-8000-000000000007';
const insertedJob='40000000-0000-4000-8000-000000000008';
const setup='create role anon nologin;\ncreate role authenticated nologin;\ncreate role service_role nologin;\ncreate schema auth;\ncreate schema private;\ncreate function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting(\'request.jwt.claim.sub\',true),\'\')::uuid $$;\ncreate table public.user_roles(user_id uuid not null,role text not null,primary key(user_id,role));\ncreate table public.companies(id uuid primary key,owner_id uuid not null,verification_status text not null);\ncreate table public.jobs(id uuid primary key,company_id uuid not null,created_by uuid not null,status text not null,updated_at timestamptz not null default now(),expires_at timestamptz,title text not null,description text not null,is_sponsored boolean not null default false);\ncreate table public.job_review_events(id uuid primary key default gen_random_uuid(),job_id uuid not null references public.jobs(id),reviewer_id uuid not null,action text not null,notes text,created_at timestamptz not null default now());\ncreate table public.audit_evidence_register(source text not null,event_id uuid not null,action text not null,event_at timestamptz not null,captured_at timestamptz not null default now(),primary key(source,event_id));\n';
const selectedPolicies=new Set(['companies_admin_all','companies_read_owner','companies_read_verified','jobs_admin_all','jobs_read_current_public','jobs_read_owner','jobs_insert_owner']);
const rlsPolicies=policyCatalog.policies.filter(p=>['jobs','companies'].includes(p.tablename)&&selectedPolicies.has(p.policyname)).map(p=>{
 const roles=p.roles.replace(/[{}]/g,'').split(',').join(', ');
 if(p.cmd==='SELECT')return 'create policy '+p.policyname+' on public.'+p.tablename+' as permissive for select to '+roles+' using ('+p.qual+');';
 if(p.cmd==='INSERT')return 'create policy '+p.policyname+' on public.'+p.tablename+' as permissive for insert to '+roles+' with check ('+p.with_check+');';
 if(p.cmd==='ALL')return 'create policy '+p.policyname+' on public.'+p.tablename+' as permissive for all to '+roles+' using ('+p.qual+') with check ('+p.with_check+');';
 throw Error('Unexpected policy command '+p.cmd);
}).join('\n');
assert.equal(rlsPolicies.split('create policy').length-1,7,'All seven selected reference policies must be present');
const triggers='create trigger jobs_guard_vacancy_review_revision before insert or update on public.jobs for each row execute function private.guard_vacancy_review_revision();\n'+
'create trigger jobs_require_atomic_vacancy_decision before insert or update on public.jobs for each row execute function private.require_atomic_vacancy_decision();\n'+
'create trigger capture_vacancy_audit_evidence after insert on public.job_review_events for each row execute function private.capture_audit_evidence();\n'+
'alter table public.jobs enable row level security;\n'+
'alter table public.companies enable row level security;\n'+
rlsPolicies+'\n'+
'grant usage on schema public,auth,private to authenticated,service_role;\n'+
'grant usage on schema public,auth to anon;\n'+
'grant execute on function auth.uid() to anon,authenticated;\n'+
'revoke all on function private.is_admin() from public;\n'+
'grant execute on function private.is_admin() to authenticated;\n'+
'revoke all on function private.guard_vacancy_review_revision() from public;\n'+
'revoke all on function private.require_atomic_vacancy_decision() from public;\n'+
'revoke all on function private.capture_audit_evidence() from public;\n'+
'revoke all on function private.review_pending_vacancy_atomic(uuid,timestamptz,text,text) from public;\n'+
'grant execute on function private.review_pending_vacancy_atomic(uuid,timestamptz,text,text) to authenticated,service_role;\n'+
'revoke all on function public.review_pending_vacancy(uuid,timestamptz,text,text) from public;\n'+
'grant execute on function public.review_pending_vacancy(uuid,timestamptz,text,text) to authenticated,service_role;\n'+
'grant select,insert,update on public.jobs to authenticated;\n'+
'grant select on public.jobs to anon;\n'+
'grant select on public.companies to anon,authenticated;\n'+
'grant select on public.user_roles,public.job_review_events,public.audit_evidence_register to authenticated;';
const seed='insert into public.user_roles values (\''+actorAdmin+'\',\'admin\'),(\''+actorCandidate+'\',\'candidate\');\n'+
'insert into public.companies values (\''+adminCompany+'\',\''+owner+'\',\'verified\'),(\''+unverifiedCompany+'\',\''+owner+'\',\'unverified\'),(\'30000000-0000-4000-8000-000000000003\',\''+actorAdmin+'\',\'verified\');\n'+
'insert into public.jobs(id,company_id,created_by,status,updated_at,expires_at,title,description) values\n'+
'(\''+approvalJob+'\',\''+adminCompany+'\',\''+owner+'\',\'pending\',\'2026-12-01T00:00:00Z\',now()+interval \'30 days\',\'Approval fixture\',\'Synthetic vacancy description\'),\n'+
'(\''+rejectionJob+'\',\''+adminCompany+'\',\''+owner+'\',\'pending\',\'2026-12-01T00:00:00Z\',now()+interval \'30 days\',\'Rejection fixture\',\'Synthetic vacancy description\'),\n'+
'(\''+unverifiedJob+'\',\''+unverifiedCompany+'\',\''+owner+'\',\'pending\',\'2026-12-01T00:00:00Z\',now()+interval \'30 days\',\'Unverified fixture\',\'Synthetic vacancy description\'),\n'+
'(\''+expiredJob+'\',\''+adminCompany+'\',\''+owner+'\',\'pending\',\'2026-12-01T00:00:00Z\',now()-interval \'1 day\',\'Expired fixture\',\'Synthetic vacancy description\'),\n'+
'(\''+selfJob+'\',\'30000000-0000-4000-8000-000000000003\',\''+actorAdmin+'\',\'pending\',\'2026-12-01T00:00:00Z\',now()+interval \'30 days\',\'Self review fixture\',\'Synthetic vacancy description\'),\n'+
'(\''+mismatchJob+'\',\''+adminCompany+'\',\''+actorCandidate+'\',\'pending\',\'2026-12-01T00:00:00Z\',now()+interval \'30 days\',\'Mismatch fixture\',\'Synthetic vacancy description\');\n';
sql(setup);
// Install each captured function in its own psql invocation. This keeps the
// dollar-quoted function boundary explicit and makes failures attributable.
for (const definition of [
 fn(privateCatalog,'is_admin'),
 fn(privateCatalog,'guard_vacancy_review_revision'),
 fn(privateCatalog,'require_atomic_vacancy_decision'),
 fn(privateCatalog,'capture_audit_evidence'),
 fn(privateCatalog,'review_pending_vacancy_atomic'),
 fn(publicCatalog,'review_pending_vacancy')
]) {
 const normalized=definition.trimEnd();
 assert.match(normalized,/\$function\$/,'Captured function must end at its dollar-quote delimiter');
 sql(normalized+';');
}
sql(triggers+seed);
sql('insert into public.user_roles values (\''+owner+'\',\'employer\'),(\''+actorUnrelatedEmployer+'\',\'employer\'),(\''+actorUnrelatedCandidate+'\',\'candidate\');');
sql('insert into public.jobs(id,company_id,created_by,status,updated_at,expires_at,title,description) values (\''+directJob+'\',\''+adminCompany+'\',\''+owner+'\',\'pending\',now(),now()+interval \'30 days\',\'Direct update fixture\',\'Synthetic vacancy description\');');
const stamp=id=>sql('select updated_at from public.jobs where id=\''+id+'\';');
const status=id=>sql('select status from public.jobs where id=\''+id+'\';');
const actorCall=(actor,id,expected,decision,notes='null')=>'begin;\nselect set_config(\'request.jwt.claim.sub\',\''+actor+'\',true);\nset role authenticated;\nselect public.review_pending_vacancy(\''+id+'\',\''+expected+'\'::timestamptz,\''+decision+'\','+notes+');\ncommit;\n';
function fails(input,expected,label){
 let message='';
 try{sql(input);}catch(error){message=String(error.stderr||error.message);}
 assert.ok(message.includes(expected),label+'; expected '+expected+'; got '+message);
}
// Trace one stable synthetic vacancy UUID across the pending -> approved boundary.
// Before the founder decision, the employer can see its own pending row, while
// signed-out visitors and unrelated candidates cannot discover it.
const ownerPending=sql("begin;\\nselect set_config('request.jwt.claim.sub','"+owner+"',true);\\nset local role authenticated;\\nselect count(*) from public.jobs where id='"+approvalJob+"' and status='pending';\\ncommit;\\n");
assert.equal(ownerPending,'1','Owning employer must see its pending vacancy');
const anonBeforeApproval=sql("set role anon;\\nselect count(*) from public.jobs where id='"+approvalJob+"';");
assert.equal(anonBeforeApproval,'0','Signed-out visitors must not discover a pending vacancy');
const candidateBeforeApproval=sql("begin;\\nselect set_config('request.jwt.claim.sub','"+actorUnrelatedCandidate+"',true);\\nset local role authenticated;\\nselect count(*) from public.jobs where id='"+approvalJob+"';\\ncommit;\\n");
assert.equal(candidateBeforeApproval,'0','Unrelated candidates must not discover a pending vacancy');
console.log('PASS DEV-088 stable vacancy UUID is private to its employer while pending');

const before=stamp(approvalJob);
const result=sql(actorCall(actorAdmin,approvalJob,before,'approved'));
assert.equal(result,approvalJob);
assert.equal(status(approvalJob),'approved');
assert.ok(Date.parse(stamp(approvalJob))>Date.parse(before),'Review revision timestamp must advance');
assert.equal(sql('select count(*) from public.job_review_events where job_id=\''+approvalJob+'\' and action=\'approved\';'),'1');
assert.equal(sql('select count(*) from public.audit_evidence_register where source=\'vacancy\' and event_id in (select id from public.job_review_events where job_id=\''+approvalJob+'\');'),'1');
console.log('PASS DEV-088 atomic approval changes state and captures exactly one durable audit-evidence row');

fails(actorCall(actorAdmin,approvalJob,before,'approved'),'Pending vacancy changed or unavailable','Repeated approval with stale expected revision must fail');
assert.equal(sql('select count(*) from public.job_review_events where job_id=\''+approvalJob+'\';'),'1');
console.log('PASS DEV-088 repeated decision is rejected by status/revision compare-and-set');

const rejectStamp=stamp(rejectionJob);
fails(actorCall(actorAdmin,rejectionJob,rejectStamp,'rejected'),'Rejection reason required','Rejection without reason must fail');
assert.equal(status(rejectionJob),'pending');
assert.equal(sql('select count(*) from public.job_review_events where job_id=\''+rejectionJob+'\';'),'0');
const rejected=sql(actorCall(actorAdmin,rejectionJob,rejectStamp,'rejected',"'Synthetic policy reason'"));
assert.equal(rejected,rejectionJob);
assert.equal(status(rejectionJob),'rejected');
assert.equal(sql('select notes from public.job_review_events where job_id=\''+rejectionJob+'\';'),'Synthetic policy reason');
assert.equal(sql('select count(*) from public.audit_evidence_register where source=\'vacancy\' and event_id in (select id from public.job_review_events where job_id=\''+rejectionJob+'\');'),'1');
console.log('PASS DEV-088 rejection requires and retains reason with one matching audit-evidence row');

const unverifiedStamp=stamp(unverifiedJob);
fails(actorCall(actorAdmin,unverifiedJob,unverifiedStamp,'approved'),'Verified company required','Unverified company approval must fail');
assert.equal(status(unverifiedJob),'pending');
assert.equal(sql('select count(*) from public.job_review_events where job_id=\''+unverifiedJob+'\';'),'0');
const expiredStamp=stamp(expiredJob);
fails(actorCall(actorAdmin,expiredJob,expiredStamp,'approved'),'Vacancy has expired','Expired vacancy approval must fail');
assert.equal(status(expiredJob),'pending');
const selfStamp=stamp(selfJob);
fails(actorCall(actorAdmin,selfJob,selfStamp,'approved'),'Self-review not allowed','Founder self-review must fail');
assert.equal(status(selfJob),'pending');
const mismatchStamp=stamp(mismatchJob);
fails(actorCall(actorAdmin,mismatchJob,mismatchStamp,'approved'),'Verified company required','Company owner/creator mismatch must fail');
assert.equal(status(mismatchJob),'pending');
console.log('PASS DEV-088 approval rejects unverified, expired, self-owned and company-owner-mismatched vacancies');

const nonAdminStamp=stamp(rejectionJob);
fails(actorCall(actorCandidate,rejectionJob,nonAdminStamp,'rejected',"'Unauthorized reason'"),'Administrator required','Non-admin decision must fail');
assert.equal(status(rejectionJob),'rejected');
fails(actorCall(actorAdmin,rejectionJob,nonAdminStamp,'rejected',"'Second reason'"),'Pending vacancy changed or unavailable','Second decision cannot overwrite terminal state');
assert.equal(sql('select count(*) from public.job_review_events where job_id=\''+rejectionJob+'\';'),'1');
console.log('PASS DEV-088 role gate and terminal-state protection preserve original review evidence');

fails('begin;\nselect set_config(\'request.jwt.claim.sub\',\''+actorAdmin+'\',true);\nset role authenticated;\nupdate public.jobs set status=\'approved\' where id=\''+directJob+'\';\ncommit;\n','Use the audited vacancy review operation','Direct authenticated status update must be blocked');
assert.equal(status(directJob),'pending');
console.log('PASS DEV-088 authenticated direct approval is blocked outside the audited RPC');

assert.equal(sql('select count(*) from public.audit_evidence_register where source=\'vacancy\';'),'2');
assert.equal(sql('select count(*) from public.job_review_events;'),'2');
console.log('PASS DEV-088 audit evidence count reconciles exactly to the two committed decisions');


// Read-only access assertions use the captured 3 Dec 2026 application policy catalog.
const acl=sql("select has_function_privilege('anon','public.review_pending_vacancy(uuid,timestamp with time zone,text,text)','EXECUTE')::text||'|'||has_function_privilege('authenticated','public.review_pending_vacancy(uuid,timestamp with time zone,text,text)','EXECUTE')::text||'|'||has_function_privilege('anon','private.review_pending_vacancy_atomic(uuid,timestamp with time zone,text,text)','EXECUTE')::text||'|'||has_function_privilege('authenticated','private.review_pending_vacancy_atomic(uuid,timestamp with time zone,text,text)','EXECUTE')::text||'|'||has_function_privilege('authenticated','private.guard_vacancy_review_revision()','EXECUTE')::text||'|'||has_function_privilege('authenticated','private.require_atomic_vacancy_decision()','EXECUTE')::text||'|'||has_function_privilege('authenticated','private.capture_audit_evidence()','EXECUTE')::text;");
assert.equal(acl,'false|true|false|true|false|false|false','Moderation wrapper and internal function grants must match the captured ACL boundary');
console.log('PASS DEV-088 RPC execute grants are authenticated-only; trigger and audit internals are not directly executable');

sql("update public.jobs set status='approved' where id in ('"+unverifiedJob+"','"+expiredJob+"','"+mismatchJob+"');");
const insertOwner='begin;\nselect set_config(\'request.jwt.claim.sub\',\''+owner+'\',true);\nset role authenticated;\ninsert into public.jobs(id,company_id,created_by,status,expires_at,title,description) values (\''+insertedJob+'\',\''+adminCompany+'\',\''+owner+'\',\'pending\',now()+interval \'30 days\',\'Employer RLS fixture\',\'Synthetic vacancy description\') returning id;\ncommit;\n';
assert.equal(sql(insertOwner),insertedJob);
assert.equal(status(insertedJob),'pending');
console.log('PASS DEV-088 verified employer can insert an owned pending vacancy through the captured RLS policy');

const insertOther='begin;\nselect set_config(\'request.jwt.claim.sub\',\''+actorUnrelatedEmployer+'\',true);\nset role authenticated;\ninsert into public.jobs(id,company_id,created_by,status,expires_at,title,description) values (\'40000000-0000-4000-8000-000000000009\',\''+adminCompany+'\',\''+actorUnrelatedEmployer+'\',\'pending\',now()+interval \'30 days\',\'Unrelated employer fixture\',\'Synthetic vacancy description\');\ncommit;\n';
fails(insertOther,'row-level security policy','Unrelated employer cannot insert into another employer company');
const insertCandidate='begin;\nselect set_config(\'request.jwt.claim.sub\',\''+actorUnrelatedCandidate+'\',true);\nset role authenticated;\ninsert into public.jobs(id,company_id,created_by,status,expires_at,title,description) values (\'40000000-0000-4000-8000-000000000010\',\''+adminCompany+'\',\''+actorUnrelatedCandidate+'\',\'pending\',now()+interval \'30 days\',\'Candidate insert fixture\',\'Synthetic vacancy description\');\ncommit;\n';
fails(insertCandidate,'row-level security policy','Candidate cannot insert an employer vacancy');
console.log('PASS DEV-088 employer insert policy blocks unrelated company and candidate writes');

const anonVisible=sql("set role anon;\nselect coalesce(string_agg(id::text,',' order by id),'') from public.jobs;");
assert.equal(anonVisible,approvalJob,'Signed-out visitor must see only the approved, verified, owned and unexpired vacancy');
const readAs=actor=>"begin;\nselect set_config('request.jwt.claim.sub','"+actor+"',true);\nset local role authenticated;\nselect coalesce(string_agg(id::text,',' order by id),'') from public.jobs;\ncommit;\n";
const candidateVisible=sql(readAs(actorUnrelatedCandidate));
assert.equal(candidateVisible,approvalJob,'Unrelated candidate must see only current public vacancies');
const ownerVisible=sql(readAs(owner));
assert.equal(ownerVisible,[approvalJob,rejectionJob,unverifiedJob,expiredJob,directJob,insertedJob].sort().join(','),'Employer can inspect only vacancies it created plus valid public rows');
console.log('PASS DEV-088 RLS public discovery excludes pending, rejected, expired, unverified and mismatched-company rows');
console.log('PASS DEV-088 unrelated candidate sees no private employer vacancies; employer sees own private workflow rows');
