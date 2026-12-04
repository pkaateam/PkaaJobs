// Disposable CI runner. No npm dependencies, remote database connections or hosted credentials.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {acceptanceOrigin,acceptanceURL} from './acceptance-origin.mjs';
import {nativeAuthClient} from './local-native-auth.mjs';
import {createLocalSupabaseAuthAdapter} from './local-supabase-auth-adapter.mjs';
import {withLocalFixtures} from './local-fixture-provisioning.mjs';
import {runFixtureHarnesses} from './local-acceptance-runner.mjs';
import {runAuthenticatedBrowser} from './local-authenticated-browser.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emails=/^pkaajobs-(?:admin-test-(?:admin|candidate|employer)|storage-test-storage-(?:owner|other))-[0-9a-f-]{36}@example\.invalid$/;
function database(env){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.match(env.PK_LOCAL_DB_MARKER,uuid);
 const dockerEnv={PATH:process.env.PATH,HOME:process.env.HOME};
 const container=execFileSync('docker',['ps','--filter','network=pkaa-runtime','--filter','name=supabase_db_','--format','{{.ID}}'],{env:dockerEnv,encoding:'utf8',timeout:5000}).trim();
 assert.match(container,/^[a-f0-9]{12}$/);
 const guard="IF current_database()<>'postgres' OR current_user<>'postgres' OR NOT EXISTS (SELECT 1 FROM private.pkaajobs_local_acceptance_marker WHERE singleton AND marker='"+env.PK_LOCAL_DB_MARKER+"'::uuid) THEN RAISE EXCEPTION 'Local marker mismatch'; END IF;";
 function sql(body){
  try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+body+' END $fixture$; COMMIT;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:15000});}
  catch{throw Error('Disposable database transaction failed');}
 }
 let verified=false;
 return {
  async assertIsolated(url){assert.equal(url,origin.origin);sql('');verified=true;return true;},
  async cleanupBrowserVerification({company,owner}){
   assert.ok(verified);for(const id of [company,owner])assert.match(id,uuid);
   const q=x=>"'"+x+"'::uuid";
   sql("IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id="+q(company)+" AND owner_id="+q(owner)+" AND name='Synthetic browser company "+owner+"') THEN RAISE EXCEPTION 'Unexpected browser company'; END IF; "+
    "IF EXISTS (SELECT 1 FROM public.employer_verifications WHERE company_id="+q(company)+" AND (employer_id<>"+q(owner)+" OR status<>'pending' OR document_path<>employer_id::text||'/'||company_id::text||'/'||id::text||'.pdf')) THEN RAISE EXCEPTION 'Unexpected browser verification'; END IF; "+
    "DELETE FROM public.employer_verifications WHERE company_id="+q(company)+" AND employer_id="+q(owner)+" AND status='pending'; IF EXISTS (SELECT 1 FROM public.employer_verifications WHERE company_id="+q(company)+") THEN RAISE EXCEPTION 'Browser verification cleanup incomplete'; END IF;");
  },
  async cleanupBusiness({company,job,owner,candidate,application,request,rejectedRequest,additionalApplications=[]}){
   assert.ok(verified);
   for(const id of [company,job,owner,candidate,application,request,rejectedRequest])assert.match(id,uuid);
   const q=x=>"'"+x+"'::uuid";
   assert.ok(Array.isArray(additionalApplications)&&additionalApplications.length<=3);
   const extraCleanup=additionalApplications.map(({id,applicant})=>{
    assert.match(id,uuid);assert.match(applicant,uuid);assert.notEqual(id,application);
    return "IF EXISTS (SELECT 1 FROM public.applications WHERE id="+q(id)+" AND (applicant_id<>"+q(applicant)+" OR job_id<>"+q(job)+")) THEN RAISE EXCEPTION 'Unexpected outcome fixture'; END IF; DELETE FROM public.applications WHERE id="+q(id)+" AND applicant_id="+q(applicant)+" AND job_id="+q(job)+"; IF EXISTS (SELECT 1 FROM public.applications WHERE id="+q(id)+") THEN RAISE EXCEPTION 'Outcome cleanup incomplete'; END IF; ";
   }).join('');
   assert.notEqual(request,rejectedRequest);
   const rejectedCleanup="IF EXISTS (SELECT 1 FROM public.employer_verifications WHERE id="+q(rejectedRequest)+" AND (employer_id<>"+q(owner)+" OR company_id<>"+q(company)+")) THEN RAISE EXCEPTION 'Unexpected rejected verification fixture'; END IF; DELETE FROM public.employer_verifications WHERE id="+q(rejectedRequest)+" AND employer_id="+q(owner)+" AND company_id="+q(company)+"; IF EXISTS (SELECT 1 FROM public.employer_verifications WHERE id="+q(rejectedRequest)+") THEN RAISE EXCEPTION 'Rejected verification cleanup incomplete'; END IF; ";
   sql(extraCleanup+rejectedCleanup+"IF EXISTS (SELECT 1 FROM public.companies WHERE id="+q(company)+" AND (owner_id<>"+q(owner)+" OR name<>'Synthetic release employer')) OR EXISTS (SELECT 1 FROM public.jobs WHERE id="+q(job)+" AND (created_by<>"+q(owner)+" OR company_id IS DISTINCT FROM "+q(company)+")) OR EXISTS (SELECT 1 FROM public.applications WHERE id="+q(application)+" AND (applicant_id<>"+q(candidate)+" OR job_id<>"+q(job)+")) THEN RAISE EXCEPTION 'Unexpected business fixture'; END IF; "+
   "DELETE FROM public.company_verification_events WHERE company_id="+q(company)+" AND action='revoked' AND reason='Synthetic release revocation'; "+
   "DELETE FROM public.applications WHERE id="+q(application)+" AND applicant_id="+q(candidate)+" AND job_id="+q(job)+"; DELETE FROM public.jobs WHERE id="+q(job)+" AND created_by="+q(owner)+" AND company_id="+q(company)+"; DELETE FROM public.employer_verifications WHERE id="+q(request)+" AND employer_id="+q(owner)+" AND company_id="+q(company)+"; DELETE FROM public.companies WHERE id="+q(company)+" AND owner_id="+q(owner)+" AND name='Synthetic release employer'; "+
   "IF EXISTS (SELECT 1 FROM public.companies WHERE id="+q(company)+") OR EXISTS (SELECT 1 FROM public.jobs WHERE id="+q(job)+") OR EXISTS (SELECT 1 FROM public.applications WHERE id="+q(application)+") OR EXISTS (SELECT 1 FROM public.employer_verifications WHERE id="+q(request)+") THEN RAISE EXCEPTION 'Business fixture cleanup incomplete'; END IF;");
  },
  async expireVacancy({job,company,owner}){
   assert.ok(verified);for(const id of [job,company,owner])assert.match(id,uuid);
   const q=x=>"'"+x+"'::uuid";
   sql("UPDATE public.jobs SET expires_at=now()-interval '1 day' WHERE id="+q(job)+" AND company_id="+q(company)+" AND created_by="+q(owner)+" AND title='Synthetic release vacancy' AND status='approved'; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic vacancy unavailable for expiry'; END IF;");
  },
  async installRecruitmentNotificationReview(){
   assert.ok(verified);
   const review=readFileSync(new URL('../database/review/recruitment-status-notifications.sql',import.meta.url),'utf8');
   assert.ok(review.includes('REVIEW ONLY')&&review.includes('create trigger applications_candidate_status_notification'));
   const messaging=readFileSync(new URL('../database/review/application-messaging.sql',import.meta.url),'utf8');
   assert.ok(messaging.includes('REVIEW ONLY')&&messaging.includes('alter table public.application_messages enable row level security'));
   const check="IF to_regclass('public.application_messages') IS NOT NULL OR to_regprocedure('private.notify_candidate_recruitment_status()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing recruitment notification function'; END IF;";
   const post="IF has_function_privilege('authenticated','private.notify_vacancy_review_event()','EXECUTE') OR has_function_privilege('anon','private.notify_vacancy_review_event()','EXECUTE') OR has_function_privilege('service_role','private.notify_vacancy_review_event()','EXECUTE') THEN RAISE EXCEPTION 'Vacancy notification callable by API role'; END IF; IF has_function_privilege('authenticated','private.notify_application_submission()','EXECUTE') OR has_function_privilege('anon','private.notify_application_submission()','EXECUTE') OR has_function_privilege('service_role','private.notify_application_submission()','EXECUTE') THEN RAISE EXCEPTION 'Submission notification callable by API role'; END IF; IF has_function_privilege('authenticated','private.notify_candidate_recruitment_status()','EXECUTE') OR has_function_privilege('anon','private.notify_candidate_recruitment_status()','EXECUTE') OR has_function_privilege('service_role','private.notify_candidate_recruitment_status()','EXECUTE') THEN RAISE EXCEPTION 'Notification review callable by API role'; END IF;";
   try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+review+'\n'+messaging+'\nDO $fixture$ BEGIN '+post+' END $fixture$; NOTIFY pgrst, \'reload schema\'; COMMIT;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:15000});}
   catch{throw Error('Disposable recruitment notification review install failed');}
   console.log('PASS review-only recruitment notification trigger installed in marker-verified disposable stack with API execute denied');
  },
  async installRestrictedCommunication(){
   assert.ok(verified);
   const gate=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
   const start=gate.indexOf('create table private.account_access_state'),end=gate.indexOf('-- Restrictive policies intersect',start);
   assert.ok(start>=0&&end>start);
   const fragments=['communication-direct-access-barrier','communication-server-capabilities','communication-scoped-locks','communication-session-locks'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8'));
   const check="IF to_regclass('public.application_messages') IS NULL OR to_regclass('private.account_access_state') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected communication prerequisite'; END IF;";
   const roles="create role pkaa_fixture_comm_participant login noinherit;create role pkaa_fixture_comm_moderator login noinherit;grant pkaa_communication_participant to pkaa_fixture_comm_participant;grant pkaa_communication_moderator to pkaa_fixture_comm_moderator;";
   // Only the predicate/state prerequisite, not suspension operations or
   // restrictive Foundation policies. Disposable stack is destroyed by CI.
   try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+gate.slice(start,end)+'\n'+fragments.join('\n')+'\n'+roles+'\nCOMMIT;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:20000});}
   catch{throw Error('Disposable restricted communication install failed');}
   const {connectFixturePsql}=await import('./communication-fixture-psql.mjs');
   return {connectParticipant:()=>connectFixturePsql(container,'participant',{localMarker:env.PK_LOCAL_DB_MARKER}),connectModerator:()=>connectFixturePsql(container,'moderator',{localMarker:env.PK_LOCAL_DB_MARKER})};
  },
  async withExpiredCommunicationSession({id,sessionId,work}){
   assert.ok(verified);assert.match(id,uuid);assert.match(sessionId,uuid);assert.equal(typeof work,'function');
   const u="'"+id+"'::uuid",s="'"+sessionId+"'::uuid";
   // A fresh synthetic session must have no existing expiry. Do not alter
   // account suspension, role membership, provider secrets or other sessions.
   const match="id="+s+" AND user_id="+u;
   const expired="'2000-01-01 00:00:00+00'::timestamptz";
   sql("PERFORM 1 FROM auth.users WHERE id="+u+" AND email ~ '^pkaajobs-admin-test-employer-[0-9a-f-]{36}@example[.]invalid
   assert.ok(verified);assert.match(id,uuid);
   const u="'"+id+"'::uuid";
   sql("PERFORM 1 FROM auth.users WHERE id="+u+" AND email ~ '^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic quota identity missing'; END IF; "+
   "UPDATE private.application_message_quota SET day_bucket=floor(extract(epoch from statement_timestamp())/86400)::bigint,day_count=100 WHERE sender_id="+u+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic quota missing'; END IF;");
  },
  async assignRole({id,email,role}){
   assert.ok(verified);assert.match(id,uuid);assert.match(email,emails);
   assert.equal(role,email.includes('admin-test-admin-')?'admin':email.includes('admin-test-employer-')?'employer':'candidate');
   const u="'"+id+"'::uuid",e="'"+email+"'",r="'"+role+"'";
   sql("PERFORM 1 FROM auth.users WHERE id="+u+" AND email="+e+" AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic identity missing'; END IF; "+
   "PERFORM 1 FROM public.user_roles WHERE user_id="+u+" FOR UPDATE; IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id="+u+" AND role NOT IN ('candidate','employer')) THEN RAISE EXCEPTION 'Protected role'; END IF; "+
   "DELETE FROM public.user_roles WHERE user_id="+u+" AND role IN ('candidate','employer') AND role<>"+r+"; INSERT INTO public.user_roles(user_id,role) VALUES("+u+","+r+") ON CONFLICT(user_id,role) DO NOTHING; "+
   "IF (SELECT count(*) FROM public.user_roles WHERE user_id="+u+")<>1 OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id="+u+" AND role="+r+") THEN RAISE EXCEPTION 'Role assignment failed'; END IF;");
  }
 };
}
// Real provider, populated profile checks. Only designated fixture users are touched.
async function verifyPopulatedProfiles(env,fixtures){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_RUN_OPT_IN,'run-admin-and-storage-acceptance');
 const owner=fixtures.candidate,other=fixtures['storage-other'];
 assert.match(owner.id,uuid);assert.match(other.id,uuid);assert.notEqual(owner.id,other.id);
 assert.notEqual(owner.token,other.token);
 const path='/rest/v1/profiles?id=eq.'+owner.id+'&select=id,full_name,location,skills';
 const request=(token,url,method='GET',body)=>fetch(acceptanceURL(origin,url),{method,headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json',Prefer:'return=representation'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
 for(const [kind,fixture] of [['candidate',owner],['storage-other',other]]){
  const res=await request(fixture.token,'/auth/v1/user');
  assert.equal(res.status,200);
  const u=await res.json();
  assert.ok(u.id===fixture.id&&u.is_anonymous===false&&emails.test(u.email)&&(kind==='candidate'?u.email.startsWith('pkaajobs-admin-test-candidate-'):u.email.startsWith('pkaajobs-storage-test-storage-other-')),'Synthetic profile identity mismatch');
 }
 const fields={full_name:'Synthetic release candidate',location:'Phnom Penh',skills:'Synthetic engineering skills'};
 async function own(expected){
  const res=await request(owner.token,path);assert.equal(res.status,200);
  const rows=await res.json();assert.ok(Array.isArray(rows)&&rows.length===1&&rows[0].id===owner.id,'Owner profile row missing');
  if(expected)assert.ok(Object.entries(expected).every(([k,v])=>rows[0][k]===v),'Profile data mismatch');
 }
 async function denied(res){if(res.status===200){const rows=await res.json();assert.ok(Array.isArray(rows)&&rows.length===0,'Foreign profile row exposed');}else assert.ok([401,403].includes(res.status),'Unexpected denial response');}
 await own();
 const update=await request(owner.token,path,'PATCH',fields);
 assert.equal(update.status,200);
 const rows=await update.json();assert.ok(Array.isArray(rows)&&rows.length===1&&rows[0].id===owner.id,'Profile save not confirmed');
 await own(fields);
 await denied(await request(other.token,path));
 await denied(await request(other.token,path,'PATCH',{full_name:'Unauthorized synthetic overwrite'}));
 await denied(await request(null,path));
 await own(fields);
 console.log('PASS populated candidate profile HTTP save/read, cross-account and anonymous denial');
}
// Actual Auth tokens and Storage bytes; no production or persistent fixture data.
async function verifyRecruitment(env,fixtures,db){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const {admin,candidate,employer}=fixtures,other=fixtures['storage-other'];
 for(const f of [admin,candidate,employer,other])assert.match(f.id,uuid);
 const company=randomUUID(),job=randomUUID(),application=randomUUID(),request=randomUUID(),name='Synthetic release employer';
 const verificationPath=employer.id+'/'+company+'/'+request+'.pdf',cvPath=candidate.id+'/'+application+'/cv.pdf';
 const rejectedRequest=randomUUID(),rejectedVerificationPath=employer.id+'/'+company+'/'+rejectedRequest+'.pdf';
 const duplicateApplication=randomUUID(),duplicateCvPath=candidate.id+'/'+duplicateApplication+'/cv.pdf';
 const outcomes=[{actor:fixtures['storage-owner'],status:'hired',id:randomUUID()},{actor:other,status:'rejected',id:randomUUID()}].map(o=>({...o,path:o.actor.id+'/'+o.id+'/cv.pdf'}));
 for(const o of outcomes)assert.match(o.actor.id,uuid);
 const stream='BT /F1 12 Tf 20 50 Td (Synthetic release test) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
 let pdf='%PDF-1.4\n';const offsets=[0];for(const [i,o] of objects.entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n';}const xref=pdf.length;pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 const bytes=Buffer.from(pdf,'ascii');
 const call=(actor,path,method='GET',body,extra={},key=env.PK_TEST_PUBLISHABLE_KEY)=>fetch(acceptanceURL(origin,path),{method,headers:{apikey:key,...(actor?{Authorization:'Bearer '+actor.token}:{}),...(body!==undefined?{'Content-Type':'application/json',Prefer:'return=representation'}:{}),...extra},body:body===undefined?undefined:Buffer.isBuffer(body)?body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
 const row=async(actor,path,method='GET',body)=>{const r=await call(actor,path,method,body);assert.ok(r.ok,'Business REST request failed: '+r.status);const v=await r.json();assert.ok(Array.isArray(v)&&v.length===1,'Expected exactly one synthetic row');return v[0];};
 const rpc=async(actor,fn,body,expected)=>{const r=await call(actor,'/rest/v1/rpc/'+fn,'POST',body);assert.equal(r.status,200);assert.equal(await r.json(),expected);};
 const denied=async r=>{if(r.status===200){const rows=await r.json();assert.deepEqual(rows,[],'Unauthorized row access');}else assert.ok([401,403,404].includes(r.status),'Unexpected denied response');};
 const file=async(actor,bucket,path)=>{const r=await call(actor,'/storage/v1/object/authenticated/'+bucket+'/'+path);assert.equal(r.status,200);assert.ok(Buffer.from(await r.arrayBuffer()).equals(bytes),'Fixture PDF byte mismatch');};
 const upload=async(actor,bucket,path)=>assert.ok((await call(actor,'/storage/v1/object/'+bucket+'/'+path,'POST',bytes,{'Content-Type':'application/pdf','x-upsert':'false'})).ok,'Fixture PDF upload failed');
 const companyPath='/rest/v1/companies?id=eq.'+company,jobPath='/rest/v1/jobs?id=eq.'+job,appPath='/rest/v1/applications?id=eq.'+application;
 const analyticsPaths=['my_employer_dashboard','my_employer_recruitment_activity','my_employer_recruitment_conversion'].map(n=>'/rest/v1/rpc/'+n);
 const readAnalytics=async()=>{const results=[];for(const path of analyticsPaths){const response=await call(employer,path,'POST',{});assert.equal(response.status,200,'Employer analytics unavailable');const result=await response.json();assert.ok(result&&typeof result==='object'&&!Array.isArray(result));results.push(result);}return results;};
 let stage='analytics-baseline';
 try{
  for(const path of analyticsPaths)for(const actor of [null,candidate,other,admin])await denied(await call(actor,path,'POST',{}));
  const [dashboardBefore,activityBefore,conversionBefore]=await readAnalytics();
  stage='candidate-dashboard-baseline';
  const candidateDashboardPath='/rest/v1/rpc/my_candidate_dashboard';
  const readCandidateDashboard=async actor=>{const response=await call(actor,candidateDashboardPath,'POST',{});assert.equal(response.status,200);const data=await response.json();assert.ok(data&&typeof data==='object'&&!Array.isArray(data));const keys=['draft','submitted','reviewing','shortlisted','interview','hired','rejected','withdrawn'];for(const key of ['applications',...keys])assert.ok(Number.isSafeInteger(data[key])&&data[key]>=0);assert.equal(keys.reduce((sum,key)=>sum+data[key],0),data.applications);return data;};
  for(const actor of [null,employer,admin])await denied(await call(actor,candidateDashboardPath,'POST',{}));
  const candidateBefore=await readCandidateDashboard(candidate),otherBefore=await readCandidateDashboard(other);

  stage='company';
  assert.equal((await row(employer,'/rest/v1/companies','POST',{id:company,owner_id:employer.id,name})).id,company);
  await denied(await call(other,companyPath));
  stage='verification-rejection';
  const rejectedPath='/rest/v1/employer_verifications?id=eq.'+rejectedRequest;
  const reviewPath='/rest/v1/rpc/review_employer_verification';
  await upload(employer,'employer-verification',rejectedVerificationPath);
  assert.equal((await row(employer,'/rest/v1/employer_verifications','POST',{id:rejectedRequest,company_id:company,employer_id:employer.id,document_path:rejectedVerificationPath})).status,'pending');
  for(const actor of [candidate,other,null])await denied(await call(actor,rejectedPath));
  await denied(await call(employer,companyPath,'PATCH',{name:name+' unauthorized change'}));
  assert.equal((await row(employer,companyPath)).name,name);
  const rejection={p_request_id:rejectedRequest,p_decision:'rejected',p_notes:'Synthetic incomplete registration'};
  const blank=await call(admin,reviewPath,'POST',{...rejection,p_notes:' '});assert.equal(blank.status,400,'Blank rejection reason admitted');
  assert.equal((await row(admin,rejectedPath)).status,'pending');
  await denied(await call(employer,reviewPath,'POST',rejection));
  await rpc(admin,'review_employer_verification',rejection,rejectedRequest);
  const rejected=await row(employer,rejectedPath);assert.equal(rejected.status,'rejected');assert.equal(rejected.reviewed_by,admin.id);assert.equal(rejected.notes,rejection.p_notes);
  assert.equal((await row(employer,companyPath)).verification_status,'rejected');
  const replay=await call(admin,reviewPath,'POST',{...rejection,p_decision:'approved'});assert.equal(replay.status,400,'Completed verification reopened unexpectedly');
  assert.equal((await row(admin,rejectedPath)).status,'rejected');
  console.log('PASS real company verification rejection, required reason, protected identity, recipient privacy and review replay denial');
  stage='verification';await upload(employer,'employer-verification',verificationPath);await file(employer,'employer-verification',verificationPath);await file(admin,'employer-verification',verificationPath);
  assert.ok([400,401,403,404].includes((await call(candidate,'/storage/v1/object/authenticated/employer-verification/'+verificationPath)).status),'Verification document exposed');
  assert.equal((await row(employer,'/rest/v1/employer_verifications','POST',{id:request,company_id:company,employer_id:employer.id,document_path:verificationPath})).id,request);
  // Check the persisted pending request as well as the document before review.
  for(const actor of [null,candidate,other]){
   await denied(await call(actor,'/rest/v1/employer_verifications?id=eq.'+request));
   assert.ok([400,401,403,404].includes((await call(actor,'/storage/v1/object/authenticated/employer-verification/'+verificationPath)).status),'Pending verification PDF exposed to unrelated caller');
  }
  console.log('PASS pending verification metadata and PDF denied to anonymous and unrelated candidate accounts');
  stage='verification-folder-isolation';
  for(const actor of [null,candidate,other]){
   stage='verification-folder-isolation-'+(actor===null?'anonymous':actor===candidate?'candidate':'unrelated-candidate');
   const listing=await call(actor,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
   if(listing.status===200)assert.deepEqual(await listing.json(),[],'Unauthorized verification folder enumeration');
   else assert.ok([400,401,403,404].includes(listing.status),'Unexpected verification listing response');
  }
  stage='verification-folder-isolation-owner-http';
  const ownerListing=await call(employer,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
  assert.equal(ownerListing.status,200);
  stage='verification-folder-isolation-owner-content';
  const visible=await ownerListing.json();assert.ok(Array.isArray(visible)&&visible.some(o=>o.name===request+'.pdf'),'Owner cannot enumerate own verification document');
  console.log('PASS verification folder isolation with positive owner control');
  stage='pending-verification-record-baseline';
  const pendingBefore=await row(admin,'/rest/v1/employer_verifications?id=eq.'+request);
  stage='pending-verification-altered-fixture';
  const pendingAltered=Buffer.from(pdf.replace('Synthetic release test','Unauthorized mutation!'),'ascii');
  assert.ok(!pendingAltered.equals(bytes));
  for(const actor of [null,candidate,other,employer]){
   const actorKind=actor===null?'anonymous':actor===candidate?'candidate':actor===other?'unrelated':'owner';
   stage='pending-verification-replacement-denial-'+actorKind;
   const replacement=await call(actor,'/storage/v1/object/employer-verification/'+verificationPath,'PUT',pendingAltered,{'Content-Type':'application/pdf','x-upsert':'true'});
   assert.ok([400,401,403,404,409].includes(replacement.status),'Pending verification PDF replacement admitted');
   stage='pending-verification-bytes-after-replacement-'+actorKind;
   await file(admin,'employer-verification',verificationPath);
   stage='pending-verification-deletion-denial-'+actorKind;
   const deletion=await call(actor,'/storage/v1/object/employer-verification','DELETE',{prefixes:[verificationPath]});
   if(deletion.ok)assert.deepEqual(await deletion.json(),[],'Pending verification PDF deletion admitted');
   else assert.ok([400,401,403,404].includes(deletion.status),'Unexpected pending verification deletion response');
   stage='pending-verification-bytes-after-deletion-'+actorKind;
   await file(admin,'employer-verification',verificationPath);
   stage='pending-verification-metadata-integrity-'+actorKind;
   assert.deepEqual(await row(admin,'/rest/v1/employer_verifications?id=eq.'+request),pendingBefore);
  }
  stage='pending-verification-owner-read-after-mutation-attempts';
  await file(employer,'employer-verification',verificationPath);
  console.log('PASS pending verification evidence mutation denial and persisted review integrity');

  // A new pending request does not change the last reviewed company status.
  // Verify the exact baseline and retain the complete company and request records.
  stage='verification-resubmission-baseline';
  const beforeUnauthorizedCompany=await row(employer,companyPath);
  const beforeUnauthorizedRequest=await row(admin,'/rest/v1/employer_verifications?id=eq.'+request);
  assert.equal(beforeUnauthorizedCompany.verification_status,'rejected');
  assert.equal(beforeUnauthorizedRequest.status,'pending');
  stage='verification-approval-authorization';
  const review={p_request_id:request,p_decision:'approved',p_notes:'Synthetic release review'};
  await denied(await call(employer,'/rest/v1/rpc/review_employer_verification','POST',review));
  // Unauthorized callers must not be able to approve or reject a pending request.
  for(const actor of [null,candidate,other]){
   for(const decision of ['approved','rejected']){
    stage='verification-review-denial-'+(actor===null?'anonymous':actor===candidate?'candidate':'unrelated')+'-'+decision;
    await denied(await call(actor,reviewPath,'POST',{...review,p_decision:decision}));
   }
  }
  stage='verification-pending-record-integrity';
  assert.deepEqual(await row(admin,'/rest/v1/employer_verifications?id=eq.'+request),beforeUnauthorizedRequest,'Unauthorized review changed pending request');
  stage='verification-pending-company-integrity';
  assert.deepEqual(await row(employer,companyPath),beforeUnauthorizedCompany,'Unauthorized review changed company record');
  console.log('PASS unauthorized verification decisions denied and pending state preserved');
  await rpc(admin,'review_employer_verification',review,request);
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  assert.equal((await row(employer,rejectedPath)).status,'rejected');
  await denied(await call(employer,companyPath,'PATCH',{name:name+' unauthorized verified change'}));
  assert.equal((await row(employer,companyPath)).name,name);
  const approved=await row(employer,'/rest/v1/employer_verifications?id=eq.'+request);
  assert.equal(approved.status,'approved');assert.equal(approved.reviewed_by,admin.id);assert.equal(approved.notes,review.p_notes);
  // Completed approvals must not be reopened or silently overwritten by a retry.
  for(const decision of ['approved','rejected']){
   const retry=await call(admin,reviewPath,'POST',{...review,p_decision:decision,p_notes:'Synthetic replay must not overwrite review'});
   assert.equal(retry.status,400,'Completed approval replay admitted');
  }
  const unchangedApproval=await row(admin,'/rest/v1/employer_verifications?id=eq.'+request);
  assert.equal(unchangedApproval.status,approved.status);assert.equal(unchangedApproval.reviewed_by,approved.reviewed_by);assert.equal(unchangedApproval.notes,approved.notes);
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  console.log('PASS completed approval replay denied and original review evidence preserved');
  for(const [id,path] of [[request,verificationPath],[rejectedRequest,rejectedVerificationPath]]){
   await file(employer,'employer-verification',path);await file(admin,'employer-verification',path);
   for(const actor of [null,candidate,other]){
    await denied(await call(actor,'/rest/v1/employer_verifications?id=eq.'+id));
    assert.ok([400,401,403,404].includes((await call(actor,'/storage/v1/object/authenticated/employer-verification/'+path)).status),'Reviewed verification PDF exposed to unrelated caller');
   }
  }
  console.log('PASS approved and rejected verification records retain document confidentiality');
  stage='reviewed-verification-folder-isolation';
  for(const actor of [null,candidate,other]){
   const listing=await call(actor,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
   if(listing.status===200)assert.deepEqual(await listing.json(),[],'Reviewed verification folder exposed');
   else assert.ok([400,401,403,404].includes(listing.status),'Unexpected reviewed verification listing response');
  }
  for(const actor of [employer,admin]){
   const listing=await call(actor,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
   assert.equal(listing.status,200);
   const objects=await listing.json();assert.ok(Array.isArray(objects)&&[request,rejectedRequest].every(id=>objects.some(o=>o.name===id+'.pdf')),'Authorized reviewed verification history missing');
  }
  console.log('PASS reviewed verification folder isolation and authorized history visibility');
  stage='reviewed-verification-record-integrity';
  for(const id of [request,rejectedRequest]){
   const target='/rest/v1/employer_verifications?id=eq.'+id;
   const before=await row(admin,target);
   for(const actor of [null,candidate,other,employer]){
    const patch=await call(actor,target,'PATCH',{notes:'Unauthorized synthetic review overwrite'});
    if(patch.status===200)assert.deepEqual(await patch.json(),[],'Unauthorized verification update returned rows');
    else assert.ok([400,401,403,404].includes(patch.status),'Unexpected verification update response');
    assert.deepEqual(await row(admin,target),before,'Unauthorized verification update altered history');
    const deletion=await call(actor,target,'DELETE',undefined,{Prefer:'return=representation'});
    if(deletion.status===200)assert.deepEqual(await deletion.json(),[],'Unauthorized verification deletion returned rows');
    else assert.ok([204,400,401,403,404].includes(deletion.status),'Unexpected verification deletion response');
    assert.deepEqual(await row(admin,target),before,'Unauthorized verification deletion altered history');
   }
  }
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  console.log('PASS reviewed verification record mutation and deletion denial with persisted history checks');
  stage='reviewed-verification-document-integrity';
  const alteredBytes=Buffer.from(pdf.replace('Synthetic release test','Unauthorized mutation!'),'ascii');
  assert.ok(!alteredBytes.equals(bytes));
  for(const path of [verificationPath,rejectedVerificationPath]){
   for(const actor of [null,candidate,other]){
    const replacement=await call(actor,'/storage/v1/object/employer-verification/'+path,'PUT',alteredBytes,{'Content-Type':'application/pdf','x-upsert':'true'});
    assert.ok([400,401,403,404,409].includes(replacement.status),'Unauthorized verification PDF replacement admitted');
    await file(admin,'employer-verification',path);
    const deletion=await call(actor,'/storage/v1/object/employer-verification','DELETE',{prefixes:[path]});
    if(deletion.ok){const removed=await deletion.json();assert.deepEqual(removed,[],'Unauthorized verification PDF deletion returned objects');}
    else assert.ok([400,401,403,404].includes(deletion.status),'Unexpected verification PDF deletion response');
    await file(admin,'employer-verification',path);
    await file(employer,'employer-verification',path);
   }
  }
  console.log('PASS unrelated callers cannot replace or delete reviewed verification PDFs; original bytes preserved');
  stage='reviewed-verification-owner-document-integrity';
  for(const path of [verificationPath,rejectedVerificationPath]){
   const replacement=await call(employer,'/storage/v1/object/employer-verification/'+path,'PUT',alteredBytes,{'Content-Type':'application/pdf','x-upsert':'true'});
   assert.ok([400,401,403,404,409].includes(replacement.status),'Employer replaced reviewed verification evidence');
   await file(admin,'employer-verification',path);
   const deletion=await call(employer,'/storage/v1/object/employer-verification','DELETE',{prefixes:[path]});
   if(deletion.ok)assert.deepEqual(await deletion.json(),[],'Employer deleted reviewed verification evidence');
   else assert.ok([400,401,403,404].includes(deletion.status),'Unexpected owner verification deletion response');
   await file(admin,'employer-verification',path);
   await file(employer,'employer-verification',path);
  }
  assert.deepEqual(await row(admin,'/rest/v1/employer_verifications?id=eq.'+request),approved);
  assert.deepEqual(await row(admin,rejectedPath),rejected);
  console.log('PASS employer cannot replace or delete reviewed evidence; original bytes and review records preserved');
  console.log('PASS real resubmission following rejection, independent review history and verified identity protection');
  stage='vacancy-draft-create';
  const draft=await row(employer,'/rest/v1/jobs','POST',{id:job,company_id:company,created_by:employer.id,title:'Synthetic release vacancy',description:'Disposable fixture only',status:'draft',expires_at:new Date(Date.now()+7*86400000).toISOString()});
  stage='vacancy-draft-response';
  assert.equal(draft.status,'draft');assert.equal(draft.published_at,null);
  stage='vacancy-draft-anonymous-denial';await denied(await call(null,jobPath));
  stage='vacancy-draft-candidate-denial';await denied(await call(candidate,jobPath));
  stage='vacancy-draft-unrelated-denial';await denied(await call(other,jobPath));
  stage='vacancy-draft-self-approval-denial';
  // The existing guard_review_fields trigger can reject forbidden owner transitions
  // with PostgreSQL P0001 (HTTP 400) before the RLS WITH CHECK rejects them.
  const selfApproval=await call(employer,jobPath,'PATCH',{status:'approved'});
  if(selfApproval.status===400){
   const error=await selfApproval.json();
   assert.equal(error.code,'P0001','Unexpected owner approval validation error');
   assert.equal(error.message,'Job owners cannot approve or close jobs');
  }else await denied(selfApproval);
  const unchangedDraft=await row(employer,jobPath);
  assert.equal(unchangedDraft.status,'draft');assert.equal(unchangedDraft.published_at,null);
  await denied(await call(null,jobPath));
  stage='vacancy-draft-submit';
  const vacancy=await row(employer,jobPath,'PATCH',{status:'pending'});
  stage='vacancy-draft-submit-response';
  assert.equal(vacancy.status,'pending');assert.equal(vacancy.published_at,null);
  stage='vacancy-rejection';
  const reviewVacancyPath='/rest/v1/rpc/review_pending_vacancy';
  const rejectionReview={p_job_id:job,p_expected_updated_at:vacancy.updated_at,p_decision:'rejected',p_notes:'Synthetic vacancy correction required'};
  assert.equal((await call(admin,reviewVacancyPath,'POST',{...rejectionReview,p_notes:' '})).status,400);
  await denied(await call(employer,reviewVacancyPath,'POST',rejectionReview));
  await rpc(admin,'review_pending_vacancy',rejectionReview,job);
  const rejectedVacancy=await row(employer,jobPath);assert.equal(rejectedVacancy.status,'rejected');assert.equal(rejectedVacancy.published_at,null);
  for(const actor of [null,candidate,other])await denied(await call(actor,jobPath));
  const corrected=await row(employer,jobPath,'PATCH',{status:'pending',description:'Disposable fixture only - corrected'});
  assert.equal(corrected.status,'pending');assert.equal(corrected.published_at,null);assert.notEqual(corrected.updated_at,vacancy.updated_at);
  assert.equal((await call(admin,reviewVacancyPath,'POST',{...rejectionReview,p_decision:'approved'})).status,400,'Stale approval admitted after employer correction');
  assert.equal((await row(employer,jobPath)).status,'pending');await denied(await call(null,jobPath));
  const moderation={p_job_id:job,p_expected_updated_at:corrected.updated_at,p_decision:'approved',p_notes:'Synthetic approval'};
  stage='vacancy-approval';
  await denied(await call(employer,'/rest/v1/rpc/review_pending_vacancy','POST',moderation));
  await rpc(admin,'review_pending_vacancy',moderation,job);
  const published=await row(null,jobPath);assert.equal(published.status,'approved');assert.equal(published.description,corrected.description);assert.ok(Number.isFinite(Date.parse(published.published_at)));
  const reviewAuditPath='/rest/v1/job_review_events?job_id=eq.'+job+'&select=action,reviewer_id,notes';
  const auditResponse=await call(admin,reviewAuditPath);assert.equal(auditResponse.status,200);const initialReviews=await auditResponse.json();
  assert.equal(initialReviews.length,2);for(const decision of [rejectionReview,moderation])assert.equal(initialReviews.filter(e=>e.action===decision.p_decision&&e.reviewer_id===admin.id&&e.notes===decision.p_notes).length,1);
  for(const actor of [null,candidate,employer,other])await denied(await call(actor,reviewAuditPath));
  console.log('PASS real draft privacy, rejection reason, corrected resubmission, stale review denial, publication and restricted moderation history');
  stage='commercial-records';
  // Disposable records only: no gateway, charge, real payment or external advertisement.
  const ad=randomUUID(),payment=randomUUID(),adPath='/rest/v1/advertisements?id=eq.'+ad,paymentPath='/rest/v1/sponsor_payments?id=eq.'+payment;
  const service={token:env.PK_LOCAL_SERVICE_ROLE_KEY};assert.ok(service.token&&service.token!==env.PK_TEST_PUBLISHABLE_KEY);
  try{
   const payload={id:ad,company_id:company,title:'Synthetic release advertisement',description:'Isolated commercial record',status:'pending'};
   await denied(await call(candidate,'/rest/v1/advertisements','POST',payload));
   await denied(await call(employer,'/rest/v1/advertisements','POST',{...payload,status:'active'}));
   assert.equal((await row(employer,'/rest/v1/advertisements','POST',payload)).status,'pending');
   await denied(await call(other,adPath));await denied(await call(null,adPath));
   await denied(await call(employer,adPath,'PATCH',{status:'active'}));
   assert.equal((await row(admin,adPath)).status,'pending');
   assert.equal((await row(admin,adPath,'PATCH',{status:'approved'})).status,'approved');
   const record={id:payment,payer_id:employer.id,company_id:company,job_id:job,advertisement_id:ad,amount:10,currency:'USD',status:'pending'};
   await denied(await call(other,'/rest/v1/sponsor_payments','POST',record));
   await denied(await call(employer,'/rest/v1/sponsor_payments','POST',{...record,status:'paid'}));
   const negative=await call(employer,'/rest/v1/sponsor_payments','POST',{...record,amount:-1});assert.equal(negative.status,400,'Negative amount admitted or unexpected constraint response');
   const pending=await row(employer,'/rest/v1/sponsor_payments','POST',record);assert.equal(pending.status,'pending');assert.equal(Number(pending.amount),10);
   for(const actor of [candidate,other,null])await denied(await call(actor,paymentPath));
   await denied(await call(employer,paymentPath,'PATCH',{status:'paid'}));
   assert.equal((await row(admin,paymentPath)).status,'pending');assert.equal((await row(employer,paymentPath)).paid_at,null);
   console.log('PASS synthetic commercial request, advertisement review, payment-record privacy, negative amount and self-settlement denial');
  }finally{
   for(const [path,filter] of [[paymentPath,'&payer_id=eq.'+employer.id],[adPath,'&company_id=eq.'+company]]){
    const removed=await call(service,path+filter,'DELETE',undefined,{Prefer:'return=representation'},service.token);assert.ok(removed.ok,'Commercial fixture cleanup failed');
    const absent=await call(service,path,'GET',undefined,{},service.token);assert.equal(absent.status,200);assert.deepEqual(await absent.json(),[],'Commercial fixture cleanup unconfirmed');
   }
  }
  stage='candidate-bookmarks';
  const savedPath='/rest/v1/saved_jobs?user_id=eq.'+candidate.id+'&job_id=eq.'+job;
  const saved=await row(candidate,'/rest/v1/saved_jobs','POST',{user_id:candidate.id,job_id:job});
  assert.equal(saved.user_id,candidate.id);assert.equal(saved.job_id,job);
  assert.equal((await row(candidate,savedPath)).id,saved.id);
  await denied(await call(other,savedPath));await denied(await call(employer,savedPath));await denied(await call(null,savedPath));
  const duplicate=await call(candidate,'/rest/v1/saved_jobs','POST',{user_id:candidate.id,job_id:job});
  assert.equal(duplicate.status,409,'Duplicate bookmark not rejected');
  await denied(await call(other,'/rest/v1/saved_jobs','POST',{user_id:candidate.id,job_id:job}));
  await denied(await call(other,savedPath,'DELETE',undefined,{Prefer:'return=representation'}));
  assert.equal((await row(candidate,savedPath)).id,saved.id);
  const unsave=await call(candidate,savedPath,'DELETE',undefined,{Prefer:'return=representation'});
  assert.equal(unsave.status,200);const removed=await unsave.json();assert.equal(removed.length,1);assert.equal(removed[0].id,saved.id);
  const absent=await call(candidate,savedPath);assert.equal(absent.status,200);assert.deepEqual(await absent.json(),[]);
  console.log('PASS real candidate bookmark save/read, duplicate denial, cross-account privacy and unsave');
  stage='recruitment-notification-preferences';
  await db.installRecruitmentNotificationReview();
  const noticeQuery='/rest/v1/notifications?type=eq.recruitment_status&select=id,user_id,message,read_at';
  const notices=async actor=>{const response=await call(actor,noticeQuery+'&user_id=eq.'+actor.id);assert.equal(response.status,200);const data=await response.json();assert.ok(Array.isArray(data)&&data.every(n=>n.user_id===actor.id&&n.read_at===null));return data;};
  for(const [actor,enabled] of [[candidate,true],[fixtures['storage-owner'],true],[other,false]]){
   const prefs=await row(actor,'/rest/v1/notification_preferences?user_id=eq.'+actor.id,'PATCH',{in_app_enabled:enabled,email_enabled:false,push_enabled:false});
   assert.equal(prefs.in_app_enabled,enabled);
   assert.deepEqual(await notices(actor),[]);
  }
  stage='submission-notification-baseline';
  const submissionNotices=async actor=>{
   const response=await call(actor,'/rest/v1/notifications?type=eq.recruitment_submission&select=id,user_id,title,message,read_at');
   assert.equal(response.status,200);const data=await response.json();
   assert.ok(Array.isArray(data)&&data.every(n=>n.user_id===actor.id&&n.read_at===null));
   return data;
  };
  assert.equal((await row(employer,'/rest/v1/notification_preferences?user_id=eq.'+employer.id,'PATCH',{in_app_enabled:true,email_enabled:false,push_enabled:false})).in_app_enabled,true);
  for(const actor of [candidate,employer,other])assert.deepEqual(await submissionNotices(actor),[]);
  stage='application';
  const submission={p_job_id:job,p_application_id:application,p_cover_letter:'Synthetic letter',p_company_id:company,p_company_name:name};
  const submitPath='/rest/v1/rpc/submit_application_with_cv_verified';
  const expectSubmissionError=async(actor,payload,status,code)=>{
   const response=await call(actor,submitPath,'POST',payload);
   assert.equal(response.status,status,'Invalid recruitment submission not rejected as expected');
   assert.equal((await response.json()).code,code,'Unexpected recruitment rejection reason');
  };
  await expectSubmissionError(candidate,submission,400,'22023');
  await denied(await call(candidate,appPath));
  await upload(candidate,'application-documents',cvPath);
  await expectSubmissionError(candidate,{...submission,p_company_name:name+' mismatch'},400,'22023');
  await denied(await call(candidate,appPath));
  assert.ok([400,401,403,404].includes((await call(employer,'/storage/v1/object/authenticated/application-documents/'+cvPath)).status),'Unlinked CV exposed');
  await rpc(candidate,'submit_application_with_cv_verified',{p_job_id:job,p_application_id:application,p_cover_letter:'Synthetic letter',p_company_id:company,p_company_name:name},application);
  assert.equal((await row(candidate,appPath)).status,'submitted');await file(employer,'application-documents',cvPath);
  await expectSubmissionError(candidate,{...submission,p_cover_letter:'Duplicate synthetic submission'},409,'23505');
  // Retry with a fresh application UUID and independent uploaded CV: a uniqueness check on the ID alone is insufficient.
  await upload(candidate,'application-documents',duplicateCvPath);
  await expectSubmissionError(candidate,{...submission,p_application_id:duplicateApplication,p_cover_letter:'Duplicate fresh-ID synthetic submission'},409,'23505');
  await denied(await call(candidate,'/rest/v1/applications?id=eq.'+duplicateApplication));
  assert.ok([400,401,403,404].includes((await call(employer,'/storage/v1/object/authenticated/application-documents/'+duplicateCvPath)).status),'Unlinked duplicate CV exposed to employer');
  stage='submission-notifications';
  const applicantReceipt=await submissionNotices(candidate),employerReceipt=await submissionNotices(employer);
  assert.equal(applicantReceipt.length,1);assert.equal(applicantReceipt[0].title,'Application submitted');
  assert.equal(employerReceipt.length,1);assert.equal(employerReceipt[0].title,'New application received');
  assert.deepEqual(await submissionNotices(other),[]);
  for(const [notice,readers] of [[applicantReceipt[0],[employer,other,null]],[employerReceipt[0],[candidate,other,null]]]){
   assert.ok(!notice.message.includes('Synthetic letter')&&!notice.message.includes(cvPath));
   for(const reader of readers)await denied(await call(reader,'/rest/v1/notifications?id=eq.'+notice.id));
  }
  console.log('PASS application submission notices, recipient privacy and failed duplicate transaction suppression');
  const unchanged=await row(candidate,appPath);
  assert.equal(unchanged.status,'submitted');assert.equal(unchanged.cover_letter,'Synthetic letter');
  const ownApplications=await call(candidate,'/rest/v1/applications?job_id=eq.'+job+'&applicant_id=eq.'+candidate.id+'&select=id');
  assert.equal(ownApplications.status,200);assert.deepEqual(await ownApplications.json(),[{id:application}]);
  await file(employer,'application-documents',cvPath);
  console.log('PASS real missing CV, stale company identity and same-ID and fresh-ID duplicate application denial, unlinked CV privacy and original application preservation');
  await denied(await call(other,appPath));
  assert.ok([400,401,403,404].includes((await call(other,'/storage/v1/object/authenticated/application-documents/'+cvPath)).status),'Unrelated CV exposed');
  stage='review-only-messaging';
  const thread='/rest/v1/application_messages?application_id=eq.'+application+'&select=id,sender_id,body';
  const messagePath='/rest/v1/application_messages';
  const send=(actor,body)=>call(actor,messagePath,'POST',{application_id:application,body});
  // PostgREST may need a short period to reload the disposable review schema.
  let ready=false;
  for(let attempt=0;attempt<20;attempt++){
   const response=await call(candidate,thread);
   if(response.status===200){assert.deepEqual(await response.json(),[]);ready=true;break;}
   const error=await response.json().catch(()=>null);
   // Retry only the known missing-table schema-cache response; authorization and other failures must fail immediately.
   if(response.status!==404||error?.code!=='PGRST205'){
    const code=typeof error?.code==='string'&&/^(?:PGRST\d{3}|[0-9A-Z]{5})$/.test(error.code)?error.code:'unclassified';
    console.error('Messaging readiness unexpected response: HTTP '+response.status+' code='+code);
    throw Error('Unexpected messaging schema readiness response');
   }
   if(attempt===0)console.log('Messaging schema cache pending; bounded readiness retry');
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.ok(ready,'Messaging review schema not available in local API');
  stage='messaging-candidate-send';
  const sent=await row(candidate,messagePath,'POST',{application_id:application,body:'Synthetic interview question'});
  assert.equal(sent.sender_id,candidate.id);
  stage='messaging-employer-reply';
  const reply=await row(employer,messagePath,'POST',{application_id:application,body:'Synthetic employer reply'});
  assert.equal(reply.sender_id,employer.id);
  stage='messaging-participant-read';
  for(const actor of [candidate,employer]){
   const response=await call(actor,thread);assert.equal(response.status,200);
   const rows=await response.json();assert.deepEqual(rows.map(x=>x.id).sort(),[sent.id,reply.id].sort());
  }
  stage='messaging-unrelated-access';
  for(const actor of [admin,other,null]){await denied(await call(actor,thread));await denied(await send(actor,'Forbidden synthetic message'));}
  await denied(await call(candidate,messagePath,'POST',{application_id:application,sender_id:employer.id,body:'Forged sender'}));
  stage='messaging-block';
  const blockPath='/rest/v1/application_message_blocks?application_id=eq.'+application+'&blocker_id=eq.'+candidate.id;
  await row(candidate,'/rest/v1/application_message_blocks','POST',{application_id:application});
  await denied(await send(employer,'Blocked synthetic send'));await denied(await send(candidate,'Blocked synthetic send'));
  // Require a returned row set: a default 204 is not proof of a denied deletion.
  await denied(await call(employer,blockPath,'DELETE',undefined,{Prefer:'return=representation'}));
  assert.equal((await row(candidate,blockPath)).blocker_id,candidate.id);
  stage='messaging-unblock';
  const unblock=await call(candidate,blockPath,'DELETE',undefined,{Prefer:'return=representation'});
  assert.equal(unblock.status,200);assert.equal((await unblock.json()).length,1);
  stage='messaging-report';
  const report=await row(candidate,'/rest/v1/application_message_reports','POST',{message_id:reply.id,category:'other',reason:'Synthetic review'});
  const evidencePath='/rest/v1/rpc/application_message_report_evidence';
  await denied(await call(employer,evidencePath,'POST',{p_report_id:report.id}));
  stage='messaging-admin-evidence';
  const evidence=await call(admin,evidencePath,'POST',{p_report_id:report.id});assert.equal(evidence.status,200);
  const evidenceRow=await evidence.json();assert.equal(evidenceRow.message_id,reply.id);assert.equal(evidenceRow.body,reply.body);
  stage='messaging-admin-resolution';
  await rpc(admin,'resolve_application_message_report',{p_report_id:report.id,p_decision:'resolved',p_reason:'Synthetic review completed'},report.id);
  assert.equal((await row(candidate,'/rest/v1/application_message_reports?id=eq.'+report.id)).status,'resolved');
  console.log('PASS review-only participant messaging, sender isolation, blocking and scoped moderation');
  stage='messaging-abuse-boundaries';
  const reportPayload={message_id:reply.id,category:'other',reason:'Synthetic repeated report'};
  const duplicateReport=await call(candidate,'/rest/v1/application_message_reports','POST',reportPayload);
  assert.equal(duplicateReport.status,409);assert.equal((await duplicateReport.json()).code,'23505');
  await denied(await call(candidate,'/rest/v1/application_message_reports','POST',{...reportPayload,message_id:sent.id}));
  await denied(await call(other,'/rest/v1/application_message_reports','POST',reportPayload));
  const ownMessage=messagePath+'?id=eq.'+sent.id;
  await denied(await call(candidate,ownMessage,'PATCH',{body:'Forbidden edit'}));
  await denied(await call(candidate,ownMessage,'DELETE',undefined,{Prefer:'return=representation'}));
  assert.equal((await row(candidate,ownMessage)).body,sent.body);
  stage='messaging-daily-quota';
  await db.saturateSyntheticMessageQuota({id:candidate.id});
  const limited=await send(candidate,'Quota exceeded synthetic message');
  assert.equal(limited.status,400);assert.equal((await limited.json()).code,'P0001');
  const retainedThread=await call(candidate,thread);assert.equal(retainedThread.status,200);
  assert.deepEqual((await retainedThread.json()).map(x=>x.id).sort(),[sent.id,reply.id].sort());
  console.log('PASS messaging duplicate and self-report denial, immutable message history and seeded daily quota rejection');
  stage='status';
  await denied(await call(other,appPath,'PATCH',{status:'shortlisted'}));
  await denied(await call(candidate,appPath,'PATCH',{status:'hired'}));
  assert.equal((await row(candidate,appPath)).status,'submitted');
  for(const status of ['reviewing','shortlisted','interview']){
   assert.equal((await row(employer,appPath,'PATCH',{status})).status,status);
   assert.equal((await row(candidate,appPath)).status,status);
   await denied(await call(other,appPath));
  }
  await denied(await call(employer,appPath,'PATCH',{status:'withdrawn'}));
  assert.equal((await row(candidate,appPath)).status,'interview');
  assert.equal((await row(candidate,appPath,'PATCH',{status:'withdrawn'})).status,'withdrawn');
  await denied(await call(employer,appPath,'PATCH',{status:'hired'}));
  assert.equal((await row(candidate,appPath)).status,'withdrawn');
  await denied(await send(candidate,'Terminal synthetic send'));await denied(await send(employer,'Terminal synthetic send'));
  const historicalThread=await call(candidate,thread);assert.equal(historicalThread.status,200);assert.equal((await historicalThread.json()).length,2);
  console.log('PASS withdrawn application messaging is read-only');
  stage='restricted-communication-cutover';
  const connections=await db.installRestrictedCommunication();
  const {verifyCredential,readRoles}=localCommunicationAuthDependencies(env);
  const {createIntegratedCommunication}=await import('../server/proposals/integrated-communication.mjs');
  const communicationOrigin='https://review.example.invalid';
  const communication=createIntegratedCommunication({enabled:true,origin:communicationOrigin,...connections,verifyCredential,readRoles,admit:async()=>true,features:{thread:true,submit:true,inbox:true,read:true,safety:true,receipt:true,moderationList:true,moderationEvidence:true,moderationResolve:true,moderationAudit:true}});
  const comm=(actor,path,input)=>communication(new Request(communicationOrigin+path,{method:'POST',headers:{origin:communicationOrigin,authorization:'Bearer '+actor.token,'content-type':'application/json'},body:JSON.stringify(input)}));
  const historical=await comm(candidate,'/communication/application-thread',{applicationId:application,before:null,limit:25});assert.equal(historical.status,200);assert.equal((await historical.json()).messages.length,2);
  assert.notEqual((await comm(other,'/communication/application-thread',{applicationId:application,before:null,limit:25})).status,200);
  assert.equal((await comm(admin,'/communication/application-inbox',{before:null,limit:25})).status,403);
  await denied(await call(candidate,thread));
  const moderationEvidence=await comm(admin,'/communication-admin/evidence',{reportId:report.id});assert.equal(moderationEvidence.status,200);assert.equal((await moderationEvidence.json()).message.body,reply.body);
  console.log('PASS provider-issued Auth to restricted historical thread and moderator evidence; direct REST denied');
  stage='recruitment-notifications';
  const candidateNotices=await notices(candidate);
  assert.equal(candidateNotices.length,3);
  for(const label of ['Under review','Shortlisted','Interview'])assert.equal(candidateNotices.filter(n=>n.message.includes(': '+label+'.')).length,1);
  for(const n of candidateNotices)for(const actor of [employer,other,null])await denied(await call(actor,'/rest/v1/notifications?id=eq.'+n.id));
  stage='application-history';
  const historyPath='/rest/v1/application_status_history?application_id=eq.'+application+'&select=application_id,changed_by,old_status,new_status';
  for(const actor of [candidate,employer,admin]){
   const response=await call(actor,historyPath);assert.equal(response.status,200);const history=await response.json();
   assert.ok(Array.isArray(history)&&history.every(h=>h.application_id===application));
   for(const [from,to,actorId] of [['submitted','reviewing',employer.id],['reviewing','shortlisted',employer.id],['shortlisted','interview',employer.id],['interview','withdrawn',candidate.id]]){
    assert.equal(history.filter(h=>h.old_status===from&&h.new_status===to&&h.changed_by===actorId).length,1,'Missing or duplicate authorized transition: '+to);
   }
   assert.deepEqual(history.map(h=>h.new_status).sort(),['interview','reviewing','shortlisted','submitted','withdrawn'],'Unexpected application history');
  }
  await denied(await call(other,historyPath));await denied(await call(null,historyPath));
  await denied(await call(candidate,'/rest/v1/application_status_history','POST',{application_id:application,changed_by:candidate.id,old_status:'withdrawn',new_status:'hired'}));
  console.log('PASS real participant application status history, unrelated denial and forged history rejection');
  stage='candidate-dashboard';
  const candidateAfter=await readCandidateDashboard(candidate),otherAfter=await readCandidateDashboard(other);
  for(const key of ['applications','withdrawn'])assert.equal(candidateAfter[key]-candidateBefore[key],1,'Candidate dashboard delta: '+key);
  for(const key of ['draft','submitted','reviewing','shortlisted','interview','hired','rejected'])assert.equal(candidateAfter[key],candidateBefore[key],'Unexpected candidate dashboard delta: '+key);
  assert.deepEqual(otherAfter,otherBefore,'Unrelated candidate dashboard changed');
  console.log('PASS real candidate dashboard counts, withdrawal tracking and cross-account isolation');
  stage='employer-analytics';
  const [dashboardAfter,activityAfter,conversionAfter]=await readAnalytics();
  const delta=(after,before,key,expected)=>{assert.ok(Number.isSafeInteger(after[key])&&Number.isSafeInteger(before[key]));assert.equal(after[key]-before[key],expected,'Analytics delta mismatch: '+key);};
  for(const key of ['companies','verified_companies','active_vacancies','applications','withdrawn'])delta(dashboardAfter,dashboardBefore,key,1);
  for(const key of ['pending_vacancies','draft_vacancies','submitted','reviewing','shortlisted','interview','hired','rejected'])delta(dashboardAfter,dashboardBefore,key,0);
  assert.equal(activityAfter.days,30);assert.equal(activityAfter.daily.length,31);
  assert.equal(activityAfter.daily.reduce((sum,d)=>sum+d.events,0),activityAfter.events);
  for(const key of ['submitted','reviewing','shortlisted','interview','withdrawn'])delta(activityAfter,activityBefore,key,1);
  delta(activityAfter,activityBefore,'events',5);
  assert.equal(conversionAfter.days,30);
  for(const key of ['cohort','reviewing','shortlisted','interview','withdrawn'])delta(conversionAfter,conversionBefore,key,1);
  for(const key of ['hired','rejected'])delta(conversionAfter,conversionBefore,key,0);
  console.log('PASS real employer dashboard, activity, conversion analytics and non-employer access denial');
  stage='bounded-read-load';
  // 100 real reads against the populated synthetic journey, five concurrent workers.
  // No hosted traffic, mutations, or production-scale performance claim.
  const scenarios=[
   {name:'public-vacancy',actor:null,path:jobPath+'&select=id,status',expected:r=>r.length===1&&r[0].id===job&&r[0].status==='approved'},
   {name:'candidate-application',actor:candidate,path:appPath+'&select=id,status',expected:r=>r.length===1&&r[0].id===application&&r[0].status==='withdrawn'},
   {name:'employer-application',actor:employer,path:appPath+'&select=id,status',expected:r=>r.length===1&&r[0].id===application&&r[0].status==='withdrawn'},
   {name:'foreign-application-denied',actor:other,path:appPath+'&select=id,status',expected:r=>r.length===0}
  ];
  const samples=Object.fromEntries(scenarios.map(x=>[x.name,[]]));
  const payloadSamples=Object.fromEntries(scenarios.map(x=>[x.name,[]]));
  let cursor=0,failed=false;
  const worker=async()=>{try{for(;;){if(failed)return;const i=cursor++;if(i>=100)return;
   const scenario=scenarios[i%scenarios.length],start=performance.now();
   const response=await call(scenario.actor,scenario.path);
   if(response.status!==200){await response.body?.cancel();throw Error('Bounded load HTTP response');}
   const raw=await response.text(),payloadBytes=Buffer.byteLength(raw,'utf8');
   assert.ok(payloadBytes<=1024,'Projected synthetic response exceeded proposed 1 KiB budget');
   const data=JSON.parse(raw);
   assert.ok(Array.isArray(data)&&scenario.expected(data),'Bounded load authorization or data mismatch');
   assert.ok(data.every(row=>Object.keys(row).sort().join(',')==='id,status'),'Unexpected projected response fields');
   samples[scenario.name].push(performance.now()-start);
   payloadSamples[scenario.name].push(payloadBytes);
  }}catch(error){failed=true;throw error;}};
  // Drain all in-flight requests before the guarded fixture cleanup can start.
  const settled=await Promise.allSettled(Array.from({length:5},worker));
  assert.ok(settled.every(result=>result.status==='fulfilled'),'Bounded concurrent read verification failed');
  for(const [name,times] of Object.entries(samples)){
   assert.equal(times.length,25);times.sort((a,b)=>a-b);
   const p95=times[Math.ceil(times.length*.95)-1],max=times.at(-1);
   assert.equal(payloadSamples[name].length,25);
   console.log('Local read benchmark '+name+' n=25 p95_ms='+Math.round(p95)+' max_ms='+Math.round(max)+' decoded_payload_max_bytes='+Math.max(...payloadSamples[name]));
   assert.ok(p95<=2000&&max<=5000,'Proposed local smoke latency budget exceeded');
  }
  console.log('PASS bounded concurrent local read benchmark: 100 requests, five workers, no data or role mismatches');
  stage='hiring-outcomes';
  for(const outcome of outcomes){
   const {actor,status,id,path}=outcome,record='/rest/v1/applications?id=eq.'+id;
   const before=await readCandidateDashboard(actor);
   const unrelatedBefore=await readCandidateDashboard(candidate);
   await upload(actor,'application-documents',path);
   await rpc(actor,'submit_application_with_cv_verified',{...submission,p_application_id:id},id);
   if(status==='hired'){
    const requestId=randomUUID(),body='Synthetic restricted employer message';
    const sent=await comm(employer,'/communication/application-messages',{applicationId:id,requestId,body});assert.equal(sent.status,201);
    const result=await sent.json();assert.equal(result.message.sender_id,employer.id);assert.equal(result.message.body,body);
    const receipt=await comm(employer,'/communication/application-receipt',{applicationId:id,requestId});assert.equal(receipt.status,200);assert.equal((await receipt.json()).messageId,result.message.id);
    const page=await comm(actor,'/communication/application-thread',{applicationId:id,before:null,limit:25});assert.equal(page.status,200);assert.ok((await page.json()).messages.some(m=>m.id===result.message.id));
    const read=await comm(actor,'/communication/application-read',{applicationId:id,messageIds:[result.message.id]});assert.equal(read.status,200);assert.equal((await read.json()).marked,1);
    console.log('PASS real provider Auth to restricted message recording, receipt, thread and explicit read marker');
    stage='restricted-communication-session-expiry';
    const claims=await verifyCredential(employer.token);
    assert.equal(claims.sub,employer.id);assert.match(claims.session_id,uuid);
    const deniedRequest=randomUUID();
    await db.withExpiredCommunicationSession({id:employer.id,sessionId:claims.session_id,work:async()=>{
     for(const [path,input] of [
      ['/communication/application-thread',{applicationId:id,before:null,limit:25}],
      ['/communication/application-inbox',{before:null,limit:25}],
      ['/communication/application-receipt',{applicationId:id,requestId}],
      ['/communication/application-safety',{applicationId:id,action:'block'}],
      ['/communication/application-messages',{applicationId:id,requestId:deniedRequest,body:'Synthetic expired session write'}]
     ]){
      const response=await comm(employer,path,input);
      assert.ok([401,403,503].includes(response.status),'Expired session admitted to '+path);
      await response.body?.cancel();
     }
    }});
    const restoredReceipt=await comm(employer,'/communication/application-receipt',{applicationId:id,requestId});
    assert.equal(restoredReceipt.status,200);assert.equal((await restoredReceipt.json()).messageId,result.message.id);
    const deniedReceipt=await comm(employer,'/communication/application-receipt',{applicationId:id,requestId:deniedRequest});
    assert.equal(deniedReceipt.status,200);assert.equal((await deniedReceipt.json()).status,'unconfirmed');
    const blockState=await comm(employer,'/communication/application-safety',{applicationId:id,action:'status'});
    assert.equal(blockState.status,200);assert.equal((await blockState.json()).ownBlocked,false);
    console.log('PASS real provider session expiry denies five restricted routes; no message or block recorded; fixture expiry restored');

   }
   for(const step of ['reviewing','shortlisted','interview',status]){
    assert.equal((await row(employer,record,'PATCH',{status:step})).status,step);
    assert.equal((await row(actor,record)).status,step);
   }
   await denied(await call(candidate,record));
   await denied(await call(actor,record,'PATCH',{status:'withdrawn'}));
   assert.equal((await row(actor,record)).status,status);
   const outcomeHistory='/rest/v1/application_status_history?application_id=eq.'+id+'&select=old_status,new_status,changed_by';
   for(const reader of [actor,employer,admin]){
    const history=await call(reader,outcomeHistory);assert.equal(history.status,200);const events=await history.json();
    assert.deepEqual(events.map(e=>e.new_status).sort(),['submitted','reviewing','shortlisted','interview',status].sort());
    for(const [from,to] of [['submitted','reviewing'],['reviewing','shortlisted'],['shortlisted','interview'],['interview',status]])assert.equal(events.filter(e=>e.old_status===from&&e.new_status===to&&e.changed_by===employer.id).length,1,'Outcome history actor or transition mismatch');
   }
   await denied(await call(candidate,outcomeHistory));await denied(await call(null,outcomeHistory));
   const after=await readCandidateDashboard(actor);
   for(const key of ['applications','draft','submitted','reviewing','shortlisted','interview','hired','rejected','withdrawn'])delta(after,before,key,key==='applications'||key===status?1:0);
   assert.deepEqual(await readCandidateDashboard(candidate),unrelatedBefore,'Unrelated candidate outcome counts changed');
   await file(employer,'application-documents',path);
  }
  const submissionAlerts=await submissionNotices(employer);
  assert.equal(submissionAlerts.length,3,'Employer application notification count mismatch');
  assert.equal((await submissionNotices(fixtures['storage-owner'])).length,1);
  assert.deepEqual(await submissionNotices(other),[],'Opted-out candidate received submission confirmation');
  assert.equal((await submissionNotices(candidate)).length,1);
  const hiredNotices=await notices(fixtures['storage-owner']);
  assert.equal(hiredNotices.length,4);
  for(const label of ['Under review','Shortlisted','Interview','Hired'])assert.equal(hiredNotices.filter(n=>n.message.includes(': '+label+'.')).length,1);
  assert.deepEqual(await notices(other),[],'Opted-out candidate received a recruitment notice');
  for(const n of hiredNotices)for(const actor of [candidate,employer,other,null])await denied(await call(actor,'/rest/v1/notifications?id=eq.'+n.id));
  assert.equal((await notices(candidate)).length,3,'Other applicants changed candidate inbox');
  console.log('PASS review-only real recruitment notifications, exact status labels, recipient isolation and opted-out rejection suppression');
  const [outcomeDashboard,outcomeActivity,outcomeConversion]=await readAnalytics();
  delta(outcomeDashboard,dashboardAfter,'applications',2);
  for(const key of ['submitted','reviewing','shortlisted','interview','withdrawn'])delta(outcomeDashboard,dashboardAfter,key,0);
  for(const key of ['submitted','reviewing','shortlisted','interview'])delta(outcomeActivity,activityAfter,key,2);
  delta(outcomeActivity,activityAfter,'events',10);
  delta(outcomeActivity,activityAfter,'withdrawn',0);
  for(const key of ['cohort','reviewing','shortlisted','interview'])delta(outcomeConversion,conversionAfter,key,2);
  delta(outcomeConversion,conversionAfter,'withdrawn',0);
  for(const status of ['hired','rejected']){
   delta(outcomeDashboard,dashboardAfter,status,1);
   delta(outcomeActivity,activityAfter,status,1);
   delta(outcomeConversion,conversionAfter,status,1);
  }
  console.log('PASS real hiring and rejection outcomes, participant history, candidate terminal withdrawal denial and employer analytics');
  stage='vacancy-notification-baseline';
  const vacancyNotices=async actor=>{
   const response=await call(actor,'/rest/v1/notifications?type=eq.vacancy_review&select=id,user_id,title,message,read_at');
   assert.equal(response.status,200);const data=await response.json();
   assert.ok(Array.isArray(data)&&data.every(n=>n.user_id===actor.id&&n.read_at===null));
   return data;
  };
  // Review triggers were installed after initial vacancy approval; no historical backfill.
  const beforeVacancyNotices=await vacancyNotices(employer);
  assert.deepEqual(beforeVacancyNotices,[]);
  for(const actor of [candidate,other])assert.deepEqual(await vacancyNotices(actor),[]);
  stage='vacancy-lifecycle';
  const reopenPath='/rest/v1/rpc/resubmit_closed_vacancy',renewPath='/rest/v1/rpc/renew_expired_vacancy';
  const active=await row(employer,jobPath);
  const resubmit={p_job_id:job,p_expected_updated_at:active.updated_at};
  const renewal={...resubmit,p_new_expires_at:new Date(Date.now()+14*86400000).toISOString()};
  const refused=async response=>assert.ok([400,401,403,404,409].includes(response.status),'Vacancy lifecycle action unexpectedly accepted');
  await refused(await call(employer,reopenPath,'POST',resubmit));
  await refused(await call(employer,renewPath,'POST',renewal));
  assert.equal((await row(null,jobPath)).status,'approved');
  const closed=await row(admin,jobPath,'PATCH',{status:'closed'});
  assert.equal(closed.status,'closed');await denied(await call(null,jobPath));
  assert.equal((await row(candidate,jobPath)).status,'closed','Applicant historical vacancy access lost');
  const closedRequest={p_job_id:job,p_expected_updated_at:closed.updated_at};
  await refused(await call(candidate,reopenPath,'POST',closedRequest));
  await refused(await call(employer,reopenPath,'POST',{...closedRequest,p_expected_updated_at:'2000-01-01T00:00:00Z'}));
  await rpc(employer,'resubmit_closed_vacancy',closedRequest,job);
  let pending=await row(employer,jobPath);assert.equal(pending.status,'pending');await denied(await call(null,jobPath));
  await refused(await call(employer,'/rest/v1/rpc/review_pending_vacancy','POST',{...moderation,p_expected_updated_at:pending.updated_at}));
  await rpc(admin,'review_pending_vacancy',{...moderation,p_expected_updated_at:pending.updated_at},job);
  assert.equal((await row(null,jobPath)).status,'approved');
  // Move only the exact disposable fixture's closing date into the past.
  await db.expireVacancy({job,company,owner:employer.id});
  await denied(await call(null,jobPath));
  const expired=await row(employer,jobPath);
  assert.ok(Date.parse(expired.expires_at)<Date.now());
  const renew={p_job_id:job,p_expected_updated_at:expired.updated_at,p_new_expires_at:renewal.p_new_expires_at};
  await refused(await call(candidate,renewPath,'POST',renew));
  await refused(await call(employer,renewPath,'POST',{...renew,p_new_expires_at:'2000-01-01T00:00:00Z'}));
  await refused(await call(employer,renewPath,'POST',{...renew,p_expected_updated_at:'2000-01-01T00:00:00Z'}));
  await rpc(employer,'renew_expired_vacancy',renew,job);
  pending=await row(employer,jobPath);assert.equal(pending.status,'pending');assert.equal(Date.parse(pending.expires_at),Date.parse(renew.p_new_expires_at));
  await denied(await call(null,jobPath));
  await rpc(admin,'review_pending_vacancy',{...moderation,p_expected_updated_at:pending.updated_at},job);
  assert.equal((await row(null,jobPath)).status,'approved');
  const events=await call(admin,'/rest/v1/job_review_events?job_id=eq.'+job+'&select=action,reviewer_id');
  assert.equal(events.status,200);const reviews=await events.json();
  assert.equal(reviews.filter(e=>e.action==='reopened'&&e.reviewer_id===employer.id).length,2);
  assert.equal(reviews.filter(e=>e.action==='approved'&&e.reviewer_id===admin.id).length,3);
  assert.equal(reviews.filter(e=>e.action==='rejected'&&e.reviewer_id===admin.id).length,1);
  stage='vacancy-notification-delivery';
  const vacancyAlerts=await vacancyNotices(employer);
  assert.equal(vacancyAlerts.length,4);
  assert.equal(vacancyAlerts.filter(n=>n.title==='Vacancy approved').length,2);
  assert.equal(vacancyAlerts.filter(n=>n.title==='Vacancy resubmitted').length,2);
  assert.equal(new Set(vacancyAlerts.map(n=>n.id)).size,4);
  for(const n of vacancyAlerts){
   assert.ok(n.message.startsWith('Synthetic release vacancy: '));
   assert.ok(!n.message.includes(moderation.p_notes));
   for(const actor of [candidate,other,null])await denied(await call(actor,'/rest/v1/notifications?id=eq.'+n.id));
  }
  for(const actor of [candidate,other])assert.deepEqual(await vacancyNotices(actor),[]);
  console.log('PASS review-only vacancy renewal and resubmission notification delivery, exact event counts and recipient isolation');
  console.log('PASS local vacancy closure, expiry, renewal, fresh moderation, public visibility and audit history');

  stage='company-revocation';
  const revokePath='/rest/v1/rpc/revoke_company_verification';
  const revocation={p_company_id:company,p_expected_name:name,p_reason:'Synthetic release revocation'};
  for(const actor of [null,candidate,employer,other])await refused(await call(actor,revokePath,'POST',revocation));
  await refused(await call(admin,revokePath,'POST',{...revocation,p_expected_name:name+' stale'}));
  await refused(await call(admin,revokePath,'POST',{...revocation,p_reason:' '}));
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  assert.equal((await row(null,jobPath)).status,'approved');
  await rpc(admin,'revoke_company_verification',revocation,company);
  assert.equal((await row(employer,companyPath)).verification_status,'unverified');
  assert.equal((await row(employer,jobPath)).status,'closed');
  await denied(await call(null,jobPath));
  assert.equal((await row(candidate,jobPath)).status,'closed');
  assert.equal((await row(candidate,appPath)).status,'withdrawn');
  await refused(await call(admin,revokePath,'POST',revocation));
  const revocationAudit='/rest/v1/company_verification_events?company_id=eq.'+company+'&select=company_id,reviewer_id,action,reason,closed_vacancies';
  const audit=await row(admin,revocationAudit);
  assert.deepEqual(audit,{company_id:company,reviewer_id:admin.id,action:'revoked',reason:revocation.p_reason,closed_vacancies:1});
  for(const actor of [null,candidate,employer,other])await denied(await call(actor,revocationAudit));
  const closureAudit=await call(admin,'/rest/v1/job_review_events?job_id=eq.'+job+'&select=action,reviewer_id,notes');
  assert.equal(closureAudit.status,200);assert.equal((await closureAudit.json()).filter(e=>e.action==='closed'&&e.reviewer_id===admin.id&&e.notes==='Company verification revoked: '+revocation.p_reason).length,1);
  console.log('PASS local company revocation authorization, stale identity denial, atomic vacancy closure, historical application retention and private audit evidence');
  console.log('PASS real populated company verification, vacancy approval, CV application, review, shortlist, interview and withdrawal');
 }catch{console.error('FAIL recruitment acceptance stage '+stage);throw Error('Real recruitment acceptance failed');}
 finally{
  // Only the disposable service role may remove protected fixture objects.
  // Exact random paths and guarded DB row cleanup precede synthetic Auth deletion.
  let clean=true;
  for(const [bucket,path] of [['employer-verification',verificationPath],['employer-verification',rejectedVerificationPath],['application-documents',cvPath],['application-documents',duplicateCvPath],...outcomes.map(o=>['application-documents',o.path])]){
   try{const key=env.PK_LOCAL_SERVICE_ROLE_KEY;const r=await call({token:key},'/storage/v1/object/'+bucket,'DELETE',{prefixes:[path]}, {},key);if(!r.ok)clean=false;
    const after=await call({token:key},'/storage/v1/object/authenticated/'+bucket+'/'+path,'GET',undefined,{},key);
    if(after.status!==404){if(after.status===400){const data=await after.json();if(String(data?.statusCode)!=='404'&&data?.code!=='NoSuchKey'&&data?.error!=='not_found')clean=false;}else clean=false;}}catch{clean=false;}
  }
  await db.cleanupBusiness({company,job,owner:employer.id,candidate:candidate.id,application,request,rejectedRequest,additionalApplications:[{id:duplicateApplication,applicant:candidate.id},...outcomes.map(o=>({id:o.id,applicant:o.actor.id}))]});
  if(!clean)throw Error('Business fixture object cleanup unconfirmed');
  console.log('PASS guarded recruitment fixture cleanup and independent PDF absence verification');
 }
}
// Confirm that tampered synthetic tokens do not confer API privileges.
// Use actual loopback provider-issued tokens and owner-scoped REST roles.
// The fixture-only verifier decodes claims ONLY after Auth accepts the exact
// token. Production must use the existing project-pinned getClaims verifier.
function localCommunicationAuthDependencies(env){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const call=(token,path)=>fetch(acceptanceURL(origin,path),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
 const verifyCredential=async token=>{
  const r=await call(token,'/auth/v1/user');if(r.status!==200)throw Error('Fixture Auth rejected token');
  const u=await r.json(),c=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  if(u.id!==c.sub||u.is_anonymous!==false||u.role!=='authenticated'||!['http://127.0.0.1:54321/auth/v1','http://localhost:54321/auth/v1'].includes(c.iss)||!(c.aud==='authenticated'||Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]==='authenticated'))throw Error('Fixture identity mismatch');
  return c;
 };
 const readRoles=async({credential,ownerId})=>{
  const r=await call(credential,'/rest/v1/user_roles?select=user_id,role&user_id=eq.'+ownerId+'&limit=5');
  assert.equal(r.status,200);const rows=await r.json();assert.ok(Array.isArray(rows)&&rows.every(x=>x.user_id===ownerId));
  return {ownerId,roles:rows.map(x=>x.role)};
 };
 return {verifyCredential,readRoles};
}
async function verifyCommunicationAuthContext(env,fixtures){
 const {createCommunicationAuthContext}=await import('../server/proposals/communication-auth-context.mjs');
 const {verifyCredential,readRoles}=localCommunicationAuthDependencies(env);
 const context=createCommunicationAuthContext({enabled:true,verifyCredential,readRoles});
 for(const role of ['candidate','employer','admin']){
  const identity=fixtures[role],s=await context(identity.token);
  assert.equal(s.ownerId,identity.id);assert.equal(s.role,role);assert.equal(s.verified,true);assert.equal(s.anonymous,false);
  assert.match(s.sessionId,uuid);
 }
 const parts=fixtures.candidate.token.split('.'),claims=JSON.parse(Buffer.from(parts[1],'base64url'));
 const altered=[parts[0],Buffer.from(JSON.stringify({...claims,sub:fixtures.admin.id})).toString('base64url'),parts[2]].join('.');
 await assert.rejects(()=>context(altered));await assert.rejects(()=>context('invalid.synthetic.token'));
 await assert.rejects(()=>createCommunicationAuthContext({enabled:true,verifyCredential,readRoles:async scope=>({ownerId:scope.ownerId,roles:['candidate','employer']})})(fixtures.candidate.token));
 await assert.rejects(()=>createCommunicationAuthContext({enabled:true,verifyCredential,readRoles:async()=>({ownerId:fixtures.employer.id,roles:['candidate']})})(fixtures.candidate.token));
 console.log('PASS communication Auth context: real local provider tokens, scoped role lookup, tampered credential and ambiguous role denial');
}
async function verifyCredentialBoundaries(env,fixtures){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const {candidate,employer,admin}=fixtures;
 const parts=candidate.token.split('.');assert.equal(parts.length,3);
 const claims=JSON.parse(Buffer.from(parts[1],'base64url'));
 assert.equal(claims.sub,candidate.id);assert.equal(claims.role,'authenticated');
 const altered=[parts[0],Buffer.from(JSON.stringify({...claims,role:'service_role'})).toString('base64url'),parts[2]].join('.');
 const changedSubject=[parts[0],Buffer.from(JSON.stringify({...claims,sub:admin.id})).toString('base64url'),parts[2]].join('.');
 const call=(token,path,body)=>fetch(acceptanceURL(origin,path),{method:body?'POST':'GET',headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
 const protectedPath='/rest/v1/rpc/admin_control_overview';
 for(const token of [altered,changedSubject,'invalid.synthetic.token']){
  const r=await call(token,protectedPath,{});
  assert.ok([401,403].includes(r.status),'Invalid token admitted or unexpected response');
 }
 for(const token of [null,candidate.token,employer.token]){
  const r=await call(token,protectedPath,{});
  assert.ok([401,403,404].includes(r.status),'Ordinary role admitted to admin RPC');
 }
 const legitimate=await call(admin.token,protectedPath,{});
 assert.equal(legitimate.status,200,'Positive admin control failed');
 console.log('PASS invalid signature, changed subject, role tampering and non-admin RPC denial');
}
// Real populated notification inbox and preferences, using only disposable identities.
async function verifyNotificationPrivacy(env,fixtures){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const {admin,candidate,employer}=fixtures,other=fixtures['storage-other'],id=randomUUID();
 const service={token:env.PK_LOCAL_SERVICE_ROLE_KEY};assert.ok(service.token&&service.token!==env.PK_TEST_PUBLISHABLE_KEY);
 const prefs='/rest/v1/notification_preferences?user_id=eq.'+candidate.id,notice='/rest/v1/notifications?id=eq.'+id;
 const call=(actor,path,method='GET',body)=>fetch(acceptanceURL(origin,path),{method,headers:{apikey:actor===service?service.token:env.PK_TEST_PUBLISHABLE_KEY,...(actor?{Authorization:'Bearer '+actor.token}:{}),Prefer:'return=representation',...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
 const one=async(actor,path,method='GET',body)=>{const r=await call(actor,path,method,body);assert.ok(r.ok,'Notification request failed '+r.status);const rows=await r.json();assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one notification fixture row');return rows[0];};
 const denied=async r=>{if(r.status===200){assert.deepEqual(await r.json(),[]);}else assert.ok([401,403,404].includes(r.status),'Unexpected notification denial');};
 let stage='preferences';
 try{
  const initial=await one(candidate,prefs);assert.equal(initial.user_id,candidate.id);
  const change={email_enabled:false,push_enabled:false,in_app_enabled:true};
  const updated=await one(candidate,prefs,'PATCH',change);assert.ok(Object.entries(change).every(([k,v])=>updated[k]===v));
  for(const actor of [employer,other,null])await denied(await call(actor,prefs));
  await denied(await call(other,prefs,'PATCH',{email_enabled:true}));
  assert.equal((await one(candidate,prefs)).email_enabled,false);
  // Verify preference ownership, opt-out persistence and cross-account deletion denial.
  const otherPrefs='/rest/v1/notification_preferences?user_id=eq.'+other.id;
  const otherBefore=await one(other,otherPrefs);
  await denied(await call(candidate,prefs,'PATCH',{user_id:other.id}));
  await denied(await call(candidate,otherPrefs,'DELETE'));
  assert.deepEqual(await one(other,otherPrefs),otherBefore);
  assert.equal((await one(candidate,prefs)).user_id,candidate.id,'notification preference ownership reassignment');
  assert.equal((await one(candidate,prefs,'PATCH',{in_app_enabled:false})).in_app_enabled,false);
  assert.equal((await one(candidate,prefs)).in_app_enabled,false);
  assert.equal((await one(candidate,prefs,'PATCH',{in_app_enabled:true})).in_app_enabled,true);
  stage='inbox';
  const payload={id,user_id:candidate.id,title:'Synthetic release notice',message:'Disposable notification privacy check',type:'acceptance'};
  // Recovered ACL grants authenticated SELECT and column-level read_at update, not INSERT/DELETE, even for admin role.
  await denied(await call(admin,'/rest/v1/notifications','POST',payload));
  const created=await one(service,'/rest/v1/notifications','POST',payload);
  assert.equal(created.id,id);assert.equal(created.user_id,candidate.id);assert.equal(created.read_at,null);
  assert.equal((await one(candidate,notice)).id,id);
  for(const actor of [employer,other,null])await denied(await call(actor,notice));
  await denied(await call(other,notice,'PATCH',{read_at:new Date().toISOString()}));
  assert.equal((await one(candidate,notice)).read_at,null);
  await denied(await call(candidate,'/rest/v1/notifications','POST',{user_id:other.id,title:'Unauthorized synthetic notice',message:'Must be denied',type:'acceptance'}));
  stage='mark-read';
  await denied(await call(candidate,notice,'PATCH',{message:'Forbidden synthetic overwrite'}));
  assert.equal((await one(candidate,notice)).message,payload.message);
  await denied(await call(candidate,notice,'PATCH',{user_id:other.id}));
  await denied(await call(candidate,notice,'DELETE'));
  await denied(await call(admin,notice,'DELETE'));
  await denied(await call(other,notice,'DELETE'));
  const retained=await one(candidate,notice);
  assert.equal(retained.id,id);assert.equal(retained.user_id,candidate.id);
  assert.equal(retained.message,payload.message);assert.equal(retained.read_at,null);
  await denied(await call(other,notice));
  const read=await one(candidate,notice,'PATCH',{read_at:new Date().toISOString()});
  assert.ok(Number.isFinite(Date.parse(read.read_at)));assert.equal((await one(candidate,notice)).read_at,read.read_at);
  console.log('PASS real notification preference persistence, inbox ownership, preference isolation and opt-out persistence, recipient reassignment and deletion denial, admin direct insert denial, content immutability and read-state update');
 }catch{console.error('FAIL notification acceptance stage '+stage);throw Error('Notification acceptance failed');}
 finally{
  const r=await call(service,notice,'DELETE');assert.ok(r.ok,'Synthetic notification cleanup failed');
  const after=await call(service,notice);assert.equal(after.status,200);assert.deepEqual(await after.json(),[],'Synthetic notification cleanup unconfirmed');
 }
}
async function main(){
 assert.equal(process.argv[2],'--run-disposable-ci');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/develop/build-006-authentication');
 const s=JSON.parse(readFileSync(process.argv[3],'utf8'));
 const api=new URL(s.API_URL),db=new URL(s.DB_URL);
 assert.ok(['localhost','127.0.0.1'].includes(api.hostname)&&api.protocol==='http:'&&api.port==='54321'&&api.pathname==='/'&&!api.username&&!api.password&&!api.search&&!api.hash);
 assert.ok(['localhost','127.0.0.1'].includes(db.hostname)&&db.protocol==='postgresql:'&&db.port==='54322'&&db.username==='postgres'&&db.pathname==='/postgres'&&!db.search&&!db.hash);
 const env={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_LOCAL_PROVISION_OPT_IN:'fresh-synthetic-accounts-only',PK_LOCAL_DB_OPT_IN:'reviewed-local-schema-only',PK_LOCAL_RUN_OPT_IN:'run-admin-and-storage-acceptance',PK_TEST_PUBLISHABLE_KEY:s.ANON_KEY,PK_LOCAL_SERVICE_ROLE_KEY:s.SERVICE_ROLE_KEY,PK_LOCAL_DB_MARKER:process.env.PK_LOCAL_DB_MARKER};
 const dbAdapter=database(env);
 const adapter=createLocalSupabaseAuthAdapter({env,createClient:nativeAuthClient(env),database:dbAdapter});
 const browserWork=process.env.PK_LOCAL_BROWSER_OPT_IN==='real-disposable-browser-only'?async identity=>{
  const browserEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
  // Preserve the desktop empty-inbox baseline. Seed only the mobile disposable
  // candidate/employer browser, and delete exact fixture IDs even on failure.
  for(const viewport of ['1440,900','390,844']){
   const populated=viewport==='390,844'&&['candidate','employer'].includes(identity.role);
   if(!populated){await runAuthenticatedBrowser({env:browserEnv,identity,viewport});continue;}
   assert.equal(acceptanceOrigin(env).origin,'http://127.0.0.1:54321');
   assert.match(identity.id,uuid);assert.match(identity.email,emails);
   const key=env.PK_LOCAL_SERVICE_ROLE_KEY,origin=acceptanceOrigin(env);
   assert.equal(JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role,'service_role');
   const rows=Array.from({length:3},(_,i)=>({id:randomUUID(),user_id:identity.id,title:'Synthetic browser notice '+(i+1),message:'Disposable browser acceptance only',type:'acceptance'}));
   const path='/rest/v1/notifications?user_id=eq.'+identity.id+'&id=in.('+rows.map(r=>r.id).join(',')+')';
   const call=(target,method,body)=>fetch(acceptanceURL(origin,target),{method,headers:{apikey:key,Authorization:'Bearer '+key,Prefer:'return=representation',...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
   // The employer browser creates one marked company through authenticated UI.
   // The service key never enters the browser; cleanup is owner + exact name scoped.
   const companyName='Synthetic browser company '+identity.id;
   const companyPath='/rest/v1/companies?'+new URLSearchParams({owner_id:'eq.'+identity.id,name:'eq.'+companyName}).toString();
   if(identity.role==='employer'){
    const baseline=await call('/rest/v1/companies?owner_id=eq.'+identity.id,'GET');assert.ok(baseline.ok);assert.deepEqual(await baseline.json(),[],'Employer browser fixture must start without companies');
   }
   try{
    const inserted=await call('/rest/v1/notifications','POST',rows);assert.ok(inserted.ok,'Browser notification fixture insert failed');
    const records=await inserted.json();assert.equal(records.length,3);assert.ok(records.every(record=>rows.some(row=>row.id===record.id&&row.user_id===record.user_id)&&record.read_at===null));
    await runAuthenticatedBrowser({env:browserEnv,identity,viewport,populated:true});
    const result=await call(path,'GET');assert.ok(result.ok);const read=await result.json();assert.equal(read.length,3);assert.ok(read.every(record=>record.user_id===identity.id&&Number.isFinite(Date.parse(record.read_at))));
    console.log('PASS browser-created read state confirmed by disposable fixture verification');
    if(identity.role==='employer'){
     const result=await call(companyPath,'GET');assert.ok(result.ok);const companies=await result.json();assert.equal(companies.length,1);
     const company=companies[0];assert.match(company.id,uuid);assert.equal(company.owner_id,identity.id);assert.equal(company.name,companyName);assert.equal(company.description,'Disposable employer profile updated');assert.equal(company.industry,'Engineering');assert.equal(company.address,'Phnom Penh');assert.equal(company.website,'https://example.invalid');
     console.log('PASS browser-created employer company and edited fields independently confirmed');
     const verification=await call('/rest/v1/employer_verifications?company_id=eq.'+company.id+'&employer_id=eq.'+identity.id,'GET');
     assert.ok(verification.ok);const requests=await verification.json();assert.equal(requests.length,1);
     const request=requests[0];assert.match(request.id,uuid);assert.equal(request.status,'pending');assert.equal(request.company_id,company.id);assert.equal(request.employer_id,identity.id);
     const pdfPath=identity.id+'/'+company.id+'/'+request.id+'.pdf';assert.equal(request.document_path,pdfPath);
     const pdf=await call('/storage/v1/object/authenticated/employer-verification/'+pdfPath,'GET');assert.equal(pdf.status,200);
     const bytes=Buffer.from(await pdf.arrayBuffer());assert.ok(bytes.length<=10485760&&bytes.toString('utf8').startsWith('%PDF-1.4')&&bytes.toString('utf8').includes('Synthetic acceptance only'));
     const publicRead=await fetch(acceptanceURL(origin,'/storage/v1/object/public/employer-verification/'+pdfPath),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
     assert.ok([400,401,403,404].includes(publicRead.status),'Confidential verification PDF publicly accessible');
     // Also probe the private authenticated route without a user session.
     const anonymousPrivateRead=await fetch(acceptanceURL(origin,'/storage/v1/object/authenticated/employer-verification/'+pdfPath),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
     assert.ok([400,401,403,404].includes(anonymousPrivateRead.status),'Anonymous caller accessed confidential verification PDF through authenticated route');
     console.log('PASS anonymous private verification document access denied');
     // The authenticated browser created a real pending record. Independently
     // verify that the anonymous API cannot enumerate the confidential request.
     const anonymousRequest=await fetch(acceptanceURL(origin,'/rest/v1/employer_verifications?id=eq.'+request.id+'&select=id,document_path'),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
     if(anonymousRequest.status===200)assert.deepEqual(await anonymousRequest.json(),[],'Anonymous verification metadata exposed');
     else assert.ok([401,403].includes(anonymousRequest.status),'Unexpected anonymous verification response');
     console.log('PASS anonymous browser-created verification metadata denied');
     // A private object must also be absent from anonymous folder enumeration.
     const anonymousListing=await fetch(acceptanceURL(origin,'/storage/v1/object/list/employer-verification'),{method:'POST',headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({prefix:identity.id+'/'+company.id,limit:10,offset:0}),redirect:'error',signal:AbortSignal.timeout(20000)});
     if(anonymousListing.status===200)assert.deepEqual(await anonymousListing.json(),[],'Anonymous verification folder listing exposed');
     else assert.ok([400,401,403,404].includes(anonymousListing.status),'Unexpected anonymous verification listing response');
     console.log('PASS anonymous verification folder enumeration denied');
     console.log('PASS browser-created pending verification, private PDF and duplicate suppression independently confirmed');
    }
   }finally{
    try{
     if(identity.role==='employer'){
      const result=await call(companyPath,'GET');assert.ok(result.ok);const companies=await result.json();assert.ok(companies.length<=1&&companies.every(c=>uuid.test(c.id)&&c.owner_id===identity.id&&c.name===companyName),'Unexpected browser company cleanup scope');
      if(companies.length){
       const company=companies[0],prefix=identity.id+'/'+company.id;
       // Enumerate only the fresh synthetic company's exact folder, including
       // any orphan left by an interrupted upload; do not delete arbitrary files.
       const list=async()=>{const response=await call('/storage/v1/object/list/employer-verification','POST',{prefix,limit:10,offset:0});assert.ok(response.ok,'Browser verification listing failed');const objects=await response.json();assert.ok(Array.isArray(objects)&&objects.length<10&&objects.every(o=>typeof o.name==='string'&&uuid.test(o.name.slice(0,-4))&&o.name.endsWith('.pdf')),'Unexpected browser verification objects');return objects;};
       const objects=await list();
       if(objects.length){const deleted=await call('/storage/v1/object/employer-verification','DELETE',{prefixes:objects.map(o=>prefix+'/'+o.name)});assert.ok(deleted.ok,'Browser verification file cleanup failed');}
       assert.deepEqual(await list(),[],'Browser verification file cleanup unconfirmed');
       await dbAdapter.cleanupBrowserVerification({company:company.id,owner:identity.id});
       const removed=await call(companyPath+'&id=eq.'+company.id,'DELETE');assert.ok(removed.ok,'Browser company cleanup failed');
      }
      const remaining=await call(companyPath,'GET');assert.ok(remaining.ok);assert.deepEqual(await remaining.json(),[],'Browser company cleanup unconfirmed');
     }
    }finally{
     const removed=await call(path,'DELETE');assert.ok(removed.ok,'Browser notification cleanup failed');
     const remaining=await call(path,'GET');assert.ok(remaining.ok);assert.deepEqual(await remaining.json(),[],'Browser notification cleanup unconfirmed');
    }
   }
  }
 }:undefined;
 if(browserWork)env.PK_LOCAL_BROWSER_OPT_IN='real-disposable-browser-only';
 await withLocalFixtures({env,adapter,browserWork,work:async fixtures=>{console.log('PASS five synthetic identities, login and exact role verification');await runFixtureHarnesses({env,fixtures});await verifyCredentialBoundaries(env,fixtures);await verifyCommunicationAuthContext(env,fixtures);await verifyPopulatedProfiles(env,fixtures);await verifyRecruitment(env,fixtures,dbAdapter);await verifyNotificationPrivacy(env,fixtures);}});
 console.log('PASS real local Auth, administrator REST, private CV Storage and synthetic cleanup');
}
try{await main();}catch{console.error('Disposable integrated acceptance failed; credentials and raw responses withheld.');process.exitCode=1;}
 AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic employer missing'; END IF; UPDATE auth.sessions SET not_after="+expired+" WHERE "+match+" AND not_after IS NULL; IF NOT FOUND THEN RAISE EXCEPTION 'Expected fresh synthetic session'; END IF;");
   try{return await work();}
   finally{
    sql("UPDATE auth.sessions SET not_after=NULL WHERE "+match+" AND not_after="+expired+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic session restoration unconfirmed'; END IF;");
   }
  },
  async saturateSyntheticMessageQuota({id}){
   assert.ok(verified);assert.match(id,uuid);
   const u="'"+id+"'::uuid";
   sql("PERFORM 1 FROM auth.users WHERE id="+u+" AND email ~ '^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic quota identity missing'; END IF; "+
   "UPDATE private.application_message_quota SET day_bucket=floor(extract(epoch from statement_timestamp())/86400)::bigint,day_count=100 WHERE sender_id="+u+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic quota missing'; END IF;");
  },
  async assignRole({id,email,role}){
   assert.ok(verified);assert.match(id,uuid);assert.match(email,emails);
   assert.equal(role,email.includes('admin-test-admin-')?'admin':email.includes('admin-test-employer-')?'employer':'candidate');
   const u="'"+id+"'::uuid",e="'"+email+"'",r="'"+role+"'";
   sql("PERFORM 1 FROM auth.users WHERE id="+u+" AND email="+e+" AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic identity missing'; END IF; "+
   "PERFORM 1 FROM public.user_roles WHERE user_id="+u+" FOR UPDATE; IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id="+u+" AND role NOT IN ('candidate','employer')) THEN RAISE EXCEPTION 'Protected role'; END IF; "+
   "DELETE FROM public.user_roles WHERE user_id="+u+" AND role IN ('candidate','employer') AND role<>"+r+"; INSERT INTO public.user_roles(user_id,role) VALUES("+u+","+r+") ON CONFLICT(user_id,role) DO NOTHING; "+
   "IF (SELECT count(*) FROM public.user_roles WHERE user_id="+u+")<>1 OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id="+u+" AND role="+r+") THEN RAISE EXCEPTION 'Role assignment failed'; END IF;");
  }
 };
}
// Real provider, populated profile checks. Only designated fixture users are touched.
async function verifyPopulatedProfiles(env,fixtures){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_RUN_OPT_IN,'run-admin-and-storage-acceptance');
 const owner=fixtures.candidate,other=fixtures['storage-other'];
 assert.match(owner.id,uuid);assert.match(other.id,uuid);assert.notEqual(owner.id,other.id);
 assert.notEqual(owner.token,other.token);
 const path='/rest/v1/profiles?id=eq.'+owner.id+'&select=id,full_name,location,skills';
 const request=(token,url,method='GET',body)=>fetch(acceptanceURL(origin,url),{method,headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json',Prefer:'return=representation'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
 for(const [kind,fixture] of [['candidate',owner],['storage-other',other]]){
  const res=await request(fixture.token,'/auth/v1/user');
  assert.equal(res.status,200);
  const u=await res.json();
  assert.ok(u.id===fixture.id&&u.is_anonymous===false&&emails.test(u.email)&&(kind==='candidate'?u.email.startsWith('pkaajobs-admin-test-candidate-'):u.email.startsWith('pkaajobs-storage-test-storage-other-')),'Synthetic profile identity mismatch');
 }
 const fields={full_name:'Synthetic release candidate',location:'Phnom Penh',skills:'Synthetic engineering skills'};
 async function own(expected){
  const res=await request(owner.token,path);assert.equal(res.status,200);
  const rows=await res.json();assert.ok(Array.isArray(rows)&&rows.length===1&&rows[0].id===owner.id,'Owner profile row missing');
  if(expected)assert.ok(Object.entries(expected).every(([k,v])=>rows[0][k]===v),'Profile data mismatch');
 }
 async function denied(res){if(res.status===200){const rows=await res.json();assert.ok(Array.isArray(rows)&&rows.length===0,'Foreign profile row exposed');}else assert.ok([401,403].includes(res.status),'Unexpected denial response');}
 await own();
 const update=await request(owner.token,path,'PATCH',fields);
 assert.equal(update.status,200);
 const rows=await update.json();assert.ok(Array.isArray(rows)&&rows.length===1&&rows[0].id===owner.id,'Profile save not confirmed');
 await own(fields);
 await denied(await request(other.token,path));
 await denied(await request(other.token,path,'PATCH',{full_name:'Unauthorized synthetic overwrite'}));
 await denied(await request(null,path));
 await own(fields);
 console.log('PASS populated candidate profile HTTP save/read, cross-account and anonymous denial');
}
// Actual Auth tokens and Storage bytes; no production or persistent fixture data.
async function verifyRecruitment(env,fixtures,db){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const {admin,candidate,employer}=fixtures,other=fixtures['storage-other'];
 for(const f of [admin,candidate,employer,other])assert.match(f.id,uuid);
 const company=randomUUID(),job=randomUUID(),application=randomUUID(),request=randomUUID(),name='Synthetic release employer';
 const verificationPath=employer.id+'/'+company+'/'+request+'.pdf',cvPath=candidate.id+'/'+application+'/cv.pdf';
 const rejectedRequest=randomUUID(),rejectedVerificationPath=employer.id+'/'+company+'/'+rejectedRequest+'.pdf';
 const duplicateApplication=randomUUID(),duplicateCvPath=candidate.id+'/'+duplicateApplication+'/cv.pdf';
 const outcomes=[{actor:fixtures['storage-owner'],status:'hired',id:randomUUID()},{actor:other,status:'rejected',id:randomUUID()}].map(o=>({...o,path:o.actor.id+'/'+o.id+'/cv.pdf'}));
 for(const o of outcomes)assert.match(o.actor.id,uuid);
 const stream='BT /F1 12 Tf 20 50 Td (Synthetic release test) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
 let pdf='%PDF-1.4\n';const offsets=[0];for(const [i,o] of objects.entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n';}const xref=pdf.length;pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 const bytes=Buffer.from(pdf,'ascii');
 const call=(actor,path,method='GET',body,extra={},key=env.PK_TEST_PUBLISHABLE_KEY)=>fetch(acceptanceURL(origin,path),{method,headers:{apikey:key,...(actor?{Authorization:'Bearer '+actor.token}:{}),...(body!==undefined?{'Content-Type':'application/json',Prefer:'return=representation'}:{}),...extra},body:body===undefined?undefined:Buffer.isBuffer(body)?body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
 const row=async(actor,path,method='GET',body)=>{const r=await call(actor,path,method,body);assert.ok(r.ok,'Business REST request failed: '+r.status);const v=await r.json();assert.ok(Array.isArray(v)&&v.length===1,'Expected exactly one synthetic row');return v[0];};
 const rpc=async(actor,fn,body,expected)=>{const r=await call(actor,'/rest/v1/rpc/'+fn,'POST',body);assert.equal(r.status,200);assert.equal(await r.json(),expected);};
 const denied=async r=>{if(r.status===200){const rows=await r.json();assert.deepEqual(rows,[],'Unauthorized row access');}else assert.ok([401,403,404].includes(r.status),'Unexpected denied response');};
 const file=async(actor,bucket,path)=>{const r=await call(actor,'/storage/v1/object/authenticated/'+bucket+'/'+path);assert.equal(r.status,200);assert.ok(Buffer.from(await r.arrayBuffer()).equals(bytes),'Fixture PDF byte mismatch');};
 const upload=async(actor,bucket,path)=>assert.ok((await call(actor,'/storage/v1/object/'+bucket+'/'+path,'POST',bytes,{'Content-Type':'application/pdf','x-upsert':'false'})).ok,'Fixture PDF upload failed');
 const companyPath='/rest/v1/companies?id=eq.'+company,jobPath='/rest/v1/jobs?id=eq.'+job,appPath='/rest/v1/applications?id=eq.'+application;
 const analyticsPaths=['my_employer_dashboard','my_employer_recruitment_activity','my_employer_recruitment_conversion'].map(n=>'/rest/v1/rpc/'+n);
 const readAnalytics=async()=>{const results=[];for(const path of analyticsPaths){const response=await call(employer,path,'POST',{});assert.equal(response.status,200,'Employer analytics unavailable');const result=await response.json();assert.ok(result&&typeof result==='object'&&!Array.isArray(result));results.push(result);}return results;};
 let stage='analytics-baseline';
 try{
  for(const path of analyticsPaths)for(const actor of [null,candidate,other,admin])await denied(await call(actor,path,'POST',{}));
  const [dashboardBefore,activityBefore,conversionBefore]=await readAnalytics();
  stage='candidate-dashboard-baseline';
  const candidateDashboardPath='/rest/v1/rpc/my_candidate_dashboard';
  const readCandidateDashboard=async actor=>{const response=await call(actor,candidateDashboardPath,'POST',{});assert.equal(response.status,200);const data=await response.json();assert.ok(data&&typeof data==='object'&&!Array.isArray(data));const keys=['draft','submitted','reviewing','shortlisted','interview','hired','rejected','withdrawn'];for(const key of ['applications',...keys])assert.ok(Number.isSafeInteger(data[key])&&data[key]>=0);assert.equal(keys.reduce((sum,key)=>sum+data[key],0),data.applications);return data;};
  for(const actor of [null,employer,admin])await denied(await call(actor,candidateDashboardPath,'POST',{}));
  const candidateBefore=await readCandidateDashboard(candidate),otherBefore=await readCandidateDashboard(other);

  stage='company';
  assert.equal((await row(employer,'/rest/v1/companies','POST',{id:company,owner_id:employer.id,name})).id,company);
  await denied(await call(other,companyPath));
  stage='verification-rejection';
  const rejectedPath='/rest/v1/employer_verifications?id=eq.'+rejectedRequest;
  const reviewPath='/rest/v1/rpc/review_employer_verification';
  await upload(employer,'employer-verification',rejectedVerificationPath);
  assert.equal((await row(employer,'/rest/v1/employer_verifications','POST',{id:rejectedRequest,company_id:company,employer_id:employer.id,document_path:rejectedVerificationPath})).status,'pending');
  for(const actor of [candidate,other,null])await denied(await call(actor,rejectedPath));
  await denied(await call(employer,companyPath,'PATCH',{name:name+' unauthorized change'}));
  assert.equal((await row(employer,companyPath)).name,name);
  const rejection={p_request_id:rejectedRequest,p_decision:'rejected',p_notes:'Synthetic incomplete registration'};
  const blank=await call(admin,reviewPath,'POST',{...rejection,p_notes:' '});assert.equal(blank.status,400,'Blank rejection reason admitted');
  assert.equal((await row(admin,rejectedPath)).status,'pending');
  await denied(await call(employer,reviewPath,'POST',rejection));
  await rpc(admin,'review_employer_verification',rejection,rejectedRequest);
  const rejected=await row(employer,rejectedPath);assert.equal(rejected.status,'rejected');assert.equal(rejected.reviewed_by,admin.id);assert.equal(rejected.notes,rejection.p_notes);
  assert.equal((await row(employer,companyPath)).verification_status,'rejected');
  const replay=await call(admin,reviewPath,'POST',{...rejection,p_decision:'approved'});assert.equal(replay.status,400,'Completed verification reopened unexpectedly');
  assert.equal((await row(admin,rejectedPath)).status,'rejected');
  console.log('PASS real company verification rejection, required reason, protected identity, recipient privacy and review replay denial');
  stage='verification';await upload(employer,'employer-verification',verificationPath);await file(employer,'employer-verification',verificationPath);await file(admin,'employer-verification',verificationPath);
  assert.ok([400,401,403,404].includes((await call(candidate,'/storage/v1/object/authenticated/employer-verification/'+verificationPath)).status),'Verification document exposed');
  assert.equal((await row(employer,'/rest/v1/employer_verifications','POST',{id:request,company_id:company,employer_id:employer.id,document_path:verificationPath})).id,request);
  // Check the persisted pending request as well as the document before review.
  for(const actor of [null,candidate,other]){
   await denied(await call(actor,'/rest/v1/employer_verifications?id=eq.'+request));
   assert.ok([400,401,403,404].includes((await call(actor,'/storage/v1/object/authenticated/employer-verification/'+verificationPath)).status),'Pending verification PDF exposed to unrelated caller');
  }
  console.log('PASS pending verification metadata and PDF denied to anonymous and unrelated candidate accounts');
  stage='verification-folder-isolation';
  for(const actor of [null,candidate,other]){
   stage='verification-folder-isolation-'+(actor===null?'anonymous':actor===candidate?'candidate':'unrelated-candidate');
   const listing=await call(actor,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
   if(listing.status===200)assert.deepEqual(await listing.json(),[],'Unauthorized verification folder enumeration');
   else assert.ok([400,401,403,404].includes(listing.status),'Unexpected verification listing response');
  }
  stage='verification-folder-isolation-owner-http';
  const ownerListing=await call(employer,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
  assert.equal(ownerListing.status,200);
  stage='verification-folder-isolation-owner-content';
  const visible=await ownerListing.json();assert.ok(Array.isArray(visible)&&visible.some(o=>o.name===request+'.pdf'),'Owner cannot enumerate own verification document');
  console.log('PASS verification folder isolation with positive owner control');
  stage='pending-verification-record-baseline';
  const pendingBefore=await row(admin,'/rest/v1/employer_verifications?id=eq.'+request);
  stage='pending-verification-altered-fixture';
  const pendingAltered=Buffer.from(pdf.replace('Synthetic release test','Unauthorized mutation!'),'ascii');
  assert.ok(!pendingAltered.equals(bytes));
  for(const actor of [null,candidate,other,employer]){
   const actorKind=actor===null?'anonymous':actor===candidate?'candidate':actor===other?'unrelated':'owner';
   stage='pending-verification-replacement-denial-'+actorKind;
   const replacement=await call(actor,'/storage/v1/object/employer-verification/'+verificationPath,'PUT',pendingAltered,{'Content-Type':'application/pdf','x-upsert':'true'});
   assert.ok([400,401,403,404,409].includes(replacement.status),'Pending verification PDF replacement admitted');
   stage='pending-verification-bytes-after-replacement-'+actorKind;
   await file(admin,'employer-verification',verificationPath);
   stage='pending-verification-deletion-denial-'+actorKind;
   const deletion=await call(actor,'/storage/v1/object/employer-verification','DELETE',{prefixes:[verificationPath]});
   if(deletion.ok)assert.deepEqual(await deletion.json(),[],'Pending verification PDF deletion admitted');
   else assert.ok([400,401,403,404].includes(deletion.status),'Unexpected pending verification deletion response');
   stage='pending-verification-bytes-after-deletion-'+actorKind;
   await file(admin,'employer-verification',verificationPath);
   stage='pending-verification-metadata-integrity-'+actorKind;
   assert.deepEqual(await row(admin,'/rest/v1/employer_verifications?id=eq.'+request),pendingBefore);
  }
  stage='pending-verification-owner-read-after-mutation-attempts';
  await file(employer,'employer-verification',verificationPath);
  console.log('PASS pending verification evidence mutation denial and persisted review integrity');

  // A new pending request does not change the last reviewed company status.
  // Verify the exact baseline and retain the complete company and request records.
  stage='verification-resubmission-baseline';
  const beforeUnauthorizedCompany=await row(employer,companyPath);
  const beforeUnauthorizedRequest=await row(admin,'/rest/v1/employer_verifications?id=eq.'+request);
  assert.equal(beforeUnauthorizedCompany.verification_status,'rejected');
  assert.equal(beforeUnauthorizedRequest.status,'pending');
  stage='verification-approval-authorization';
  const review={p_request_id:request,p_decision:'approved',p_notes:'Synthetic release review'};
  await denied(await call(employer,'/rest/v1/rpc/review_employer_verification','POST',review));
  // Unauthorized callers must not be able to approve or reject a pending request.
  for(const actor of [null,candidate,other]){
   for(const decision of ['approved','rejected']){
    stage='verification-review-denial-'+(actor===null?'anonymous':actor===candidate?'candidate':'unrelated')+'-'+decision;
    await denied(await call(actor,reviewPath,'POST',{...review,p_decision:decision}));
   }
  }
  stage='verification-pending-record-integrity';
  assert.deepEqual(await row(admin,'/rest/v1/employer_verifications?id=eq.'+request),beforeUnauthorizedRequest,'Unauthorized review changed pending request');
  stage='verification-pending-company-integrity';
  assert.deepEqual(await row(employer,companyPath),beforeUnauthorizedCompany,'Unauthorized review changed company record');
  console.log('PASS unauthorized verification decisions denied and pending state preserved');
  await rpc(admin,'review_employer_verification',review,request);
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  assert.equal((await row(employer,rejectedPath)).status,'rejected');
  await denied(await call(employer,companyPath,'PATCH',{name:name+' unauthorized verified change'}));
  assert.equal((await row(employer,companyPath)).name,name);
  const approved=await row(employer,'/rest/v1/employer_verifications?id=eq.'+request);
  assert.equal(approved.status,'approved');assert.equal(approved.reviewed_by,admin.id);assert.equal(approved.notes,review.p_notes);
  // Completed approvals must not be reopened or silently overwritten by a retry.
  for(const decision of ['approved','rejected']){
   const retry=await call(admin,reviewPath,'POST',{...review,p_decision:decision,p_notes:'Synthetic replay must not overwrite review'});
   assert.equal(retry.status,400,'Completed approval replay admitted');
  }
  const unchangedApproval=await row(admin,'/rest/v1/employer_verifications?id=eq.'+request);
  assert.equal(unchangedApproval.status,approved.status);assert.equal(unchangedApproval.reviewed_by,approved.reviewed_by);assert.equal(unchangedApproval.notes,approved.notes);
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  console.log('PASS completed approval replay denied and original review evidence preserved');
  for(const [id,path] of [[request,verificationPath],[rejectedRequest,rejectedVerificationPath]]){
   await file(employer,'employer-verification',path);await file(admin,'employer-verification',path);
   for(const actor of [null,candidate,other]){
    await denied(await call(actor,'/rest/v1/employer_verifications?id=eq.'+id));
    assert.ok([400,401,403,404].includes((await call(actor,'/storage/v1/object/authenticated/employer-verification/'+path)).status),'Reviewed verification PDF exposed to unrelated caller');
   }
  }
  console.log('PASS approved and rejected verification records retain document confidentiality');
  stage='reviewed-verification-folder-isolation';
  for(const actor of [null,candidate,other]){
   const listing=await call(actor,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
   if(listing.status===200)assert.deepEqual(await listing.json(),[],'Reviewed verification folder exposed');
   else assert.ok([400,401,403,404].includes(listing.status),'Unexpected reviewed verification listing response');
  }
  for(const actor of [employer,admin]){
   const listing=await call(actor,'/storage/v1/object/list/employer-verification','POST',{prefix:employer.id+'/'+company,limit:10,offset:0});
   assert.equal(listing.status,200);
   const objects=await listing.json();assert.ok(Array.isArray(objects)&&[request,rejectedRequest].every(id=>objects.some(o=>o.name===id+'.pdf')),'Authorized reviewed verification history missing');
  }
  console.log('PASS reviewed verification folder isolation and authorized history visibility');
  stage='reviewed-verification-record-integrity';
  for(const id of [request,rejectedRequest]){
   const target='/rest/v1/employer_verifications?id=eq.'+id;
   const before=await row(admin,target);
   for(const actor of [null,candidate,other,employer]){
    const patch=await call(actor,target,'PATCH',{notes:'Unauthorized synthetic review overwrite'});
    if(patch.status===200)assert.deepEqual(await patch.json(),[],'Unauthorized verification update returned rows');
    else assert.ok([400,401,403,404].includes(patch.status),'Unexpected verification update response');
    assert.deepEqual(await row(admin,target),before,'Unauthorized verification update altered history');
    const deletion=await call(actor,target,'DELETE',undefined,{Prefer:'return=representation'});
    if(deletion.status===200)assert.deepEqual(await deletion.json(),[],'Unauthorized verification deletion returned rows');
    else assert.ok([204,400,401,403,404].includes(deletion.status),'Unexpected verification deletion response');
    assert.deepEqual(await row(admin,target),before,'Unauthorized verification deletion altered history');
   }
  }
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  console.log('PASS reviewed verification record mutation and deletion denial with persisted history checks');
  stage='reviewed-verification-document-integrity';
  const alteredBytes=Buffer.from(pdf.replace('Synthetic release test','Unauthorized mutation!'),'ascii');
  assert.ok(!alteredBytes.equals(bytes));
  for(const path of [verificationPath,rejectedVerificationPath]){
   for(const actor of [null,candidate,other]){
    const replacement=await call(actor,'/storage/v1/object/employer-verification/'+path,'PUT',alteredBytes,{'Content-Type':'application/pdf','x-upsert':'true'});
    assert.ok([400,401,403,404,409].includes(replacement.status),'Unauthorized verification PDF replacement admitted');
    await file(admin,'employer-verification',path);
    const deletion=await call(actor,'/storage/v1/object/employer-verification','DELETE',{prefixes:[path]});
    if(deletion.ok){const removed=await deletion.json();assert.deepEqual(removed,[],'Unauthorized verification PDF deletion returned objects');}
    else assert.ok([400,401,403,404].includes(deletion.status),'Unexpected verification PDF deletion response');
    await file(admin,'employer-verification',path);
    await file(employer,'employer-verification',path);
   }
  }
  console.log('PASS unrelated callers cannot replace or delete reviewed verification PDFs; original bytes preserved');
  stage='reviewed-verification-owner-document-integrity';
  for(const path of [verificationPath,rejectedVerificationPath]){
   const replacement=await call(employer,'/storage/v1/object/employer-verification/'+path,'PUT',alteredBytes,{'Content-Type':'application/pdf','x-upsert':'true'});
   assert.ok([400,401,403,404,409].includes(replacement.status),'Employer replaced reviewed verification evidence');
   await file(admin,'employer-verification',path);
   const deletion=await call(employer,'/storage/v1/object/employer-verification','DELETE',{prefixes:[path]});
   if(deletion.ok)assert.deepEqual(await deletion.json(),[],'Employer deleted reviewed verification evidence');
   else assert.ok([400,401,403,404].includes(deletion.status),'Unexpected owner verification deletion response');
   await file(admin,'employer-verification',path);
   await file(employer,'employer-verification',path);
  }
  assert.deepEqual(await row(admin,'/rest/v1/employer_verifications?id=eq.'+request),approved);
  assert.deepEqual(await row(admin,rejectedPath),rejected);
  console.log('PASS employer cannot replace or delete reviewed evidence; original bytes and review records preserved');
  console.log('PASS real resubmission following rejection, independent review history and verified identity protection');
  stage='vacancy-draft-create';
  const draft=await row(employer,'/rest/v1/jobs','POST',{id:job,company_id:company,created_by:employer.id,title:'Synthetic release vacancy',description:'Disposable fixture only',status:'draft',expires_at:new Date(Date.now()+7*86400000).toISOString()});
  stage='vacancy-draft-response';
  assert.equal(draft.status,'draft');assert.equal(draft.published_at,null);
  stage='vacancy-draft-anonymous-denial';await denied(await call(null,jobPath));
  stage='vacancy-draft-candidate-denial';await denied(await call(candidate,jobPath));
  stage='vacancy-draft-unrelated-denial';await denied(await call(other,jobPath));
  stage='vacancy-draft-self-approval-denial';
  // The existing guard_review_fields trigger can reject forbidden owner transitions
  // with PostgreSQL P0001 (HTTP 400) before the RLS WITH CHECK rejects them.
  const selfApproval=await call(employer,jobPath,'PATCH',{status:'approved'});
  if(selfApproval.status===400){
   const error=await selfApproval.json();
   assert.equal(error.code,'P0001','Unexpected owner approval validation error');
   assert.equal(error.message,'Job owners cannot approve or close jobs');
  }else await denied(selfApproval);
  const unchangedDraft=await row(employer,jobPath);
  assert.equal(unchangedDraft.status,'draft');assert.equal(unchangedDraft.published_at,null);
  await denied(await call(null,jobPath));
  stage='vacancy-draft-submit';
  const vacancy=await row(employer,jobPath,'PATCH',{status:'pending'});
  stage='vacancy-draft-submit-response';
  assert.equal(vacancy.status,'pending');assert.equal(vacancy.published_at,null);
  stage='vacancy-rejection';
  const reviewVacancyPath='/rest/v1/rpc/review_pending_vacancy';
  const rejectionReview={p_job_id:job,p_expected_updated_at:vacancy.updated_at,p_decision:'rejected',p_notes:'Synthetic vacancy correction required'};
  assert.equal((await call(admin,reviewVacancyPath,'POST',{...rejectionReview,p_notes:' '})).status,400);
  await denied(await call(employer,reviewVacancyPath,'POST',rejectionReview));
  await rpc(admin,'review_pending_vacancy',rejectionReview,job);
  const rejectedVacancy=await row(employer,jobPath);assert.equal(rejectedVacancy.status,'rejected');assert.equal(rejectedVacancy.published_at,null);
  for(const actor of [null,candidate,other])await denied(await call(actor,jobPath));
  const corrected=await row(employer,jobPath,'PATCH',{status:'pending',description:'Disposable fixture only - corrected'});
  assert.equal(corrected.status,'pending');assert.equal(corrected.published_at,null);assert.notEqual(corrected.updated_at,vacancy.updated_at);
  assert.equal((await call(admin,reviewVacancyPath,'POST',{...rejectionReview,p_decision:'approved'})).status,400,'Stale approval admitted after employer correction');
  assert.equal((await row(employer,jobPath)).status,'pending');await denied(await call(null,jobPath));
  const moderation={p_job_id:job,p_expected_updated_at:corrected.updated_at,p_decision:'approved',p_notes:'Synthetic approval'};
  stage='vacancy-approval';
  await denied(await call(employer,'/rest/v1/rpc/review_pending_vacancy','POST',moderation));
  await rpc(admin,'review_pending_vacancy',moderation,job);
  const published=await row(null,jobPath);assert.equal(published.status,'approved');assert.equal(published.description,corrected.description);assert.ok(Number.isFinite(Date.parse(published.published_at)));
  const reviewAuditPath='/rest/v1/job_review_events?job_id=eq.'+job+'&select=action,reviewer_id,notes';
  const auditResponse=await call(admin,reviewAuditPath);assert.equal(auditResponse.status,200);const initialReviews=await auditResponse.json();
  assert.equal(initialReviews.length,2);for(const decision of [rejectionReview,moderation])assert.equal(initialReviews.filter(e=>e.action===decision.p_decision&&e.reviewer_id===admin.id&&e.notes===decision.p_notes).length,1);
  for(const actor of [null,candidate,employer,other])await denied(await call(actor,reviewAuditPath));
  console.log('PASS real draft privacy, rejection reason, corrected resubmission, stale review denial, publication and restricted moderation history');
  stage='commercial-records';
  // Disposable records only: no gateway, charge, real payment or external advertisement.
  const ad=randomUUID(),payment=randomUUID(),adPath='/rest/v1/advertisements?id=eq.'+ad,paymentPath='/rest/v1/sponsor_payments?id=eq.'+payment;
  const service={token:env.PK_LOCAL_SERVICE_ROLE_KEY};assert.ok(service.token&&service.token!==env.PK_TEST_PUBLISHABLE_KEY);
  try{
   const payload={id:ad,company_id:company,title:'Synthetic release advertisement',description:'Isolated commercial record',status:'pending'};
   await denied(await call(candidate,'/rest/v1/advertisements','POST',payload));
   await denied(await call(employer,'/rest/v1/advertisements','POST',{...payload,status:'active'}));
   assert.equal((await row(employer,'/rest/v1/advertisements','POST',payload)).status,'pending');
   await denied(await call(other,adPath));await denied(await call(null,adPath));
   await denied(await call(employer,adPath,'PATCH',{status:'active'}));
   assert.equal((await row(admin,adPath)).status,'pending');
   assert.equal((await row(admin,adPath,'PATCH',{status:'approved'})).status,'approved');
   const record={id:payment,payer_id:employer.id,company_id:company,job_id:job,advertisement_id:ad,amount:10,currency:'USD',status:'pending'};
   await denied(await call(other,'/rest/v1/sponsor_payments','POST',record));
   await denied(await call(employer,'/rest/v1/sponsor_payments','POST',{...record,status:'paid'}));
   const negative=await call(employer,'/rest/v1/sponsor_payments','POST',{...record,amount:-1});assert.equal(negative.status,400,'Negative amount admitted or unexpected constraint response');
   const pending=await row(employer,'/rest/v1/sponsor_payments','POST',record);assert.equal(pending.status,'pending');assert.equal(Number(pending.amount),10);
   for(const actor of [candidate,other,null])await denied(await call(actor,paymentPath));
   await denied(await call(employer,paymentPath,'PATCH',{status:'paid'}));
   assert.equal((await row(admin,paymentPath)).status,'pending');assert.equal((await row(employer,paymentPath)).paid_at,null);
   console.log('PASS synthetic commercial request, advertisement review, payment-record privacy, negative amount and self-settlement denial');
  }finally{
   for(const [path,filter] of [[paymentPath,'&payer_id=eq.'+employer.id],[adPath,'&company_id=eq.'+company]]){
    const removed=await call(service,path+filter,'DELETE',undefined,{Prefer:'return=representation'},service.token);assert.ok(removed.ok,'Commercial fixture cleanup failed');
    const absent=await call(service,path,'GET',undefined,{},service.token);assert.equal(absent.status,200);assert.deepEqual(await absent.json(),[],'Commercial fixture cleanup unconfirmed');
   }
  }
  stage='candidate-bookmarks';
  const savedPath='/rest/v1/saved_jobs?user_id=eq.'+candidate.id+'&job_id=eq.'+job;
  const saved=await row(candidate,'/rest/v1/saved_jobs','POST',{user_id:candidate.id,job_id:job});
  assert.equal(saved.user_id,candidate.id);assert.equal(saved.job_id,job);
  assert.equal((await row(candidate,savedPath)).id,saved.id);
  await denied(await call(other,savedPath));await denied(await call(employer,savedPath));await denied(await call(null,savedPath));
  const duplicate=await call(candidate,'/rest/v1/saved_jobs','POST',{user_id:candidate.id,job_id:job});
  assert.equal(duplicate.status,409,'Duplicate bookmark not rejected');
  await denied(await call(other,'/rest/v1/saved_jobs','POST',{user_id:candidate.id,job_id:job}));
  await denied(await call(other,savedPath,'DELETE',undefined,{Prefer:'return=representation'}));
  assert.equal((await row(candidate,savedPath)).id,saved.id);
  const unsave=await call(candidate,savedPath,'DELETE',undefined,{Prefer:'return=representation'});
  assert.equal(unsave.status,200);const removed=await unsave.json();assert.equal(removed.length,1);assert.equal(removed[0].id,saved.id);
  const absent=await call(candidate,savedPath);assert.equal(absent.status,200);assert.deepEqual(await absent.json(),[]);
  console.log('PASS real candidate bookmark save/read, duplicate denial, cross-account privacy and unsave');
  stage='recruitment-notification-preferences';
  await db.installRecruitmentNotificationReview();
  const noticeQuery='/rest/v1/notifications?type=eq.recruitment_status&select=id,user_id,message,read_at';
  const notices=async actor=>{const response=await call(actor,noticeQuery+'&user_id=eq.'+actor.id);assert.equal(response.status,200);const data=await response.json();assert.ok(Array.isArray(data)&&data.every(n=>n.user_id===actor.id&&n.read_at===null));return data;};
  for(const [actor,enabled] of [[candidate,true],[fixtures['storage-owner'],true],[other,false]]){
   const prefs=await row(actor,'/rest/v1/notification_preferences?user_id=eq.'+actor.id,'PATCH',{in_app_enabled:enabled,email_enabled:false,push_enabled:false});
   assert.equal(prefs.in_app_enabled,enabled);
   assert.deepEqual(await notices(actor),[]);
  }
  stage='submission-notification-baseline';
  const submissionNotices=async actor=>{
   const response=await call(actor,'/rest/v1/notifications?type=eq.recruitment_submission&select=id,user_id,title,message,read_at');
   assert.equal(response.status,200);const data=await response.json();
   assert.ok(Array.isArray(data)&&data.every(n=>n.user_id===actor.id&&n.read_at===null));
   return data;
  };
  assert.equal((await row(employer,'/rest/v1/notification_preferences?user_id=eq.'+employer.id,'PATCH',{in_app_enabled:true,email_enabled:false,push_enabled:false})).in_app_enabled,true);
  for(const actor of [candidate,employer,other])assert.deepEqual(await submissionNotices(actor),[]);
  stage='application';
  const submission={p_job_id:job,p_application_id:application,p_cover_letter:'Synthetic letter',p_company_id:company,p_company_name:name};
  const submitPath='/rest/v1/rpc/submit_application_with_cv_verified';
  const expectSubmissionError=async(actor,payload,status,code)=>{
   const response=await call(actor,submitPath,'POST',payload);
   assert.equal(response.status,status,'Invalid recruitment submission not rejected as expected');
   assert.equal((await response.json()).code,code,'Unexpected recruitment rejection reason');
  };
  await expectSubmissionError(candidate,submission,400,'22023');
  await denied(await call(candidate,appPath));
  await upload(candidate,'application-documents',cvPath);
  await expectSubmissionError(candidate,{...submission,p_company_name:name+' mismatch'},400,'22023');
  await denied(await call(candidate,appPath));
  assert.ok([400,401,403,404].includes((await call(employer,'/storage/v1/object/authenticated/application-documents/'+cvPath)).status),'Unlinked CV exposed');
  await rpc(candidate,'submit_application_with_cv_verified',{p_job_id:job,p_application_id:application,p_cover_letter:'Synthetic letter',p_company_id:company,p_company_name:name},application);
  assert.equal((await row(candidate,appPath)).status,'submitted');await file(employer,'application-documents',cvPath);
  await expectSubmissionError(candidate,{...submission,p_cover_letter:'Duplicate synthetic submission'},409,'23505');
  // Retry with a fresh application UUID and independent uploaded CV: a uniqueness check on the ID alone is insufficient.
  await upload(candidate,'application-documents',duplicateCvPath);
  await expectSubmissionError(candidate,{...submission,p_application_id:duplicateApplication,p_cover_letter:'Duplicate fresh-ID synthetic submission'},409,'23505');
  await denied(await call(candidate,'/rest/v1/applications?id=eq.'+duplicateApplication));
  assert.ok([400,401,403,404].includes((await call(employer,'/storage/v1/object/authenticated/application-documents/'+duplicateCvPath)).status),'Unlinked duplicate CV exposed to employer');
  stage='submission-notifications';
  const applicantReceipt=await submissionNotices(candidate),employerReceipt=await submissionNotices(employer);
  assert.equal(applicantReceipt.length,1);assert.equal(applicantReceipt[0].title,'Application submitted');
  assert.equal(employerReceipt.length,1);assert.equal(employerReceipt[0].title,'New application received');
  assert.deepEqual(await submissionNotices(other),[]);
  for(const [notice,readers] of [[applicantReceipt[0],[employer,other,null]],[employerReceipt[0],[candidate,other,null]]]){
   assert.ok(!notice.message.includes('Synthetic letter')&&!notice.message.includes(cvPath));
   for(const reader of readers)await denied(await call(reader,'/rest/v1/notifications?id=eq.'+notice.id));
  }
  console.log('PASS application submission notices, recipient privacy and failed duplicate transaction suppression');
  const unchanged=await row(candidate,appPath);
  assert.equal(unchanged.status,'submitted');assert.equal(unchanged.cover_letter,'Synthetic letter');
  const ownApplications=await call(candidate,'/rest/v1/applications?job_id=eq.'+job+'&applicant_id=eq.'+candidate.id+'&select=id');
  assert.equal(ownApplications.status,200);assert.deepEqual(await ownApplications.json(),[{id:application}]);
  await file(employer,'application-documents',cvPath);
  console.log('PASS real missing CV, stale company identity and same-ID and fresh-ID duplicate application denial, unlinked CV privacy and original application preservation');
  await denied(await call(other,appPath));
  assert.ok([400,401,403,404].includes((await call(other,'/storage/v1/object/authenticated/application-documents/'+cvPath)).status),'Unrelated CV exposed');
  stage='review-only-messaging';
  const thread='/rest/v1/application_messages?application_id=eq.'+application+'&select=id,sender_id,body';
  const messagePath='/rest/v1/application_messages';
  const send=(actor,body)=>call(actor,messagePath,'POST',{application_id:application,body});
  // PostgREST may need a short period to reload the disposable review schema.
  let ready=false;
  for(let attempt=0;attempt<20;attempt++){
   const response=await call(candidate,thread);
   if(response.status===200){assert.deepEqual(await response.json(),[]);ready=true;break;}
   const error=await response.json().catch(()=>null);
   // Retry only the known missing-table schema-cache response; authorization and other failures must fail immediately.
   if(response.status!==404||error?.code!=='PGRST205'){
    const code=typeof error?.code==='string'&&/^(?:PGRST\d{3}|[0-9A-Z]{5})$/.test(error.code)?error.code:'unclassified';
    console.error('Messaging readiness unexpected response: HTTP '+response.status+' code='+code);
    throw Error('Unexpected messaging schema readiness response');
   }
   if(attempt===0)console.log('Messaging schema cache pending; bounded readiness retry');
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.ok(ready,'Messaging review schema not available in local API');
  stage='messaging-candidate-send';
  const sent=await row(candidate,messagePath,'POST',{application_id:application,body:'Synthetic interview question'});
  assert.equal(sent.sender_id,candidate.id);
  stage='messaging-employer-reply';
  const reply=await row(employer,messagePath,'POST',{application_id:application,body:'Synthetic employer reply'});
  assert.equal(reply.sender_id,employer.id);
  stage='messaging-participant-read';
  for(const actor of [candidate,employer]){
   const response=await call(actor,thread);assert.equal(response.status,200);
   const rows=await response.json();assert.deepEqual(rows.map(x=>x.id).sort(),[sent.id,reply.id].sort());
  }
  stage='messaging-unrelated-access';
  for(const actor of [admin,other,null]){await denied(await call(actor,thread));await denied(await send(actor,'Forbidden synthetic message'));}
  await denied(await call(candidate,messagePath,'POST',{application_id:application,sender_id:employer.id,body:'Forged sender'}));
  stage='messaging-block';
  const blockPath='/rest/v1/application_message_blocks?application_id=eq.'+application+'&blocker_id=eq.'+candidate.id;
  await row(candidate,'/rest/v1/application_message_blocks','POST',{application_id:application});
  await denied(await send(employer,'Blocked synthetic send'));await denied(await send(candidate,'Blocked synthetic send'));
  // Require a returned row set: a default 204 is not proof of a denied deletion.
  await denied(await call(employer,blockPath,'DELETE',undefined,{Prefer:'return=representation'}));
  assert.equal((await row(candidate,blockPath)).blocker_id,candidate.id);
  stage='messaging-unblock';
  const unblock=await call(candidate,blockPath,'DELETE',undefined,{Prefer:'return=representation'});
  assert.equal(unblock.status,200);assert.equal((await unblock.json()).length,1);
  stage='messaging-report';
  const report=await row(candidate,'/rest/v1/application_message_reports','POST',{message_id:reply.id,category:'other',reason:'Synthetic review'});
  const evidencePath='/rest/v1/rpc/application_message_report_evidence';
  await denied(await call(employer,evidencePath,'POST',{p_report_id:report.id}));
  stage='messaging-admin-evidence';
  const evidence=await call(admin,evidencePath,'POST',{p_report_id:report.id});assert.equal(evidence.status,200);
  const evidenceRow=await evidence.json();assert.equal(evidenceRow.message_id,reply.id);assert.equal(evidenceRow.body,reply.body);
  stage='messaging-admin-resolution';
  await rpc(admin,'resolve_application_message_report',{p_report_id:report.id,p_decision:'resolved',p_reason:'Synthetic review completed'},report.id);
  assert.equal((await row(candidate,'/rest/v1/application_message_reports?id=eq.'+report.id)).status,'resolved');
  console.log('PASS review-only participant messaging, sender isolation, blocking and scoped moderation');
  stage='messaging-abuse-boundaries';
  const reportPayload={message_id:reply.id,category:'other',reason:'Synthetic repeated report'};
  const duplicateReport=await call(candidate,'/rest/v1/application_message_reports','POST',reportPayload);
  assert.equal(duplicateReport.status,409);assert.equal((await duplicateReport.json()).code,'23505');
  await denied(await call(candidate,'/rest/v1/application_message_reports','POST',{...reportPayload,message_id:sent.id}));
  await denied(await call(other,'/rest/v1/application_message_reports','POST',reportPayload));
  const ownMessage=messagePath+'?id=eq.'+sent.id;
  await denied(await call(candidate,ownMessage,'PATCH',{body:'Forbidden edit'}));
  await denied(await call(candidate,ownMessage,'DELETE',undefined,{Prefer:'return=representation'}));
  assert.equal((await row(candidate,ownMessage)).body,sent.body);
  stage='messaging-daily-quota';
  await db.saturateSyntheticMessageQuota({id:candidate.id});
  const limited=await send(candidate,'Quota exceeded synthetic message');
  assert.equal(limited.status,400);assert.equal((await limited.json()).code,'P0001');
  const retainedThread=await call(candidate,thread);assert.equal(retainedThread.status,200);
  assert.deepEqual((await retainedThread.json()).map(x=>x.id).sort(),[sent.id,reply.id].sort());
  console.log('PASS messaging duplicate and self-report denial, immutable message history and seeded daily quota rejection');
  stage='status';
  await denied(await call(other,appPath,'PATCH',{status:'shortlisted'}));
  await denied(await call(candidate,appPath,'PATCH',{status:'hired'}));
  assert.equal((await row(candidate,appPath)).status,'submitted');
  for(const status of ['reviewing','shortlisted','interview']){
   assert.equal((await row(employer,appPath,'PATCH',{status})).status,status);
   assert.equal((await row(candidate,appPath)).status,status);
   await denied(await call(other,appPath));
  }
  await denied(await call(employer,appPath,'PATCH',{status:'withdrawn'}));
  assert.equal((await row(candidate,appPath)).status,'interview');
  assert.equal((await row(candidate,appPath,'PATCH',{status:'withdrawn'})).status,'withdrawn');
  await denied(await call(employer,appPath,'PATCH',{status:'hired'}));
  assert.equal((await row(candidate,appPath)).status,'withdrawn');
  await denied(await send(candidate,'Terminal synthetic send'));await denied(await send(employer,'Terminal synthetic send'));
  const historicalThread=await call(candidate,thread);assert.equal(historicalThread.status,200);assert.equal((await historicalThread.json()).length,2);
  console.log('PASS withdrawn application messaging is read-only');
  stage='restricted-communication-cutover';
  const connections=await db.installRestrictedCommunication();
  const {verifyCredential,readRoles}=localCommunicationAuthDependencies(env);
  const {createIntegratedCommunication}=await import('../server/proposals/integrated-communication.mjs');
  const communicationOrigin='https://review.example.invalid';
  const communication=createIntegratedCommunication({enabled:true,origin:communicationOrigin,...connections,verifyCredential,readRoles,admit:async()=>true,features:{thread:true,submit:true,inbox:true,read:true,safety:true,receipt:true,moderationList:true,moderationEvidence:true,moderationResolve:true,moderationAudit:true}});
  const comm=(actor,path,input)=>communication(new Request(communicationOrigin+path,{method:'POST',headers:{origin:communicationOrigin,authorization:'Bearer '+actor.token,'content-type':'application/json'},body:JSON.stringify(input)}));
  const historical=await comm(candidate,'/communication/application-thread',{applicationId:application,before:null,limit:25});assert.equal(historical.status,200);assert.equal((await historical.json()).messages.length,2);
  assert.notEqual((await comm(other,'/communication/application-thread',{applicationId:application,before:null,limit:25})).status,200);
  assert.equal((await comm(admin,'/communication/application-inbox',{before:null,limit:25})).status,403);
  await denied(await call(candidate,thread));
  const moderationEvidence=await comm(admin,'/communication-admin/evidence',{reportId:report.id});assert.equal(moderationEvidence.status,200);assert.equal((await moderationEvidence.json()).message.body,reply.body);
  console.log('PASS provider-issued Auth to restricted historical thread and moderator evidence; direct REST denied');
  stage='recruitment-notifications';
  const candidateNotices=await notices(candidate);
  assert.equal(candidateNotices.length,3);
  for(const label of ['Under review','Shortlisted','Interview'])assert.equal(candidateNotices.filter(n=>n.message.includes(': '+label+'.')).length,1);
  for(const n of candidateNotices)for(const actor of [employer,other,null])await denied(await call(actor,'/rest/v1/notifications?id=eq.'+n.id));
  stage='application-history';
  const historyPath='/rest/v1/application_status_history?application_id=eq.'+application+'&select=application_id,changed_by,old_status,new_status';
  for(const actor of [candidate,employer,admin]){
   const response=await call(actor,historyPath);assert.equal(response.status,200);const history=await response.json();
   assert.ok(Array.isArray(history)&&history.every(h=>h.application_id===application));
   for(const [from,to,actorId] of [['submitted','reviewing',employer.id],['reviewing','shortlisted',employer.id],['shortlisted','interview',employer.id],['interview','withdrawn',candidate.id]]){
    assert.equal(history.filter(h=>h.old_status===from&&h.new_status===to&&h.changed_by===actorId).length,1,'Missing or duplicate authorized transition: '+to);
   }
   assert.deepEqual(history.map(h=>h.new_status).sort(),['interview','reviewing','shortlisted','submitted','withdrawn'],'Unexpected application history');
  }
  await denied(await call(other,historyPath));await denied(await call(null,historyPath));
  await denied(await call(candidate,'/rest/v1/application_status_history','POST',{application_id:application,changed_by:candidate.id,old_status:'withdrawn',new_status:'hired'}));
  console.log('PASS real participant application status history, unrelated denial and forged history rejection');
  stage='candidate-dashboard';
  const candidateAfter=await readCandidateDashboard(candidate),otherAfter=await readCandidateDashboard(other);
  for(const key of ['applications','withdrawn'])assert.equal(candidateAfter[key]-candidateBefore[key],1,'Candidate dashboard delta: '+key);
  for(const key of ['draft','submitted','reviewing','shortlisted','interview','hired','rejected'])assert.equal(candidateAfter[key],candidateBefore[key],'Unexpected candidate dashboard delta: '+key);
  assert.deepEqual(otherAfter,otherBefore,'Unrelated candidate dashboard changed');
  console.log('PASS real candidate dashboard counts, withdrawal tracking and cross-account isolation');
  stage='employer-analytics';
  const [dashboardAfter,activityAfter,conversionAfter]=await readAnalytics();
  const delta=(after,before,key,expected)=>{assert.ok(Number.isSafeInteger(after[key])&&Number.isSafeInteger(before[key]));assert.equal(after[key]-before[key],expected,'Analytics delta mismatch: '+key);};
  for(const key of ['companies','verified_companies','active_vacancies','applications','withdrawn'])delta(dashboardAfter,dashboardBefore,key,1);
  for(const key of ['pending_vacancies','draft_vacancies','submitted','reviewing','shortlisted','interview','hired','rejected'])delta(dashboardAfter,dashboardBefore,key,0);
  assert.equal(activityAfter.days,30);assert.equal(activityAfter.daily.length,31);
  assert.equal(activityAfter.daily.reduce((sum,d)=>sum+d.events,0),activityAfter.events);
  for(const key of ['submitted','reviewing','shortlisted','interview','withdrawn'])delta(activityAfter,activityBefore,key,1);
  delta(activityAfter,activityBefore,'events',5);
  assert.equal(conversionAfter.days,30);
  for(const key of ['cohort','reviewing','shortlisted','interview','withdrawn'])delta(conversionAfter,conversionBefore,key,1);
  for(const key of ['hired','rejected'])delta(conversionAfter,conversionBefore,key,0);
  console.log('PASS real employer dashboard, activity, conversion analytics and non-employer access denial');
  stage='bounded-read-load';
  // 100 real reads against the populated synthetic journey, five concurrent workers.
  // No hosted traffic, mutations, or production-scale performance claim.
  const scenarios=[
   {name:'public-vacancy',actor:null,path:jobPath+'&select=id,status',expected:r=>r.length===1&&r[0].id===job&&r[0].status==='approved'},
   {name:'candidate-application',actor:candidate,path:appPath+'&select=id,status',expected:r=>r.length===1&&r[0].id===application&&r[0].status==='withdrawn'},
   {name:'employer-application',actor:employer,path:appPath+'&select=id,status',expected:r=>r.length===1&&r[0].id===application&&r[0].status==='withdrawn'},
   {name:'foreign-application-denied',actor:other,path:appPath+'&select=id,status',expected:r=>r.length===0}
  ];
  const samples=Object.fromEntries(scenarios.map(x=>[x.name,[]]));
  const payloadSamples=Object.fromEntries(scenarios.map(x=>[x.name,[]]));
  let cursor=0,failed=false;
  const worker=async()=>{try{for(;;){if(failed)return;const i=cursor++;if(i>=100)return;
   const scenario=scenarios[i%scenarios.length],start=performance.now();
   const response=await call(scenario.actor,scenario.path);
   if(response.status!==200){await response.body?.cancel();throw Error('Bounded load HTTP response');}
   const raw=await response.text(),payloadBytes=Buffer.byteLength(raw,'utf8');
   assert.ok(payloadBytes<=1024,'Projected synthetic response exceeded proposed 1 KiB budget');
   const data=JSON.parse(raw);
   assert.ok(Array.isArray(data)&&scenario.expected(data),'Bounded load authorization or data mismatch');
   assert.ok(data.every(row=>Object.keys(row).sort().join(',')==='id,status'),'Unexpected projected response fields');
   samples[scenario.name].push(performance.now()-start);
   payloadSamples[scenario.name].push(payloadBytes);
  }}catch(error){failed=true;throw error;}};
  // Drain all in-flight requests before the guarded fixture cleanup can start.
  const settled=await Promise.allSettled(Array.from({length:5},worker));
  assert.ok(settled.every(result=>result.status==='fulfilled'),'Bounded concurrent read verification failed');
  for(const [name,times] of Object.entries(samples)){
   assert.equal(times.length,25);times.sort((a,b)=>a-b);
   const p95=times[Math.ceil(times.length*.95)-1],max=times.at(-1);
   assert.equal(payloadSamples[name].length,25);
   console.log('Local read benchmark '+name+' n=25 p95_ms='+Math.round(p95)+' max_ms='+Math.round(max)+' decoded_payload_max_bytes='+Math.max(...payloadSamples[name]));
   assert.ok(p95<=2000&&max<=5000,'Proposed local smoke latency budget exceeded');
  }
  console.log('PASS bounded concurrent local read benchmark: 100 requests, five workers, no data or role mismatches');
  stage='hiring-outcomes';
  for(const outcome of outcomes){
   const {actor,status,id,path}=outcome,record='/rest/v1/applications?id=eq.'+id;
   const before=await readCandidateDashboard(actor);
   const unrelatedBefore=await readCandidateDashboard(candidate);
   await upload(actor,'application-documents',path);
   await rpc(actor,'submit_application_with_cv_verified',{...submission,p_application_id:id},id);
   if(status==='hired'){
    const requestId=randomUUID(),body='Synthetic restricted employer message';
    const sent=await comm(employer,'/communication/application-messages',{applicationId:id,requestId,body});assert.equal(sent.status,201);
    const result=await sent.json();assert.equal(result.message.sender_id,employer.id);assert.equal(result.message.body,body);
    const receipt=await comm(employer,'/communication/application-receipt',{applicationId:id,requestId});assert.equal(receipt.status,200);assert.equal((await receipt.json()).messageId,result.message.id);
    const page=await comm(actor,'/communication/application-thread',{applicationId:id,before:null,limit:25});assert.equal(page.status,200);assert.ok((await page.json()).messages.some(m=>m.id===result.message.id));
    const read=await comm(actor,'/communication/application-read',{applicationId:id,messageIds:[result.message.id]});assert.equal(read.status,200);assert.equal((await read.json()).marked,1);
    console.log('PASS real provider Auth to restricted message recording, receipt, thread and explicit read marker');
   }
   for(const step of ['reviewing','shortlisted','interview',status]){
    assert.equal((await row(employer,record,'PATCH',{status:step})).status,step);
    assert.equal((await row(actor,record)).status,step);
   }
   await denied(await call(candidate,record));
   await denied(await call(actor,record,'PATCH',{status:'withdrawn'}));
   assert.equal((await row(actor,record)).status,status);
   const outcomeHistory='/rest/v1/application_status_history?application_id=eq.'+id+'&select=old_status,new_status,changed_by';
   for(const reader of [actor,employer,admin]){
    const history=await call(reader,outcomeHistory);assert.equal(history.status,200);const events=await history.json();
    assert.deepEqual(events.map(e=>e.new_status).sort(),['submitted','reviewing','shortlisted','interview',status].sort());
    for(const [from,to] of [['submitted','reviewing'],['reviewing','shortlisted'],['shortlisted','interview'],['interview',status]])assert.equal(events.filter(e=>e.old_status===from&&e.new_status===to&&e.changed_by===employer.id).length,1,'Outcome history actor or transition mismatch');
   }
   await denied(await call(candidate,outcomeHistory));await denied(await call(null,outcomeHistory));
   const after=await readCandidateDashboard(actor);
   for(const key of ['applications','draft','submitted','reviewing','shortlisted','interview','hired','rejected','withdrawn'])delta(after,before,key,key==='applications'||key===status?1:0);
   assert.deepEqual(await readCandidateDashboard(candidate),unrelatedBefore,'Unrelated candidate outcome counts changed');
   await file(employer,'application-documents',path);
  }
  const submissionAlerts=await submissionNotices(employer);
  assert.equal(submissionAlerts.length,3,'Employer application notification count mismatch');
  assert.equal((await submissionNotices(fixtures['storage-owner'])).length,1);
  assert.deepEqual(await submissionNotices(other),[],'Opted-out candidate received submission confirmation');
  assert.equal((await submissionNotices(candidate)).length,1);
  const hiredNotices=await notices(fixtures['storage-owner']);
  assert.equal(hiredNotices.length,4);
  for(const label of ['Under review','Shortlisted','Interview','Hired'])assert.equal(hiredNotices.filter(n=>n.message.includes(': '+label+'.')).length,1);
  assert.deepEqual(await notices(other),[],'Opted-out candidate received a recruitment notice');
  for(const n of hiredNotices)for(const actor of [candidate,employer,other,null])await denied(await call(actor,'/rest/v1/notifications?id=eq.'+n.id));
  assert.equal((await notices(candidate)).length,3,'Other applicants changed candidate inbox');
  console.log('PASS review-only real recruitment notifications, exact status labels, recipient isolation and opted-out rejection suppression');
  const [outcomeDashboard,outcomeActivity,outcomeConversion]=await readAnalytics();
  delta(outcomeDashboard,dashboardAfter,'applications',2);
  for(const key of ['submitted','reviewing','shortlisted','interview','withdrawn'])delta(outcomeDashboard,dashboardAfter,key,0);
  for(const key of ['submitted','reviewing','shortlisted','interview'])delta(outcomeActivity,activityAfter,key,2);
  delta(outcomeActivity,activityAfter,'events',10);
  delta(outcomeActivity,activityAfter,'withdrawn',0);
  for(const key of ['cohort','reviewing','shortlisted','interview'])delta(outcomeConversion,conversionAfter,key,2);
  delta(outcomeConversion,conversionAfter,'withdrawn',0);
  for(const status of ['hired','rejected']){
   delta(outcomeDashboard,dashboardAfter,status,1);
   delta(outcomeActivity,activityAfter,status,1);
   delta(outcomeConversion,conversionAfter,status,1);
  }
  console.log('PASS real hiring and rejection outcomes, participant history, candidate terminal withdrawal denial and employer analytics');
  stage='vacancy-notification-baseline';
  const vacancyNotices=async actor=>{
   const response=await call(actor,'/rest/v1/notifications?type=eq.vacancy_review&select=id,user_id,title,message,read_at');
   assert.equal(response.status,200);const data=await response.json();
   assert.ok(Array.isArray(data)&&data.every(n=>n.user_id===actor.id&&n.read_at===null));
   return data;
  };
  // Review triggers were installed after initial vacancy approval; no historical backfill.
  const beforeVacancyNotices=await vacancyNotices(employer);
  assert.deepEqual(beforeVacancyNotices,[]);
  for(const actor of [candidate,other])assert.deepEqual(await vacancyNotices(actor),[]);
  stage='vacancy-lifecycle';
  const reopenPath='/rest/v1/rpc/resubmit_closed_vacancy',renewPath='/rest/v1/rpc/renew_expired_vacancy';
  const active=await row(employer,jobPath);
  const resubmit={p_job_id:job,p_expected_updated_at:active.updated_at};
  const renewal={...resubmit,p_new_expires_at:new Date(Date.now()+14*86400000).toISOString()};
  const refused=async response=>assert.ok([400,401,403,404,409].includes(response.status),'Vacancy lifecycle action unexpectedly accepted');
  await refused(await call(employer,reopenPath,'POST',resubmit));
  await refused(await call(employer,renewPath,'POST',renewal));
  assert.equal((await row(null,jobPath)).status,'approved');
  const closed=await row(admin,jobPath,'PATCH',{status:'closed'});
  assert.equal(closed.status,'closed');await denied(await call(null,jobPath));
  assert.equal((await row(candidate,jobPath)).status,'closed','Applicant historical vacancy access lost');
  const closedRequest={p_job_id:job,p_expected_updated_at:closed.updated_at};
  await refused(await call(candidate,reopenPath,'POST',closedRequest));
  await refused(await call(employer,reopenPath,'POST',{...closedRequest,p_expected_updated_at:'2000-01-01T00:00:00Z'}));
  await rpc(employer,'resubmit_closed_vacancy',closedRequest,job);
  let pending=await row(employer,jobPath);assert.equal(pending.status,'pending');await denied(await call(null,jobPath));
  await refused(await call(employer,'/rest/v1/rpc/review_pending_vacancy','POST',{...moderation,p_expected_updated_at:pending.updated_at}));
  await rpc(admin,'review_pending_vacancy',{...moderation,p_expected_updated_at:pending.updated_at},job);
  assert.equal((await row(null,jobPath)).status,'approved');
  // Move only the exact disposable fixture's closing date into the past.
  await db.expireVacancy({job,company,owner:employer.id});
  await denied(await call(null,jobPath));
  const expired=await row(employer,jobPath);
  assert.ok(Date.parse(expired.expires_at)<Date.now());
  const renew={p_job_id:job,p_expected_updated_at:expired.updated_at,p_new_expires_at:renewal.p_new_expires_at};
  await refused(await call(candidate,renewPath,'POST',renew));
  await refused(await call(employer,renewPath,'POST',{...renew,p_new_expires_at:'2000-01-01T00:00:00Z'}));
  await refused(await call(employer,renewPath,'POST',{...renew,p_expected_updated_at:'2000-01-01T00:00:00Z'}));
  await rpc(employer,'renew_expired_vacancy',renew,job);
  pending=await row(employer,jobPath);assert.equal(pending.status,'pending');assert.equal(Date.parse(pending.expires_at),Date.parse(renew.p_new_expires_at));
  await denied(await call(null,jobPath));
  await rpc(admin,'review_pending_vacancy',{...moderation,p_expected_updated_at:pending.updated_at},job);
  assert.equal((await row(null,jobPath)).status,'approved');
  const events=await call(admin,'/rest/v1/job_review_events?job_id=eq.'+job+'&select=action,reviewer_id');
  assert.equal(events.status,200);const reviews=await events.json();
  assert.equal(reviews.filter(e=>e.action==='reopened'&&e.reviewer_id===employer.id).length,2);
  assert.equal(reviews.filter(e=>e.action==='approved'&&e.reviewer_id===admin.id).length,3);
  assert.equal(reviews.filter(e=>e.action==='rejected'&&e.reviewer_id===admin.id).length,1);
  stage='vacancy-notification-delivery';
  const vacancyAlerts=await vacancyNotices(employer);
  assert.equal(vacancyAlerts.length,4);
  assert.equal(vacancyAlerts.filter(n=>n.title==='Vacancy approved').length,2);
  assert.equal(vacancyAlerts.filter(n=>n.title==='Vacancy resubmitted').length,2);
  assert.equal(new Set(vacancyAlerts.map(n=>n.id)).size,4);
  for(const n of vacancyAlerts){
   assert.ok(n.message.startsWith('Synthetic release vacancy: '));
   assert.ok(!n.message.includes(moderation.p_notes));
   for(const actor of [candidate,other,null])await denied(await call(actor,'/rest/v1/notifications?id=eq.'+n.id));
  }
  for(const actor of [candidate,other])assert.deepEqual(await vacancyNotices(actor),[]);
  console.log('PASS review-only vacancy renewal and resubmission notification delivery, exact event counts and recipient isolation');
  console.log('PASS local vacancy closure, expiry, renewal, fresh moderation, public visibility and audit history');

  stage='company-revocation';
  const revokePath='/rest/v1/rpc/revoke_company_verification';
  const revocation={p_company_id:company,p_expected_name:name,p_reason:'Synthetic release revocation'};
  for(const actor of [null,candidate,employer,other])await refused(await call(actor,revokePath,'POST',revocation));
  await refused(await call(admin,revokePath,'POST',{...revocation,p_expected_name:name+' stale'}));
  await refused(await call(admin,revokePath,'POST',{...revocation,p_reason:' '}));
  assert.equal((await row(employer,companyPath)).verification_status,'verified');
  assert.equal((await row(null,jobPath)).status,'approved');
  await rpc(admin,'revoke_company_verification',revocation,company);
  assert.equal((await row(employer,companyPath)).verification_status,'unverified');
  assert.equal((await row(employer,jobPath)).status,'closed');
  await denied(await call(null,jobPath));
  assert.equal((await row(candidate,jobPath)).status,'closed');
  assert.equal((await row(candidate,appPath)).status,'withdrawn');
  await refused(await call(admin,revokePath,'POST',revocation));
  const revocationAudit='/rest/v1/company_verification_events?company_id=eq.'+company+'&select=company_id,reviewer_id,action,reason,closed_vacancies';
  const audit=await row(admin,revocationAudit);
  assert.deepEqual(audit,{company_id:company,reviewer_id:admin.id,action:'revoked',reason:revocation.p_reason,closed_vacancies:1});
  for(const actor of [null,candidate,employer,other])await denied(await call(actor,revocationAudit));
  const closureAudit=await call(admin,'/rest/v1/job_review_events?job_id=eq.'+job+'&select=action,reviewer_id,notes');
  assert.equal(closureAudit.status,200);assert.equal((await closureAudit.json()).filter(e=>e.action==='closed'&&e.reviewer_id===admin.id&&e.notes==='Company verification revoked: '+revocation.p_reason).length,1);
  console.log('PASS local company revocation authorization, stale identity denial, atomic vacancy closure, historical application retention and private audit evidence');
  console.log('PASS real populated company verification, vacancy approval, CV application, review, shortlist, interview and withdrawal');
 }catch{console.error('FAIL recruitment acceptance stage '+stage);throw Error('Real recruitment acceptance failed');}
 finally{
  // Only the disposable service role may remove protected fixture objects.
  // Exact random paths and guarded DB row cleanup precede synthetic Auth deletion.
  let clean=true;
  for(const [bucket,path] of [['employer-verification',verificationPath],['employer-verification',rejectedVerificationPath],['application-documents',cvPath],['application-documents',duplicateCvPath],...outcomes.map(o=>['application-documents',o.path])]){
   try{const key=env.PK_LOCAL_SERVICE_ROLE_KEY;const r=await call({token:key},'/storage/v1/object/'+bucket,'DELETE',{prefixes:[path]}, {},key);if(!r.ok)clean=false;
    const after=await call({token:key},'/storage/v1/object/authenticated/'+bucket+'/'+path,'GET',undefined,{},key);
    if(after.status!==404){if(after.status===400){const data=await after.json();if(String(data?.statusCode)!=='404'&&data?.code!=='NoSuchKey'&&data?.error!=='not_found')clean=false;}else clean=false;}}catch{clean=false;}
  }
  await db.cleanupBusiness({company,job,owner:employer.id,candidate:candidate.id,application,request,rejectedRequest,additionalApplications:[{id:duplicateApplication,applicant:candidate.id},...outcomes.map(o=>({id:o.id,applicant:o.actor.id}))]});
  if(!clean)throw Error('Business fixture object cleanup unconfirmed');
  console.log('PASS guarded recruitment fixture cleanup and independent PDF absence verification');
 }
}
// Confirm that tampered synthetic tokens do not confer API privileges.
// Use actual loopback provider-issued tokens and owner-scoped REST roles.
// The fixture-only verifier decodes claims ONLY after Auth accepts the exact
// token. Production must use the existing project-pinned getClaims verifier.
function localCommunicationAuthDependencies(env){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const call=(token,path)=>fetch(acceptanceURL(origin,path),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
 const verifyCredential=async token=>{
  const r=await call(token,'/auth/v1/user');if(r.status!==200)throw Error('Fixture Auth rejected token');
  const u=await r.json(),c=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  if(u.id!==c.sub||u.is_anonymous!==false||u.role!=='authenticated'||!['http://127.0.0.1:54321/auth/v1','http://localhost:54321/auth/v1'].includes(c.iss)||!(c.aud==='authenticated'||Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]==='authenticated'))throw Error('Fixture identity mismatch');
  return c;
 };
 const readRoles=async({credential,ownerId})=>{
  const r=await call(credential,'/rest/v1/user_roles?select=user_id,role&user_id=eq.'+ownerId+'&limit=5');
  assert.equal(r.status,200);const rows=await r.json();assert.ok(Array.isArray(rows)&&rows.every(x=>x.user_id===ownerId));
  return {ownerId,roles:rows.map(x=>x.role)};
 };
 return {verifyCredential,readRoles};
}
async function verifyCommunicationAuthContext(env,fixtures){
 const {createCommunicationAuthContext}=await import('../server/proposals/communication-auth-context.mjs');
 const {verifyCredential,readRoles}=localCommunicationAuthDependencies(env);
 const context=createCommunicationAuthContext({enabled:true,verifyCredential,readRoles});
 for(const role of ['candidate','employer','admin']){
  const identity=fixtures[role],s=await context(identity.token);
  assert.equal(s.ownerId,identity.id);assert.equal(s.role,role);assert.equal(s.verified,true);assert.equal(s.anonymous,false);
  assert.match(s.sessionId,uuid);
 }
 const parts=fixtures.candidate.token.split('.'),claims=JSON.parse(Buffer.from(parts[1],'base64url'));
 const altered=[parts[0],Buffer.from(JSON.stringify({...claims,sub:fixtures.admin.id})).toString('base64url'),parts[2]].join('.');
 await assert.rejects(()=>context(altered));await assert.rejects(()=>context('invalid.synthetic.token'));
 await assert.rejects(()=>createCommunicationAuthContext({enabled:true,verifyCredential,readRoles:async scope=>({ownerId:scope.ownerId,roles:['candidate','employer']})})(fixtures.candidate.token));
 await assert.rejects(()=>createCommunicationAuthContext({enabled:true,verifyCredential,readRoles:async()=>({ownerId:fixtures.employer.id,roles:['candidate']})})(fixtures.candidate.token));
 console.log('PASS communication Auth context: real local provider tokens, scoped role lookup, tampered credential and ambiguous role denial');
}
async function verifyCredentialBoundaries(env,fixtures){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const {candidate,employer,admin}=fixtures;
 const parts=candidate.token.split('.');assert.equal(parts.length,3);
 const claims=JSON.parse(Buffer.from(parts[1],'base64url'));
 assert.equal(claims.sub,candidate.id);assert.equal(claims.role,'authenticated');
 const altered=[parts[0],Buffer.from(JSON.stringify({...claims,role:'service_role'})).toString('base64url'),parts[2]].join('.');
 const changedSubject=[parts[0],Buffer.from(JSON.stringify({...claims,sub:admin.id})).toString('base64url'),parts[2]].join('.');
 const call=(token,path,body)=>fetch(acceptanceURL(origin,path),{method:body?'POST':'GET',headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
 const protectedPath='/rest/v1/rpc/admin_control_overview';
 for(const token of [altered,changedSubject,'invalid.synthetic.token']){
  const r=await call(token,protectedPath,{});
  assert.ok([401,403].includes(r.status),'Invalid token admitted or unexpected response');
 }
 for(const token of [null,candidate.token,employer.token]){
  const r=await call(token,protectedPath,{});
  assert.ok([401,403,404].includes(r.status),'Ordinary role admitted to admin RPC');
 }
 const legitimate=await call(admin.token,protectedPath,{});
 assert.equal(legitimate.status,200,'Positive admin control failed');
 console.log('PASS invalid signature, changed subject, role tampering and non-admin RPC denial');
}
// Real populated notification inbox and preferences, using only disposable identities.
async function verifyNotificationPrivacy(env,fixtures){
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 const {admin,candidate,employer}=fixtures,other=fixtures['storage-other'],id=randomUUID();
 const service={token:env.PK_LOCAL_SERVICE_ROLE_KEY};assert.ok(service.token&&service.token!==env.PK_TEST_PUBLISHABLE_KEY);
 const prefs='/rest/v1/notification_preferences?user_id=eq.'+candidate.id,notice='/rest/v1/notifications?id=eq.'+id;
 const call=(actor,path,method='GET',body)=>fetch(acceptanceURL(origin,path),{method,headers:{apikey:actor===service?service.token:env.PK_TEST_PUBLISHABLE_KEY,...(actor?{Authorization:'Bearer '+actor.token}:{}),Prefer:'return=representation',...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
 const one=async(actor,path,method='GET',body)=>{const r=await call(actor,path,method,body);assert.ok(r.ok,'Notification request failed '+r.status);const rows=await r.json();assert.ok(Array.isArray(rows)&&rows.length===1,'Expected one notification fixture row');return rows[0];};
 const denied=async r=>{if(r.status===200){assert.deepEqual(await r.json(),[]);}else assert.ok([401,403,404].includes(r.status),'Unexpected notification denial');};
 let stage='preferences';
 try{
  const initial=await one(candidate,prefs);assert.equal(initial.user_id,candidate.id);
  const change={email_enabled:false,push_enabled:false,in_app_enabled:true};
  const updated=await one(candidate,prefs,'PATCH',change);assert.ok(Object.entries(change).every(([k,v])=>updated[k]===v));
  for(const actor of [employer,other,null])await denied(await call(actor,prefs));
  await denied(await call(other,prefs,'PATCH',{email_enabled:true}));
  assert.equal((await one(candidate,prefs)).email_enabled,false);
  // Verify preference ownership, opt-out persistence and cross-account deletion denial.
  const otherPrefs='/rest/v1/notification_preferences?user_id=eq.'+other.id;
  const otherBefore=await one(other,otherPrefs);
  await denied(await call(candidate,prefs,'PATCH',{user_id:other.id}));
  await denied(await call(candidate,otherPrefs,'DELETE'));
  assert.deepEqual(await one(other,otherPrefs),otherBefore);
  assert.equal((await one(candidate,prefs)).user_id,candidate.id,'notification preference ownership reassignment');
  assert.equal((await one(candidate,prefs,'PATCH',{in_app_enabled:false})).in_app_enabled,false);
  assert.equal((await one(candidate,prefs)).in_app_enabled,false);
  assert.equal((await one(candidate,prefs,'PATCH',{in_app_enabled:true})).in_app_enabled,true);
  stage='inbox';
  const payload={id,user_id:candidate.id,title:'Synthetic release notice',message:'Disposable notification privacy check',type:'acceptance'};
  // Recovered ACL grants authenticated SELECT and column-level read_at update, not INSERT/DELETE, even for admin role.
  await denied(await call(admin,'/rest/v1/notifications','POST',payload));
  const created=await one(service,'/rest/v1/notifications','POST',payload);
  assert.equal(created.id,id);assert.equal(created.user_id,candidate.id);assert.equal(created.read_at,null);
  assert.equal((await one(candidate,notice)).id,id);
  for(const actor of [employer,other,null])await denied(await call(actor,notice));
  await denied(await call(other,notice,'PATCH',{read_at:new Date().toISOString()}));
  assert.equal((await one(candidate,notice)).read_at,null);
  await denied(await call(candidate,'/rest/v1/notifications','POST',{user_id:other.id,title:'Unauthorized synthetic notice',message:'Must be denied',type:'acceptance'}));
  stage='mark-read';
  await denied(await call(candidate,notice,'PATCH',{message:'Forbidden synthetic overwrite'}));
  assert.equal((await one(candidate,notice)).message,payload.message);
  await denied(await call(candidate,notice,'PATCH',{user_id:other.id}));
  await denied(await call(candidate,notice,'DELETE'));
  await denied(await call(admin,notice,'DELETE'));
  await denied(await call(other,notice,'DELETE'));
  const retained=await one(candidate,notice);
  assert.equal(retained.id,id);assert.equal(retained.user_id,candidate.id);
  assert.equal(retained.message,payload.message);assert.equal(retained.read_at,null);
  await denied(await call(other,notice));
  const read=await one(candidate,notice,'PATCH',{read_at:new Date().toISOString()});
  assert.ok(Number.isFinite(Date.parse(read.read_at)));assert.equal((await one(candidate,notice)).read_at,read.read_at);
  console.log('PASS real notification preference persistence, inbox ownership, preference isolation and opt-out persistence, recipient reassignment and deletion denial, admin direct insert denial, content immutability and read-state update');
 }catch{console.error('FAIL notification acceptance stage '+stage);throw Error('Notification acceptance failed');}
 finally{
  const r=await call(service,notice,'DELETE');assert.ok(r.ok,'Synthetic notification cleanup failed');
  const after=await call(service,notice);assert.equal(after.status,200);assert.deepEqual(await after.json(),[],'Synthetic notification cleanup unconfirmed');
 }
}
async function main(){
 assert.equal(process.argv[2],'--run-disposable-ci');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/develop/build-006-authentication');
 const s=JSON.parse(readFileSync(process.argv[3],'utf8'));
 const api=new URL(s.API_URL),db=new URL(s.DB_URL);
 assert.ok(['localhost','127.0.0.1'].includes(api.hostname)&&api.protocol==='http:'&&api.port==='54321'&&api.pathname==='/'&&!api.username&&!api.password&&!api.search&&!api.hash);
 assert.ok(['localhost','127.0.0.1'].includes(db.hostname)&&db.protocol==='postgresql:'&&db.port==='54322'&&db.username==='postgres'&&db.pathname==='/postgres'&&!db.search&&!db.hash);
 const env={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_LOCAL_PROVISION_OPT_IN:'fresh-synthetic-accounts-only',PK_LOCAL_DB_OPT_IN:'reviewed-local-schema-only',PK_LOCAL_RUN_OPT_IN:'run-admin-and-storage-acceptance',PK_TEST_PUBLISHABLE_KEY:s.ANON_KEY,PK_LOCAL_SERVICE_ROLE_KEY:s.SERVICE_ROLE_KEY,PK_LOCAL_DB_MARKER:process.env.PK_LOCAL_DB_MARKER};
 const dbAdapter=database(env);
 const adapter=createLocalSupabaseAuthAdapter({env,createClient:nativeAuthClient(env),database:dbAdapter});
 const browserWork=process.env.PK_LOCAL_BROWSER_OPT_IN==='real-disposable-browser-only'?async identity=>{
  const browserEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
  // Preserve the desktop empty-inbox baseline. Seed only the mobile disposable
  // candidate/employer browser, and delete exact fixture IDs even on failure.
  for(const viewport of ['1440,900','390,844']){
   const populated=viewport==='390,844'&&['candidate','employer'].includes(identity.role);
   if(!populated){await runAuthenticatedBrowser({env:browserEnv,identity,viewport});continue;}
   assert.equal(acceptanceOrigin(env).origin,'http://127.0.0.1:54321');
   assert.match(identity.id,uuid);assert.match(identity.email,emails);
   const key=env.PK_LOCAL_SERVICE_ROLE_KEY,origin=acceptanceOrigin(env);
   assert.equal(JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role,'service_role');
   const rows=Array.from({length:3},(_,i)=>({id:randomUUID(),user_id:identity.id,title:'Synthetic browser notice '+(i+1),message:'Disposable browser acceptance only',type:'acceptance'}));
   const path='/rest/v1/notifications?user_id=eq.'+identity.id+'&id=in.('+rows.map(r=>r.id).join(',')+')';
   const call=(target,method,body)=>fetch(acceptanceURL(origin,target),{method,headers:{apikey:key,Authorization:'Bearer '+key,Prefer:'return=representation',...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
   // The employer browser creates one marked company through authenticated UI.
   // The service key never enters the browser; cleanup is owner + exact name scoped.
   const companyName='Synthetic browser company '+identity.id;
   const companyPath='/rest/v1/companies?'+new URLSearchParams({owner_id:'eq.'+identity.id,name:'eq.'+companyName}).toString();
   if(identity.role==='employer'){
    const baseline=await call('/rest/v1/companies?owner_id=eq.'+identity.id,'GET');assert.ok(baseline.ok);assert.deepEqual(await baseline.json(),[],'Employer browser fixture must start without companies');
   }
   try{
    const inserted=await call('/rest/v1/notifications','POST',rows);assert.ok(inserted.ok,'Browser notification fixture insert failed');
    const records=await inserted.json();assert.equal(records.length,3);assert.ok(records.every(record=>rows.some(row=>row.id===record.id&&row.user_id===record.user_id)&&record.read_at===null));
    await runAuthenticatedBrowser({env:browserEnv,identity,viewport,populated:true});
    const result=await call(path,'GET');assert.ok(result.ok);const read=await result.json();assert.equal(read.length,3);assert.ok(read.every(record=>record.user_id===identity.id&&Number.isFinite(Date.parse(record.read_at))));
    console.log('PASS browser-created read state confirmed by disposable fixture verification');
    if(identity.role==='employer'){
     const result=await call(companyPath,'GET');assert.ok(result.ok);const companies=await result.json();assert.equal(companies.length,1);
     const company=companies[0];assert.match(company.id,uuid);assert.equal(company.owner_id,identity.id);assert.equal(company.name,companyName);assert.equal(company.description,'Disposable employer profile updated');assert.equal(company.industry,'Engineering');assert.equal(company.address,'Phnom Penh');assert.equal(company.website,'https://example.invalid');
     console.log('PASS browser-created employer company and edited fields independently confirmed');
     const verification=await call('/rest/v1/employer_verifications?company_id=eq.'+company.id+'&employer_id=eq.'+identity.id,'GET');
     assert.ok(verification.ok);const requests=await verification.json();assert.equal(requests.length,1);
     const request=requests[0];assert.match(request.id,uuid);assert.equal(request.status,'pending');assert.equal(request.company_id,company.id);assert.equal(request.employer_id,identity.id);
     const pdfPath=identity.id+'/'+company.id+'/'+request.id+'.pdf';assert.equal(request.document_path,pdfPath);
     const pdf=await call('/storage/v1/object/authenticated/employer-verification/'+pdfPath,'GET');assert.equal(pdf.status,200);
     const bytes=Buffer.from(await pdf.arrayBuffer());assert.ok(bytes.length<=10485760&&bytes.toString('utf8').startsWith('%PDF-1.4')&&bytes.toString('utf8').includes('Synthetic acceptance only'));
     const publicRead=await fetch(acceptanceURL(origin,'/storage/v1/object/public/employer-verification/'+pdfPath),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
     assert.ok([400,401,403,404].includes(publicRead.status),'Confidential verification PDF publicly accessible');
     // Also probe the private authenticated route without a user session.
     const anonymousPrivateRead=await fetch(acceptanceURL(origin,'/storage/v1/object/authenticated/employer-verification/'+pdfPath),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
     assert.ok([400,401,403,404].includes(anonymousPrivateRead.status),'Anonymous caller accessed confidential verification PDF through authenticated route');
     console.log('PASS anonymous private verification document access denied');
     // The authenticated browser created a real pending record. Independently
     // verify that the anonymous API cannot enumerate the confidential request.
     const anonymousRequest=await fetch(acceptanceURL(origin,'/rest/v1/employer_verifications?id=eq.'+request.id+'&select=id,document_path'),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
     if(anonymousRequest.status===200)assert.deepEqual(await anonymousRequest.json(),[],'Anonymous verification metadata exposed');
     else assert.ok([401,403].includes(anonymousRequest.status),'Unexpected anonymous verification response');
     console.log('PASS anonymous browser-created verification metadata denied');
     // A private object must also be absent from anonymous folder enumeration.
     const anonymousListing=await fetch(acceptanceURL(origin,'/storage/v1/object/list/employer-verification'),{method:'POST',headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({prefix:identity.id+'/'+company.id,limit:10,offset:0}),redirect:'error',signal:AbortSignal.timeout(20000)});
     if(anonymousListing.status===200)assert.deepEqual(await anonymousListing.json(),[],'Anonymous verification folder listing exposed');
     else assert.ok([400,401,403,404].includes(anonymousListing.status),'Unexpected anonymous verification listing response');
     console.log('PASS anonymous verification folder enumeration denied');
     console.log('PASS browser-created pending verification, private PDF and duplicate suppression independently confirmed');
    }
   }finally{
    try{
     if(identity.role==='employer'){
      const result=await call(companyPath,'GET');assert.ok(result.ok);const companies=await result.json();assert.ok(companies.length<=1&&companies.every(c=>uuid.test(c.id)&&c.owner_id===identity.id&&c.name===companyName),'Unexpected browser company cleanup scope');
      if(companies.length){
       const company=companies[0],prefix=identity.id+'/'+company.id;
       // Enumerate only the fresh synthetic company's exact folder, including
       // any orphan left by an interrupted upload; do not delete arbitrary files.
       const list=async()=>{const response=await call('/storage/v1/object/list/employer-verification','POST',{prefix,limit:10,offset:0});assert.ok(response.ok,'Browser verification listing failed');const objects=await response.json();assert.ok(Array.isArray(objects)&&objects.length<10&&objects.every(o=>typeof o.name==='string'&&uuid.test(o.name.slice(0,-4))&&o.name.endsWith('.pdf')),'Unexpected browser verification objects');return objects;};
       const objects=await list();
       if(objects.length){const deleted=await call('/storage/v1/object/employer-verification','DELETE',{prefixes:objects.map(o=>prefix+'/'+o.name)});assert.ok(deleted.ok,'Browser verification file cleanup failed');}
       assert.deepEqual(await list(),[],'Browser verification file cleanup unconfirmed');
       await dbAdapter.cleanupBrowserVerification({company:company.id,owner:identity.id});
       const removed=await call(companyPath+'&id=eq.'+company.id,'DELETE');assert.ok(removed.ok,'Browser company cleanup failed');
      }
      const remaining=await call(companyPath,'GET');assert.ok(remaining.ok);assert.deepEqual(await remaining.json(),[],'Browser company cleanup unconfirmed');
     }
    }finally{
     const removed=await call(path,'DELETE');assert.ok(removed.ok,'Browser notification cleanup failed');
     const remaining=await call(path,'GET');assert.ok(remaining.ok);assert.deepEqual(await remaining.json(),[],'Browser notification cleanup unconfirmed');
    }
   }
  }
 }:undefined;
 if(browserWork)env.PK_LOCAL_BROWSER_OPT_IN='real-disposable-browser-only';
 await withLocalFixtures({env,adapter,browserWork,work:async fixtures=>{console.log('PASS five synthetic identities, login and exact role verification');await runFixtureHarnesses({env,fixtures});await verifyCredentialBoundaries(env,fixtures);await verifyCommunicationAuthContext(env,fixtures);await verifyPopulatedProfiles(env,fixtures);await verifyRecruitment(env,fixtures,dbAdapter);await verifyNotificationPrivacy(env,fixtures);}});
 console.log('PASS real local Auth, administrator REST, private CV Storage and synthetic cleanup');
}
try{await main();}catch{console.error('Disposable integrated acceptance failed; credentials and raw responses withheld.');process.exitCode=1;}
