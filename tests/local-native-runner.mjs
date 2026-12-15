// Disposable CI runner. No npm dependencies, remote database connections or hosted credentials.
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {appendFileSync,readFileSync} from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import {acceptanceOrigin,acceptanceURL} from './acceptance-origin.mjs';
import {nativeAuthClient} from './local-native-auth.mjs';
import {createLocalSupabaseAuthAdapter} from './local-supabase-auth-adapter.mjs';
import {withLocalFixtures} from './local-fixture-provisioning.mjs';
import {runFixtureHarnesses} from './local-acceptance-runner.mjs';
import {runAuthenticatedBrowser} from './local-authenticated-browser.mjs';
import {verifyCandidateAlertCloudRuntime} from './candidate-alert-cloud-runtime.mjs';
import {captureNativeRecoveryWithDependencies} from './v1-069-recovery-dependencies.mjs';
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
 // Only the disposable container's provisioning connection performs these fixed
 // membership operations. Schema installation and assertions use postgres;
 // application operations still SET ROLE to their restricted fixture caller.
 const owners='pkaa_tg_account_owner,pkaa_tg_replay_owner';
 const asInstaller='SET SESSION AUTHORIZATION postgres;';
 const asProvisioner=command=>'SET SESSION AUTHORIZATION supabase_admin; '+command+' '+asInstaller;
 function readFoundationStage(name){
  const source=readFileSync(new URL('../database/review/'+name+'.sql',import.meta.url),'utf8');
  if(name!=='telegram-account-foundation-execution')return source;
  const boundary='do $guard$';
  assert.equal(source.split(boundary).length,2,'Expected one final composition guard');
  const release=asProvisioner('REVOKE '+owners+' FROM postgres RESTRICT;');
  return source.replace(boundary,()=>release+'\n'+boundary);
 }
 function fixtureAccountGrants(source){
  // The reviewed fixture explicitly brackets its EXECUTE grants with SET
  // membership. Give only that temporary SET option after installer closure.
  const owner='pkaa_tg_account_owner';
  return source.replaceAll('GRANT '+owner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;',
   ()=>asProvisioner('GRANT '+owner+' TO postgres WITH ADMIN FALSE, SET TRUE, INHERIT FALSE;'))
   .replaceAll('REVOKE '+owner+' FROM CURRENT_USER;',
    ()=>asProvisioner('REVOKE '+owner+' FROM postgres RESTRICT;'))
   .replace('REVOKE pkaa_fixture_tg_foundation_exec FROM CURRENT_USER;',statement=>
    statement+' '+asProvisioner('REVOKE pkaa_fixture_tg_foundation_exec FROM postgres RESTRICT;'))
   .replace('DROP ROLE pkaa_fixture_tg_foundation_exec;',()=>
    asProvisioner('DROP ROLE pkaa_fixture_tg_foundation_exec;'));
 }
 function provisionFixture(input){
  assert.ok(input.includes(guard),'Disposable marker check required');
  return execFileSync('docker',['exec','-i',container,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{
   input:asInstaller+'\n'+input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:262144
  });
 }
 let verified=false;
 return {
  async assertIsolated(url){assert.equal(url,origin.origin);sql('');verified=true;return true;},
  async observeRecruitmentCapacity(){
   assert.ok(verified);
   // Fixed allowlist, aggregate physical sizes only; never inspect row contents.
   const tables=['jobs','companies','applications','saved_jobs','user_roles','application_documents'];
   const query="SELECT coalesce(json_agg(row_to_json(s) ORDER BY s.relation),'[]'::json) FROM (SELECT c.relname AS relation,pg_table_size(c.oid) AS table_bytes,pg_indexes_size(c.oid) AS index_bytes,pg_total_relation_size(c.oid) AS total_bytes FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN ("+tables.map(n=>"'"+n+"'").join(',')+")) s";
   let rows;
   try{
    const output=execFileSync('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN READ ONLY; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+' END $fixture$; '+query+'; ROLLBACK;',env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:15000,maxBuffer:65536});
    rows=JSON.parse(output);
   }catch{throw Error('Disposable recruitment capacity observation failed');}
   assert.ok(Array.isArray(rows));
   assert.deepEqual(rows.map(row=>row.relation).sort(),[...tables].sort(),'Capacity inventory mismatch');
   const totals={table_bytes:0,index_bytes:0,total_bytes:0};
   for(const row of rows)for(const key of Object.keys(totals)){
    assert.ok(Number.isSafeInteger(row[key])&&row[key]>=0,'Invalid capacity observation');
    totals[key]+=row[key];
    assert.ok(Number.isSafeInteger(totals[key]),'Capacity total overflow');
   }
   console.log('Local recruitment capacity observation '+JSON.stringify({scope:'populated-disposable-relations-only',relations:rows,totals,limitations:'Excludes other relations, WAL, provider backups, file contents, bandwidth and hosted quotas; not a capacity forecast.'}));
  },
  async observeRecruitmentPlans({job,application}){
   assert.ok(verified);for(const id of [job,application])assert.match(id,uuid);
   const queries=[
    ['public-vacancy-list',"SELECT j.id,j.published_at FROM public.jobs j JOIN public.companies c ON c.id=j.company_id AND c.owner_id=j.created_by WHERE j.status='approved' AND c.verification_status='verified' AND (j.expires_at IS NULL OR j.expires_at>statement_timestamp()) ORDER BY j.published_at DESC NULLS LAST,j.id ASC LIMIT 51"],
    ['vacancy-point-read',"SELECT id,status FROM public.jobs WHERE id='"+job+"'::uuid"],
    ['application-point-read',"SELECT id,status FROM public.applications WHERE id='"+application+"'::uuid"]
   ];
   // Planner estimates only, using privileged local catalog context, not
   // PostgREST/RLS execution plans or production workload measurements.
   for(const [name,query] of queries){
    let result;
    try{
     const output=execFileSync('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN READ ONLY; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+' END $fixture$; EXPLAIN (FORMAT JSON) '+query+'; ROLLBACK;',env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:15000,maxBuffer:1024*1024});
     result=JSON.parse(output);
    }catch{throw Error('Disposable query plan observation failed: '+name);}
    assert.ok(Array.isArray(result)&&result.length===1&&result[0].Plan);
    const nodes=[];
    function visit(plan){
     assert.ok(typeof plan['Node Type']==='string'&&Number.isFinite(plan['Total Cost'])&&Number.isFinite(plan['Plan Rows']));
     nodes.push({node:plan['Node Type'],relation:plan['Relation Name']??null,index:plan['Index Name']??null,estimatedRows:plan['Plan Rows'],estimatedCost:plan['Total Cost']});
     for(const child of plan.Plans??[])visit(child);
    }
    visit(result[0].Plan);
    console.log('Local recruitment plan observation '+JSON.stringify({name,scope:'privileged-local-estimate-only',nodes}));
   }
  },
  // Future populated approval scenario: only the exact synthetic review may
  // be removed. This never changes the hosted schema or review permissions.
  async verifyBrowserPublicationEvidence({company,owner,job,reviewer}){
   assert.ok(verified);for(const id of [company,owner,job,reviewer])assert.match(id,uuid);assert.notEqual(owner,reviewer);
   const q=x=>"'"+x+"'::uuid";
   sql("IF (SELECT count(*) FROM public.job_review_events v JOIN public.audit_evidence_register e ON e.source='vacancy' AND e.event_id=v.id AND e.action=v.action AND e.event_at=v.created_at JOIN public.jobs j ON j.id=v.job_id JOIN public.companies c ON c.id=j.company_id WHERE j.id="+q(job)+" AND j.company_id="+q(company)+" AND j.created_by="+q(owner)+" AND j.title='Synthetic browser vacancy "+owner+"' AND j.status='approved' AND c.owner_id="+q(owner)+" AND c.name='Synthetic browser company "+owner+"' AND c.verification_status='verified' AND v.reviewer_id="+q(reviewer)+" AND v.action='approved' AND v.notes='Synthetic browser vacancy approval')<>1 OR (SELECT count(*) FROM public.job_review_events WHERE job_id="+q(job)+")<>1 THEN RAISE EXCEPTION 'Browser vacancy publication audit missing or duplicated'; END IF;");
  },
  async cleanupBrowserCandidateApplication({company,owner,job,candidate,email}){
   assert.ok(verified);for(const id of [company,owner,job,candidate])assert.match(id,uuid);
   assert.match(email,/^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example[.]invalid$/);
   assert.notEqual(candidate,owner);
   const q=x=>"'"+x+"'::uuid";
   sql("IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id="+q(candidate)+" AND email='"+email+"') OR NOT EXISTS (SELECT 1 FROM public.jobs WHERE id="+q(job)+" AND company_id="+q(company)+" AND created_by="+q(owner)+" AND title='Synthetic browser vacancy "+owner+"' AND status='approved') THEN RAISE EXCEPTION 'Unexpected browser application cleanup scope'; END IF; "+
   "IF (SELECT count(*) FROM public.applications WHERE applicant_id="+q(candidate)+")>1 OR EXISTS (SELECT 1 FROM public.applications WHERE applicant_id="+q(candidate)+" AND (job_id IS DISTINCT FROM "+q(job)+" OR company_id IS DISTINCT FROM "+q(company)+" OR status<>'submitted' OR cover_letter IS DISTINCT FROM 'Synthetic candidate AI browser positive submission')) THEN RAISE EXCEPTION 'Unexpected browser application fixture'; END IF; "+
   "DELETE FROM public.applications WHERE applicant_id="+q(candidate)+" AND job_id="+q(job)+" AND company_id="+q(company)+" AND status='submitted' AND cover_letter='Synthetic candidate AI browser positive submission'; IF EXISTS (SELECT 1 FROM public.applications WHERE applicant_id="+q(candidate)+") THEN RAISE EXCEPTION 'Browser application cleanup incomplete'; END IF;");
  },
  async cleanupBrowserPublishedVacancy({company,owner,job,reviewer}){
   assert.ok(verified);for(const id of [company,owner,job,reviewer])assert.match(id,uuid);
   const q=x=>"'"+x+"'::uuid";
   sql("IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id="+q(company)+" AND owner_id="+q(owner)+" AND name='Synthetic browser company "+owner+"') OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id="+q(reviewer)+" AND email ~ '^pkaajobs-admin-test-admin-[0-9a-f-]{36}@example[.]invalid$') THEN RAISE EXCEPTION 'Unexpected browser publication scope'; END IF; "+
   "IF EXISTS (SELECT 1 FROM public.jobs WHERE id="+q(job)+" AND (company_id IS DISTINCT FROM "+q(company)+" OR created_by<>"+q(owner)+" OR title<>'Synthetic browser vacancy "+owner+"' OR status NOT IN ('draft','pending','approved'))) OR EXISTS (SELECT 1 FROM public.job_review_events WHERE job_id="+q(job)+" AND (reviewer_id IS DISTINCT FROM "+q(reviewer)+" OR action<>'approved' OR notes IS DISTINCT FROM 'Synthetic browser vacancy approval')) OR (SELECT count(*) FROM public.job_review_events WHERE job_id="+q(job)+")>1 THEN RAISE EXCEPTION 'Unexpected browser publication fixture'; END IF; "+
   "IF EXISTS (SELECT 1 FROM public.jobs WHERE id="+q(job)+" AND status='approved') AND NOT EXISTS (SELECT 1 FROM public.job_review_events WHERE job_id="+q(job)+" AND reviewer_id="+q(reviewer)+" AND action='approved' AND notes='Synthetic browser vacancy approval') THEN RAISE EXCEPTION 'Unconfirmed browser publication'; END IF; "+
   "DELETE FROM public.audit_evidence_register e USING public.job_review_events v WHERE v.job_id="+q(job)+" AND v.reviewer_id="+q(reviewer)+" AND v.action='approved' AND v.notes='Synthetic browser vacancy approval' AND e.source='vacancy' AND e.event_id=v.id AND e.action=v.action AND e.event_at=v.created_at; "+
   "IF EXISTS (SELECT 1 FROM public.audit_evidence_register e JOIN public.job_review_events v ON e.source='vacancy' AND e.event_id=v.id WHERE v.job_id="+q(job)+") THEN RAISE EXCEPTION 'Browser publication evidence cleanup incomplete'; END IF; "+
   "DELETE FROM public.jobs WHERE id="+q(job)+" AND company_id="+q(company)+" AND created_by="+q(owner)+" AND status='approved' AND title='Synthetic browser vacancy "+owner+"'; IF EXISTS (SELECT 1 FROM public.jobs WHERE id="+q(job)+" AND status='approved') OR EXISTS (SELECT 1 FROM public.job_review_events WHERE job_id="+q(job)+") THEN RAISE EXCEPTION 'Browser publication cleanup incomplete'; END IF;");
  },
  async verifyBrowserApprovalEvidence({company,owner,request,reviewer}){
   assert.ok(verified);for(const id of [company,owner,request,reviewer])assert.match(id,uuid);
   assert.notEqual(owner,reviewer);
   const q=x=>"'"+x+"'::uuid";
   sql("IF (SELECT count(*) FROM public.audit_evidence_register e JOIN public.employer_verifications v ON v.id=e.event_id JOIN public.companies c ON c.id=v.company_id WHERE e.source='company_review' AND e.event_id="+q(request)+" AND e.action='approved' AND e.event_at=v.reviewed_at AND v.company_id="+q(company)+" AND v.employer_id="+q(owner)+" AND v.reviewed_by="+q(reviewer)+" AND v.status='approved' AND v.notes='Synthetic browser company approval' AND c.owner_id="+q(owner)+" AND c.verification_status='verified' AND c.name='Synthetic browser company "+owner+"')<>1 THEN RAISE EXCEPTION 'Browser approval audit evidence missing'; END IF;");
  },
  async cleanupBrowserApprovedVerification({company,owner,request,reviewer}){
   assert.ok(verified);for(const id of [company,owner,request,reviewer])assert.match(id,uuid);
   const q=x=>"'"+x+"'::uuid";
   sql("IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id="+q(company)+" AND owner_id="+q(owner)+" AND name='Synthetic browser company "+owner+"') OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id="+q(reviewer)+" AND email ~ '^pkaajobs-admin-test-admin-[0-9a-f-]{36}@example[.]invalid$') THEN RAISE EXCEPTION 'Unexpected browser review scope'; END IF; "+
    "IF EXISTS (SELECT 1 FROM public.employer_verifications WHERE id="+q(request)+" AND (company_id<>"+q(company)+" OR employer_id<>"+q(owner)+" OR document_path IS DISTINCT FROM employer_id::text||'/'||company_id::text||'/'||id::text||'.pdf' OR NOT (status='pending' OR (status='approved' AND reviewed_by IS NOT DISTINCT FROM "+q(reviewer)+" AND notes IS NOT DISTINCT FROM 'Synthetic browser company approval')))) THEN RAISE EXCEPTION 'Unexpected browser review record'; END IF; "+
    "DELETE FROM public.audit_evidence_register e WHERE e.source='company_review' AND e.event_id="+q(request)+" AND e.action='approved' AND EXISTS (SELECT 1 FROM public.employer_verifications v WHERE v.id=e.event_id AND v.company_id="+q(company)+" AND v.employer_id="+q(owner)+" AND v.status='approved' AND v.reviewed_by="+q(reviewer)+" AND v.notes='Synthetic browser company approval' AND v.reviewed_at=e.event_at); "+
    "DELETE FROM public.employer_verifications WHERE id="+q(request)+" AND company_id="+q(company)+" AND employer_id="+q(owner)+" AND status='approved' AND reviewed_by="+q(reviewer)+" AND notes='Synthetic browser company approval'; IF EXISTS (SELECT 1 FROM public.employer_verifications WHERE id="+q(request)+" AND status<>'pending') OR EXISTS (SELECT 1 FROM public.audit_evidence_register WHERE source='company_review' AND event_id="+q(request)+") THEN RAISE EXCEPTION 'Browser review cleanup incomplete'; END IF;");
  },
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
  async verifyDailySlotConcurrency(actor,identities){
   console.log('Daily slot acceptance phase=fixture-identity');
   assert.ok(verified);assert.match(actor,uuid);
   assert.equal(identities?.admin?.id,actor);assert.match(identities?.candidate?.id,uuid);assert.match(identities?.employer?.id,uuid);

   // Exercise the exact inactive rate-limit proposal with real local Auth
   // claims. Roll back both the schema and counters; never install a live gate.
   {
    console.log('Daily slot acceptance phase=rate-credential-verification');
    const {verifyCredential:verifyRateCredential}=localCommunicationAuthDependencies(env);
    console.log('Daily slot acceptance phase=rate-credential-claims');
    const adminClaims=await verifyRateCredential(identities.admin.token),candidateClaims=await verifyRateCredential(identities.candidate.token);
    for(const [claims,identity] of [[adminClaims,identities.admin],[candidateClaims,identities.candidate]]){
     assert.equal(claims.sub,identity.id);assert.match(claims.sub,uuid);assert.match(claims.session_id,uuid);assert.equal(claims.role,'authenticated');assert.equal(claims.is_anonymous,false);
    }
    const gate=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
    const start=gate.indexOf('create table private.account_access_state'),end=gate.indexOf('-- Restrictive policies intersect',start);
    assert.ok(start>=0&&end>start);
    const rate=readFileSync(new URL('../database/proposals/account-access-rate-limit.sql',import.meta.url),'utf8').trim();
    assert.ok(rate.startsWith('/*')&&rate.endsWith('*/')&&rate.includes('create function private.consume_account_access_rate_limit()'));
    const identitySql=claims=>`PERFORM set_config('request.jwt.claims','${JSON.stringify({sub:claims.sub,session_id:claims.session_id,role:'authenticated',is_anonymous:false})}',true);
     PERFORM set_config('request.jwt.claim.sub','${claims.sub}',true);PERFORM set_config('request.jwt.claim.role','authenticated',true);`;
    const test=`DO $rate_fixture$
     DECLARE bucket timestamptz; accepted boolean; verified_window boolean:=false; i integer; attempt integer; r text;
     BEGIN
      ${identitySql(candidateClaims)}
      BEGIN
       PERFORM private.consume_account_access_rate_limit();RAISE EXCEPTION 'Nonadministrator rate debit accepted';
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      IF EXISTS(SELECT 1 FROM private.account_access_rate_limits) THEN RAISE EXCEPTION 'Unauthorized debit persisted'; END IF;
      ${identitySql(adminClaims)}
      IF NOT private.account_access_allowed() OR NOT private.is_admin() THEN RAISE EXCEPTION 'Synthetic administrator not authorized'; END IF;
      -- Retry only the test setup if the real UTC minute rolls over mid-check.
      FOR attempt IN 1..3 LOOP
       DELETE FROM private.account_access_rate_limits WHERE actor_id='${actor}'::uuid;
       bucket:=date_trunc('minute',clock_timestamp(),'UTC');
       FOR i IN 1..11 LOOP
        accepted:=private.consume_account_access_rate_limit();
        IF date_trunc('minute',clock_timestamp(),'UTC')<>bucket THEN EXIT; END IF;
        IF accepted IS DISTINCT FROM (i<=10) THEN RAISE EXCEPTION 'Fixed window debit mismatch'; END IF;
       END LOOP;
       IF date_trunc('minute',clock_timestamp(),'UTC')=bucket THEN
        IF NOT EXISTS(SELECT 1 FROM private.account_access_rate_limits WHERE actor_id='${actor}' AND window_start=bucket AND request_count=10) THEN RAISE EXCEPTION 'Rate counter mismatch'; END IF;
        verified_window:=true;EXIT;
       END IF;
      END LOOP;
      IF NOT verified_window THEN RAISE EXCEPTION 'Rate window verification incomplete'; END IF;
      UPDATE private.account_access_rate_limits SET window_start=date_trunc('minute',clock_timestamp(),'UTC')-interval '1 minute' WHERE actor_id='${actor}';
      -- Separate the volatile mutation from the persisted-state query so the
      -- latter uses a fresh command snapshot and cannot observe the old counter.
      accepted:=private.consume_account_access_rate_limit();
      IF accepted IS DISTINCT FROM true THEN RAISE EXCEPTION 'Rate window renewal failed'; END IF;
      IF NOT EXISTS(SELECT 1 FROM private.account_access_rate_limits WHERE actor_id='${actor}' AND request_count=1) THEN RAISE EXCEPTION 'Rate window renewal failed'; END IF;
      -- A stored future bucket must remain intact if the wall clock regresses.
      bucket:=date_trunc('minute',clock_timestamp(),'UTC')+interval '2 hours';
      UPDATE private.account_access_rate_limits SET window_start=bucket,request_count=9 WHERE actor_id='${actor}';
      accepted:=private.consume_account_access_rate_limit();
      IF accepted IS DISTINCT FROM false THEN RAISE EXCEPTION 'Future rate window admitted'; END IF;
      IF NOT EXISTS(SELECT 1 FROM private.account_access_rate_limits WHERE actor_id='${actor}' AND window_start=bucket AND request_count=9) THEN RAISE EXCEPTION 'Future rate window changed'; END IF;
      FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
       IF has_table_privilege(r,'private.account_access_rate_limits','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r,'private.account_access_rate_limits','SELECT,INSERT,UPDATE,REFERENCES') OR has_function_privilege(r,'private.consume_account_access_rate_limit()','EXECUTE') THEN RAISE EXCEPTION 'Unexpected rate limit API privilege'; END IF;
      END LOOP;
     END $rate_fixture$;`;
    const absentRate="IF to_regclass('private.account_access_state') IS NOT NULL OR to_regclass('private.account_access_rate_limits') IS NOT NULL OR to_regprocedure('private.consume_account_access_rate_limit()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected rate fixture schema'; END IF;";
    console.log('Daily slot acceptance phase=rate-transaction');
    try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:'BEGIN; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+absentRate+' END $fixture$;\n'+gate.slice(start,end)+'\n'+rate.slice(2,-2)+'\n'+test+'\nROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:20000});}
    catch(error){
     // Log only SQLSTATE and a fixed fixture category, not SQL, JWTs or raw errors.
     const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
     const categories=['Unexpected rate fixture schema','Nonadministrator rate debit accepted','Unauthorized debit persisted','Synthetic administrator not authorized','Fixed window debit mismatch','Rate counter mismatch','Rate window verification incomplete','Rate window renewal failed','Future rate window admitted','Future rate window changed','Unexpected rate limit API privilege'];
     const category=categories.find(label=>String(error?.stderr??'').includes('P0001: '+label));
     console.error('Administrator rate-limit fixture failure sqlstate='+(state??'unknown')+' category='+(category??'unclassified'));
     throw Error('Disposable administrator rate-limit fixture failed');
    }
    sql(absentRate);
    console.log('PASS real PostgreSQL administrator rate-limit fixture: verified Auth claims, ten debits, eleventh denied, window renewal, nonadmin denial and schema rollback');
   }

   // Separate committed scratch schema, because independent connections cannot
   // see the uncommitted review schema in verifyDailySlotSchema.
   const schema='pkaa_slot_fixture_'+randomUUID().replaceAll('-','');
   const review=readFileSync(new URL('../database/review/vacancy-import-review.sql',import.meta.url),'utf8');
   assert.ok(review.startsWith('-- REVIEW ONLY.')&&review.includes('create table private.vacancy_sync_daily_slots'));
   const ddl=review.replace(/^begin;$/m,'').replace(/^commit;\s*$/m,'').replaceAll('private.',schema+'.');
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const prefix='BEGIN; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n';
   const runSync=body=>execFileSync('docker',args,{input:prefix+body+'\nCOMMIT;',env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:15000,maxBuffer:65536});
   const revision=randomUUID(),batchA=randomUUID(),batchB=randomUUID(),stamp="'2026-12-04 10:05:00+00'::timestamptz";
   const setup=`
   CREATE SCHEMA ${schema};
   REVOKE ALL ON SCHEMA ${schema} FROM public,anon,authenticated,service_role;
   ${ddl}
   DO $actor$ BEGIN IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id='${actor}'::uuid AND email ~ '^pkaajobs-admin-test-admin-[0-9a-f-]{36}@example[.]invalid$') THEN RAISE EXCEPTION 'Synthetic actor missing'; END IF; END $actor$;
   INSERT INTO ${schema}.vacancy_import_sources(source_id,origin,permission_reference,permission_through,recorded_by) VALUES ('fixture-race','https://example.invalid','synthetic','2026-12-04','${actor}');
   INSERT INTO ${schema}.vacancy_import_feed_configs(source_id,feed_url) VALUES ('fixture-race','https://example.invalid/feed');
   INSERT INTO ${schema}.vacancy_sync_schedules(source_id,revision,utc_minute) VALUES ('fixture-race','${revision}',600);
   INSERT INTO ${schema}.vacancy_sync_schedule_events(event_id,source_id,actor_id,next_enabled,next_utc_minute) VALUES ('${revision}','fixture-race','${actor}',false,600);
   `;
   function compete(batch,terminal=false){
    const date=terminal?'2026-12-05':'2026-12-04',started=terminal?"("+stamp+"+interval '1 day')":stamp;
    // Terminal attempts bypass the unresolved-source index, independently
    // exercising the daily slot primary key under concurrent writes.
    const body=`INSERT INTO ${schema}.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at,state,finished_at) VALUES ('${batch}','fixture-race','${actor}',${started},'${terminal?'empty':'reserved'}',${terminal?started:'NULL'});
    INSERT INTO ${schema}.vacancy_sync_daily_slots VALUES ('fixture-race','${date}','${batch}','${revision}',${started});
    SELECT pg_sleep(1);`;
    return competeSql(body);
   }
   function competeSql(body){
    return new Promise(resolve=>{
     const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:15000,maxBuffer:65536},(error,stdout,stderr)=>{
      const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
      resolve({ok:!error,state});
     });
     child.stdin.on('error',()=>{});child.stdin.end(prefix+body+'\nCOMMIT;');
    });
   }
   try{
    console.log('Daily slot acceptance phase=scratch-schema-install');
    runSync(setup);

    // Committed scratch-only copy of the rate proposal for independent connections.
    // Keep the real Foundation administrator predicate and verified Auth claims.
    {
     const {verifyCredential}=localCommunicationAuthDependencies(env),claims=await verifyCredential(identities.admin.token);
     assert.equal(claims.sub,actor);assert.match(claims.session_id,uuid);assert.equal(claims.role,'authenticated');assert.equal(claims.is_anonymous,false);
     const gate=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
     const gateStart=gate.indexOf('create table private.account_access_state'),gateEnd=gate.indexOf('-- Restrictive policies intersect',gateStart);
     assert.ok(gateStart>=0&&gateEnd>gateStart);
     const rate=readFileSync(new URL('../database/proposals/account-access-rate-limit.sql',import.meta.url),'utf8').trim();
     assert.ok(rate.startsWith('/*')&&rate.endsWith('*/')&&rate.includes('create function private.consume_account_access_rate_limit()'));
     const relocate=ddl=>ddl.replaceAll('private.account_access_state',schema+'.account_access_state').replaceAll('private.account_access_allowed',schema+'.account_access_allowed').replaceAll('private.account_access_rate_limits',schema+'.account_access_rate_limits').replaceAll('private.consume_account_access_rate_limit',schema+'.consume_account_access_rate_limit');
     runSync(relocate(gate.slice(gateStart,gateEnd)+'\n'+rate.slice(2,-2)));
     const counters=schema+'.account_access_rate_limits',debit=schema+'.consume_account_access_rate_limit()';
     const identity=`DO $rate_identity$ BEGIN
      PERFORM set_config('request.jwt.claims','${JSON.stringify({sub:claims.sub,session_id:claims.session_id,role:'authenticated',is_anonymous:false})}',true);
      PERFORM set_config('request.jwt.claim.sub','${actor}',true);
      PERFORM set_config('request.jwt.claim.role','authenticated',true);
      END $rate_identity$;\n`;
     const minute="floor(extract(epoch from clock_timestamp())/60)::bigint";
     const runDebit=()=>new Promise((resolve,reject)=>{
      const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:15000,maxBuffer:65536},(error,stdout)=>{
       if(error){const state=String(error.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Concurrent rate debit failure sqlstate='+(state??'unknown'));reject(Error('Concurrent rate debit transaction failed'));return;}
       const lines=stdout.trim().split(/\s+/);if(lines.length!==1||!['t','f'].includes(lines[0])){reject(Error('Unexpected rate debit output'));return;}
       resolve(lines[0]);
      });
      child.stdin.on('error',()=>{});child.stdin.end(prefix+identity+'SELECT '+debit+'; DO $rate_hold$ BEGIN PERFORM pg_sleep(1); END $rate_hold$;\nCOMMIT;');
     });

     // Independently commit a stale exhausted counter, renew it on a second
     // connection, then inspect the committed result on a third connection.
     // This avoids the single-command snapshot that caused the earlier failure.
     console.log('Daily slot acceptance phase=committed-rate-renewal');
     let renewalVerified=false;
     for(let attempt=0;attempt<3;attempt++){
      const oldBucket=runSync(`DELETE FROM ${counters}; INSERT INTO ${counters}(actor_id,window_start,request_count) VALUES ('${actor}',date_trunc('minute',clock_timestamp(),'UTC')-interval '1 minute',10) RETURNING floor(extract(epoch from window_start)/60)::bigint;`).trim();
      assert.match(oldBucket,/^\d+$/);
      const before=runSync('SELECT '+minute+';').trim();
      const accepted=runSync(identity+'SELECT '+debit+';').trim();
      assert.equal(accepted,'t','An expired exhausted rate window must accept its first request');
      const persisted=JSON.parse(runSync(`SELECT json_build_object('bucket',floor(extract(epoch from window_start)/60)::bigint::text,'count',request_count) FROM ${counters} WHERE actor_id='${actor}';`));
      const after=runSync('SELECT '+minute+';').trim();
      assert.equal(persisted.count,1,'First committed renewal must reset the counter to one');
      assert.ok(Number(persisted.bucket)>Number(oldBucket),'Renewed window must advance');
      if(before!==after)continue;
      assert.equal(persisted.bucket,before,'Renewed window must use the actual UTC minute');
      renewalVerified=true;break;
     }
     assert.ok(renewalVerified,'Committed rate-window renewal not verified');
     console.log('PASS committed PostgreSQL rate window renewal across separate connections');
     console.log('Daily slot acceptance phase=concurrent-rate-debit');
     let verifiedWindow=false;
     for(let attempt=0;attempt<3;attempt++){
      const bucket=runSync(`DELETE FROM ${counters}; INSERT INTO ${counters}(actor_id,window_start,request_count) VALUES ('${actor}',date_trunc('minute',clock_timestamp(),'UTC'),9) RETURNING floor(extract(epoch from window_start)/60)::bigint;`).trim();
      assert.match(bucket,/^\d+$/);
      const rollbackDebit=await competeSql(identity+`DO $rate_rollback$ BEGIN IF ${debit} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Expected accepted debit' USING ERRCODE='22000'; END IF; RAISE EXCEPTION 'Intentional fixture rollback'; END $rate_rollback$;`);
      assert.equal(rollbackDebit.ok,false);assert.equal(rollbackDebit.state,'P0001','Expected intentional debit rollback');
      assert.equal(runSync(`SELECT request_count FROM ${counters} WHERE actor_id='${actor}';`).trim(),'9','Rolled-back debit must not persist');
      // Drain both independent sessions before scratch cleanup, even when one fails.
      const settled=await Promise.allSettled([runDebit(),runDebit()]);
      assert.ok(settled.every(r=>r.status==='fulfilled'),'Concurrent rate debit connections did not both complete');
      const outcomes=settled.map(r=>r.value);
      const observed=runSync('SELECT '+minute+';').trim();
      if(observed!==bucket)continue;
      assert.deepEqual(outcomes.sort(),['f','t'],'Exactly one concurrent tenth debit may commit');
      assert.equal(runSync(`SELECT request_count FROM ${counters} WHERE actor_id='${actor}';`).trim(),'10');
      assert.equal(runSync(`SELECT count(*) FROM ${counters};`).trim(),'1');
      verifiedWindow=true;break;
     }
     assert.ok(verifiedWindow,'Concurrent fixed-window verification incomplete');
     console.log('PASS concurrent PostgreSQL administrator rate-limit boundary: rollback retains capacity, one tenth debit commits, competing eleventh denied');
    }
    const results=await Promise.all([compete(batchA),compete(batchB)]);
    assert.equal(results.filter(r=>r.ok).length,1,'Exactly one reservation must commit');
    assert.equal(results.find(r=>!r.ok)?.state,'23505','Expected unique constraint conflict');
    runSync(`DO $race$ BEGIN
     IF (SELECT count(*) FROM ${schema}.vacancy_sync_attempts)<>1 OR (SELECT count(*) FROM ${schema}.vacancy_sync_daily_slots)<>1
     OR NOT EXISTS(SELECT 1 FROM ${schema}.vacancy_sync_daily_slots d JOIN ${schema}.vacancy_sync_attempts a ON (a.batch_id,a.source_id,a.started_at)=(d.batch_id,d.source_id,d.attempt_started_at))
     THEN RAISE EXCEPTION 'Concurrent reservation persistence mismatch'; END IF;
     END $race$;`);
    runSync("UPDATE "+schema+".vacancy_sync_attempts SET state='empty',finished_at=started_at;");
    const terminalResults=await Promise.all([compete(randomUUID(),true),compete(randomUUID(),true)]);
    assert.equal(terminalResults.filter(r=>r.ok).length,1,'Exactly one terminal daily slot must commit');
    assert.equal(terminalResults.find(r=>!r.ok)?.state,'23505','Expected daily slot primary key conflict');
    runSync(`DO $terminal$ BEGIN
     IF (SELECT count(*) FROM ${schema}.vacancy_sync_attempts)<>2 OR (SELECT count(*) FROM ${schema}.vacancy_sync_daily_slots)<>2
      OR (SELECT count(*) FROM ${schema}.vacancy_sync_daily_slots WHERE slot_date='2026-12-05')<>1
      OR EXISTS(SELECT 1 FROM ${schema}.vacancy_sync_attempts a WHERE a.state<>'empty' OR NOT EXISTS(SELECT 1 FROM ${schema}.vacancy_sync_daily_slots d WHERE (a.batch_id,a.source_id,a.started_at)=(d.batch_id,d.source_id,d.attempt_started_at)))
     THEN RAISE EXCEPTION 'Terminal daily slot conflict rollback mismatch'; END IF;
     END $terminal$;`);
    console.log('PASS independent PostgreSQL daily slot primary key race with terminal attempts and atomic loser rollback');

    // Exercise the empty-terminal lock hierarchy on real PostgreSQL, using
    // a fresh third UTC slot. A competing permission change must not enter
    // between the guarded authorization and journal update.
    const emptyBatch=randomUUID(),emptyStamp="("+stamp+"+interval '2 days')";
    runSync(`UPDATE ${schema}.vacancy_import_sources SET import_allowed=true,permission_through='2026-12-06' WHERE source_id='fixture-race';
     UPDATE ${schema}.vacancy_import_feed_configs SET retrieval_allowed=true WHERE source_id='fixture-race';
     UPDATE ${schema}.vacancy_sync_schedules SET enabled=true WHERE source_id='fixture-race';
     INSERT INTO ${schema}.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) VALUES ('${emptyBatch}','fixture-race','${actor}',${emptyStamp});
     INSERT INTO ${schema}.vacancy_sync_daily_slots VALUES ('fixture-race','2026-12-06','${emptyBatch}','${revision}',${emptyStamp});`);
    const emptyWork=`LOCK TABLE ${schema}.vacancy_import_batches IN SHARE MODE;
     LOCK TABLE ${schema}.vacancy_import_sources IN SHARE MODE;
     LOCK TABLE ${schema}.vacancy_import_feed_configs IN SHARE MODE;
     LOCK TABLE ${schema}.vacancy_sync_schedules IN SHARE MODE;
     LOCK TABLE ${schema}.vacancy_sync_attempts IN SHARE ROW EXCLUSIVE MODE;
     LOCK TABLE ${schema}.vacancy_sync_daily_slots IN SHARE MODE;
     DO $empty$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM ${schema}.vacancy_sync_daily_slots d JOIN ${schema}.vacancy_sync_attempts a USING(batch_id,source_id) JOIN ${schema}.vacancy_sync_schedules c USING(source_id) JOIN ${schema}.vacancy_import_sources s USING(source_id) JOIN ${schema}.vacancy_import_feed_configs f USING(source_id) WHERE d.batch_id='${emptyBatch}' AND a.actor_id='${actor}' AND a.state='reserved' AND c.revision=d.schedule_revision AND c.enabled AND s.import_allowed AND f.retrieval_allowed AND s.permission_through>=d.slot_date)
      THEN RAISE EXCEPTION 'Empty terminal fixture not authorized'; END IF;
      UPDATE ${schema}.vacancy_sync_attempts SET state='empty',finished_at=started_at WHERE batch_id='${emptyBatch}' AND state='reserved';
      IF NOT FOUND THEN RAISE EXCEPTION 'Empty terminal fixture update missing'; END IF;
     END $empty$;
     SELECT pg_sleep(3);`;
    const holding=competeSql(emptyWork);
    try{
     let observed=false;
     for(let n=0;n<15;n++){
      if(runSync("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE relation='"+schema+".vacancy_sync_attempts'::regclass AND mode='ShareRowExclusiveLock' AND granted AND pid<>pg_backend_pid());").trim()==='t'){observed=true;break;}
      await new Promise(resolve=>setTimeout(resolve,80));
     }
     assert.ok(observed,'Empty terminal transaction lock not observed');
     const revokeRace=await competeSql(`LOCK TABLE ${schema}.vacancy_import_sources IN ROW EXCLUSIVE MODE NOWAIT; UPDATE ${schema}.vacancy_import_sources SET import_allowed=false WHERE source_id='fixture-race';`);
     assert.equal(revokeRace.ok,false);assert.equal(revokeRace.state,'55P03','Permission mutation must be excluded during terminal authorization');
    }finally{assert.equal((await holding).ok,true,'Empty terminal fixture must commit');}
    runSync(`UPDATE ${schema}.vacancy_import_sources SET import_allowed=false WHERE source_id='fixture-race';
     DO $empty_verified$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM ${schema}.vacancy_sync_attempts a JOIN ${schema}.vacancy_sync_daily_slots d USING(batch_id,source_id) JOIN ${schema}.vacancy_import_sources s USING(source_id) WHERE a.batch_id='${emptyBatch}' AND a.state='empty' AND a.finished_at IS NOT NULL AND NOT s.import_allowed)
      OR EXISTS(SELECT 1 FROM ${schema}.vacancy_import_batches WHERE batch_id='${emptyBatch}')
      THEN RAISE EXCEPTION 'Empty journal persistence or later permission change mismatch'; END IF;
     END $empty_verified$;`);
    console.log('PASS real PostgreSQL empty terminal lock hierarchy excludes competing permission change and retains daily slot');

    // Global admission is independent of per-source reservations and survives
    // process interruption. Race separate connections against the exact index.
    const invocationTable=schema+'.vacancy_scheduler_invocations';
    const insertInvocation=id=>"INSERT INTO "+invocationTable+"(invocation_id,actor_id,started_at,max_sources) VALUES ('"+id+"','"+actor+"',"+stamp+",2);";
    const globalResults=await Promise.all([competeSql(insertInvocation(randomUUID())+' SELECT pg_sleep(1);'),competeSql(insertInvocation(randomUUID())+' SELECT pg_sleep(1);')]);
    assert.equal(globalResults.filter(r=>r.ok).length,1,'Exactly one global invocation must commit');
    assert.equal(globalResults.find(r=>!r.ok)?.state,'23505','Expected global admission conflict');
    runSync(`DO $admission$ BEGIN
     IF (SELECT count(*) FROM ${invocationTable} WHERE state='running')<>1 OR (SELECT count(*) FROM ${invocationTable})<>1 THEN RAISE EXCEPTION 'Global admission persistence mismatch'; END IF;
     END $admission$;
     UPDATE ${invocationTable} SET state='completed',finished_at=started_at,recorded_count=1,empty_count=0,unconfirmed_count=0 WHERE state='running';`);
    console.log('Daily slot acceptance phase=scheduler-worker-binding');
    const nextInvocation=randomUUID(),workerRunId=randomUUID(),supervisorId=randomUUID();
    const terminalBatch=runSync(`SELECT batch_id FROM ${schema}.vacancy_sync_attempts WHERE source_id='fixture-race' AND started_at=${stamp} AND state='empty';`).trim();
    assert.match(terminalBatch,uuid);
    runSync(insertInvocation(nextInvocation)+`
     INSERT INTO ${schema}.vacancy_scheduler_worker_bindings(invocation_id,started_at,worker_run_id,supervisor_id,bound_at) VALUES ('${nextInvocation}',${stamp},'${workerRunId}','${supervisorId}',${stamp});
     INSERT INTO ${schema}.vacancy_scheduler_dispatch_items(invocation_id,ordinal,batch_id,source_id,schedule_revision,slot_date,planned_at) VALUES ('${nextInvocation}',0,'${terminalBatch}','fixture-race','${revision}','2026-12-04',${stamp});
     UPDATE ${invocationTable} SET state='unconfirmed',finished_at=started_at WHERE invocation_id='${nextInvocation}';`);
    const blocked=await competeSql(insertInvocation(randomUUID()));
    assert.equal(blocked.ok,false);assert.equal(blocked.state,'23505','Unconfirmed invocation must retain global admission');
    runSync(`DO $held$ BEGIN
     IF (SELECT count(*) FROM ${invocationTable})<>2 OR (SELECT count(*) FROM ${invocationTable} WHERE state='unconfirmed' AND recorded_count IS NULL AND empty_count IS NULL AND unconfirmed_count IS NULL)<>1 OR (SELECT count(*) FROM ${invocationTable} WHERE state='completed' AND recorded_count=1)<>1 THEN RAISE EXCEPTION 'Global invocation evidence mismatch'; END IF;
     END $held$;`);
    console.log('PASS independent PostgreSQL global scheduler admission race, terminal release and unconfirmed retention');

    // Independent connections compete for the exact review-only schema, not a mocked store.
    const reconciliationTable=schema+'.vacancy_scheduler_reconciliation_reviews';
    const reviewA=randomUUID(),reviewB=randomUUID(),evidenceA=randomUUID(),evidenceB=randomUUID();
    // Persisted binding and terminal evidence; synthetic supervisor key and clock.
    const {generateKeyPairSync,sign}=await import('node:crypto');
    const {createWorkerTerminationVerifier,terminationSigningBytes}=await import('../server/proposals/vacancy-scheduler-termination.mjs');
    const {prepareReconciliationAudit}=await import('../server/proposals/vacancy-scheduler-reconciliation-review.mjs');
    const {projectInvocationEvidence}=await import('../server/proposals/vacancy-scheduler-reconciliation.mjs');
    const startedAt='2026-12-04T10:05:00.000Z',signedRef={invocationId:nextInvocation,startedAt};
    const dbBinding=JSON.parse(runSync(`SELECT json_build_object('invocationId',invocation_id,'startedAt',to_char(started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'workerRunId',worker_run_id,'supervisorId',supervisor_id) FROM ${schema}.vacancy_scheduler_worker_bindings WHERE invocation_id='${nextInvocation}' AND started_at=${stamp};`));
    assert.deepEqual(dbBinding,{...signedRef,workerRunId,supervisorId});
    const dbEvidence=JSON.parse(runSync(`SELECT json_build_object(
     'invocation',json_build_object('invocationId',i.invocation_id,'actorId',i.actor_id,'startedAt',to_char(i.started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'state',i.state,'maxSources',i.max_sources),
     'item',json_build_object('invocationId',d.invocation_id,'ordinal',d.ordinal,'batchId',d.batch_id,'sourceId',d.source_id,'scheduleRevision',d.schedule_revision,'slotDate',d.slot_date::text,'plannedAt',to_char(d.planned_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'attempt',json_build_object('batchId',a.batch_id,'sourceId',a.source_id,'actorId',a.actor_id,'state',a.state,'startedAt',to_char(a.started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
      'slot',json_build_object('batchId',s.batch_id,'sourceId',s.source_id,'scheduleRevision',s.schedule_revision,'slotDate',s.slot_date::text,'exactAttempt',(a.batch_id,a.source_id,a.started_at)=(s.batch_id,s.source_id,s.attempt_started_at)),
      'batch',NULL::json,'rows','[]'::json))
     FROM ${invocationTable} i JOIN ${schema}.vacancy_scheduler_dispatch_items d USING(invocation_id)
     JOIN ${schema}.vacancy_sync_attempts a ON a.batch_id=d.batch_id
     JOIN ${schema}.vacancy_sync_daily_slots s ON s.batch_id=d.batch_id
     WHERE i.invocation_id='${nextInvocation}' AND NOT EXISTS(SELECT 1 FROM ${schema}.vacancy_import_batches b WHERE b.batch_id=d.batch_id)
      AND NOT EXISTS(SELECT 1 FROM ${schema}.vacancy_import_review_rows r WHERE r.batch_id=d.batch_id);`));
    const evidence=projectInvocationEvidence(dbEvidence.invocation,[dbEvidence.item],signedRef);
    assert.equal(evidence.everyObservedIntentTerminal,true);assert.equal(evidence.admissionHeld,true);assert.equal(evidence.records[0].status,'empty');
    const key=generateKeyPairSync('ed25519'),reviewedAt='2026-12-04T10:05:20.000Z';
    const signedAuditByReview=new Map();
    for(const [reviewId,evidenceId] of [[reviewA,evidenceA],[reviewB,evidenceB]]){
     const payload={...dbBinding,evidenceId,terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',permanentTermination:true,executionAuthorityRevoked:true,inFlightWorkDrained:true};
     const signature=sign(null,terminationSigningBytes(payload),key.privateKey).toString('base64url');
     const verifier=patch=>createWorkerTerminationVerifier({enabled:true,supervisorId,publicKey:key.publicKey.export({type:'spki',format:'pem'}),now:()=>Date.parse(reviewedAt),loadWorkerBinding:async ref=>{assert.deepEqual(ref,signedRef);return dbBinding;},loadAttestation:async binding=>{assert.deepEqual(binding,dbBinding);return {payload:{...payload,...patch},signature};}});
     await assert.rejects(verifier({workerRunId:randomUUID()})(signedRef));
     const termination=await verifier({})(signedRef);
     const audit=prepareReconciliationAudit(evidence,termination,{...signedRef,reviewId,confirmation:true},reviewedAt);
     assert.equal(audit.recordedCount,0);assert.equal(audit.emptyCount,1);assert.match(audit.evidenceDigest,/^[0-9a-f]{64}$/);
     signedAuditByReview.set(reviewId,audit);
    }
    assert.notEqual(signedAuditByReview.get(reviewA).evidenceDigest,signedAuditByReview.get(reviewB).evidenceDigest);

    const insertReview=(reviewId,invocationId,evidenceId,started=stamp)=>`INSERT INTO ${reconciliationTable}
     (review_id,invocation_id,started_at,reviewer_id,evidence_id,terminated_at,observed_at,reviewed_at,evidence_digest,recorded_count,empty_count)
     VALUES ('${reviewId}','${invocationId}',${started},'${actor}','${evidenceId}',${stamp}+interval '10 seconds',${stamp}+interval '15 seconds',${stamp}+interval '20 seconds','${signedAuditByReview.get(reviewId)?.evidenceDigest??'a'.repeat(64)}',0,1);`;
    console.log('Daily slot acceptance phase=reconciliation-write-race');
    const reviewRace=await Promise.all([competeSql(insertReview(reviewA,nextInvocation,evidenceA)+' SELECT pg_sleep(1);'),competeSql(insertReview(reviewB,nextInvocation,evidenceB)+' SELECT pg_sleep(1);')]);
    assert.equal(reviewRace.filter(r=>r.ok).length,1,'Exactly one reconciliation audit must commit');
    assert.equal(reviewRace.find(r=>!r.ok)?.state,'23505','Expected unique invocation review conflict');
    const winningReview=reviewRace[0].ok?reviewA:reviewB,winningEvidence=reviewRace[0].ok?evidenceA:evidenceB;
    const winningAudit=signedAuditByReview.get(winningReview);assert.ok(winningAudit);
    const completedInvocation=runSync(`SELECT invocation_id FROM ${invocationTable} WHERE state='completed';`).trim();
    assert.match(completedInvocation,uuid);
    const evidenceReplay=await competeSql(insertReview(randomUUID(),completedInvocation,winningEvidence));
    assert.equal(evidenceReplay.ok,false);assert.equal(evidenceReplay.state,'23505','Evidence cannot be reused across invocations');
    const wrongStart=await competeSql(insertReview(randomUUID(),completedInvocation,randomUUID(),"("+stamp+"+interval '1 second')"));
    assert.equal(wrongStart.ok,false);assert.equal(wrongStart.state,'23503','Expected exact invocation start foreign key conflict');
    runSync(`DO $review_race$ BEGIN
     IF (SELECT count(*) FROM ${reconciliationTable})<>1 OR NOT EXISTS(SELECT 1 FROM ${reconciliationTable} WHERE review_id='${winningReview}' AND evidence_id='${winningEvidence}' AND invocation_id='${nextInvocation}' AND reviewer_id='${actor}' AND evidence_digest='${winningAudit.evidenceDigest}' AND recorded_count=0 AND empty_count=1)
      OR NOT EXISTS(SELECT 1 FROM ${invocationTable} WHERE invocation_id='${nextInvocation}' AND state='unconfirmed' AND recorded_count IS NULL AND empty_count IS NULL AND unconfirmed_count IS NULL)
      OR (SELECT count(*) FROM ${invocationTable})<>2
     THEN RAISE EXCEPTION 'Reconciliation audit conflict or admission integrity mismatch'; END IF;
     END $review_race$;`);
    const stillHeld=await competeSql(insertInvocation(randomUUID()));
    assert.equal(stillHeld.ok,false);assert.equal(stillHeld.state,'23505','Review audit must not release global admission');
    console.log('PASS real PostgreSQL reconciliation review race, evidence replay denial, exact invocation identity and unchanged global admission');
    console.log('PASS signed synthetic supervisor evidence from persisted worker binding and terminal dispatch, derived audit digest and competing durable write');

    // Project the actual committed audit row through the server's receipt validator.
    // This exercises persisted values, not the live HTTP or Auth adapter.
    const {projectReconciliationReceipt,reviewFlags}=await import('../server/proposals/vacancy-scheduler-reconciliation-receipt.mjs');
    const receiptRef={invocationId:nextInvocation,startedAt:'2026-12-04T10:05:00.000Z',reviewId:winningReview};
    const getReceipt=(invocationId,reviewId,reviewerId,startedAt)=>{
     for(const id of [invocationId,reviewId,reviewerId])assert.match(id,uuid);
     assert.ok(['2026-12-04T10:05:00.000Z','2026-12-04T10:05:01.000Z'].includes(startedAt));
     const raw=runSync(`SELECT coalesce(json_agg(row_to_json(r)),'[]'::json) FROM (
      SELECT invocation_id AS "invocationId",review_id AS "reviewId",
       to_char(started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startedAt",
       to_char(terminated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "terminatedAt",
       to_char(observed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "observedAt",
       to_char(reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "reviewedAt",
       evidence_digest AS "evidenceDigest",recorded_count AS "recordedCount",empty_count AS "emptyCount"
      FROM ${reconciliationTable} WHERE invocation_id='${invocationId}'::uuid AND review_id='${reviewId}'::uuid AND reviewer_id='${reviewerId}'::uuid AND started_at='${startedAt}'::timestamptz
     ) r;`);
     const rows=JSON.parse(raw);assert.ok(Array.isArray(rows)&&rows.length<=1);return rows[0]??null;
    };
    console.log('Daily slot acceptance phase=persisted-receipt');
    const persisted=getReceipt(nextInvocation,winningReview,actor,receiptRef.startedAt);
    assert.ok(persisted);
    assert.deepEqual(projectReconciliationReceipt(persisted,receiptRef),{...receiptRef,status:'review-recorded',reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:winningAudit.evidenceDigest,recordedCount:0,emptyCount:1,historicalOnly:true,workerTerminationVerified:true,...reviewFlags});
    for(const [invocationId,reviewId,reviewerId,startedAt] of [
     [completedInvocation,winningReview,actor,receiptRef.startedAt],
     [nextInvocation,reviewRace[0].ok?reviewB:reviewA,actor,receiptRef.startedAt],
     [nextInvocation,winningReview,randomUUID(),receiptRef.startedAt],
     [nextInvocation,winningReview,actor,'2026-12-04T10:05:01.000Z']
    ]){
     const row=getReceipt(invocationId,reviewId,reviewerId,startedAt);
     assert.equal(row,null);
     assert.deepEqual(projectReconciliationReceipt(row,{invocationId,reviewId,startedAt}),{invocationId,reviewId,startedAt,status:'not-observed',historicalOnly:true,workerTerminationVerified:false,...reviewFlags});
    }
    runSync(`DO $review_privileges$ DECLARE r text; BEGIN
     IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='${reconciliationTable}'::regclass AND relrowsecurity) THEN RAISE EXCEPTION 'Review RLS missing'; END IF;
     FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF has_table_privilege(r,'${reconciliationTable}','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r,'${reconciliationTable}','SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unexpected reconciliation audit privilege'; END IF;
     END LOOP;
     END $review_privileges$;`);
    console.log('PASS persisted PostgreSQL reconciliation receipt projection, exact four-part lookup, absence and API privilege denial');

    // Real provider Auth and role checks, actual HTTP handler and client, real
    // committed PostgreSQL rows. The authorizer and lookup bridge below are
    // fixture-only: they do not claim integrated rate-limit/transaction acceptance.
    const {verifyCredential,readRoles}=localCommunicationAuthDependencies(env);
    const {createReconciliationReviewHandler}=await import('../server/proposals/vacancy-scheduler-reconciliation-review-http.mjs');
    const {createVacancyImportAdminClient}=await import('../client/proposals/vacancy-import-admin-client.mjs');
    const receiptOrigin='https://review.example.invalid',receiptPath='/vacancy-import/scheduler-reconciliation-receipt';
    let lookups=0;
    const receiptHandler=createReconciliationReviewHandler({enabled:true,origin:receiptOrigin,reviewerId:actor,
     authorizeRequest:async credential=>{
      const claims=await verifyCredential(credential);
      const roles=await readRoles({credential,ownerId:claims.sub});
      if(roles.roles.length!==1||roles.roles[0]!=='admin')throw Error('Fixture administrator required');
      return {actorId:claims.sub,allowed:true};
     },
     receipt:async(credential,ownerId,input)=>{
      assert.equal(ownerId,actor);assert.equal(credential,identities.admin.token);lookups++;
      return projectReconciliationReceipt(getReceipt(input.invocationId,input.reviewId,ownerId,input.startedAt),input);
     }
    });
    const requestReceipt=(token,input=receiptRef,origin=receiptOrigin,path=receiptPath)=>receiptHandler(new Request(receiptOrigin+path,{method:'POST',headers:{origin,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(input)}));
    const parts=identities.candidate.token.split('.');
    const claims=JSON.parse(Buffer.from(parts[1],'base64url'));
    const tampered=[parts[0],Buffer.from(JSON.stringify({...claims,sub:actor})).toString('base64url'),parts[2]].join('.');
    for(const [token,origin,path,status] of [
     [null,receiptOrigin,receiptPath,401],
     [identities.candidate.token,receiptOrigin,receiptPath,403],
     [identities.employer.token,receiptOrigin,receiptPath,403],
     [tampered,receiptOrigin,receiptPath,403],
     [identities.admin.token,'https://foreign.example.invalid',receiptPath,403],
     [identities.admin.token,receiptOrigin,'/vacancy-import/scheduler-reconciliation-review',503]
    ]){
     const response=await requestReceipt(token,receiptRef,origin,path);assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'no-store, private');await response.body?.cancel();
    }
    // Valid administrator credentials cannot bypass strict receipt input validation.
    for(const invalid of [{...receiptRef,reviewId:'invalid'},{...receiptRef,startedAt:'invalid'},{...receiptRef,invocationId:null},{...receiptRef,confirmation:true}]){
     const response=await requestReceipt(identities.admin.token,invalid);assert.equal(response.status,400);await response.body?.cancel();
    }
    const queryReceipt=await requestReceipt(identities.admin.token,receiptRef,receiptOrigin,receiptPath+'?unexpected=1');
    assert.equal(queryReceipt.status,400);await queryReceipt.body?.cancel();
    const receiptTransportHeaders={origin:receiptOrigin,'content-type':'application/json',authorization:'Bearer '+identities.admin.token};
    for(const [init,expected] of [
     [{method:'GET',headers:receiptTransportHeaders},405],
     [{method:'POST',headers:{...receiptTransportHeaders,'content-type':'text/plain'},body:JSON.stringify(receiptRef)},400],
     [{method:'POST',headers:receiptTransportHeaders,body:'{'},400],
     [{method:'POST',headers:receiptTransportHeaders,body:JSON.stringify({...receiptRef,padding:'x'.repeat(1100)})},400]
    ]){
     const rejected=await receiptHandler(new Request(receiptOrigin+receiptPath,init));
     assert.equal(rejected.status,expected);assert.equal(rejected.headers.get('cache-control'),'no-store, private');await rejected.body?.cancel();
    }
    console.log('PASS reconciliation receipt malformed transport cannot reach lookup');
    assert.equal(lookups,0);
    const receiptClient=createVacancyImportAdminClient({enabled:true,origin:receiptOrigin,getSession:()=>({owner:actor,generation:1,verifiedAdmin:true,accessToken:identities.admin.token}),ensureSession:async()=>{},fetchImpl:(url,options)=>receiptHandler(new Request(url,{...options,headers:{...options.headers,origin:receiptOrigin}}))});
    assert.deepEqual(await receiptClient('schedulerReconciliationReceipt',receiptRef),projectReconciliationReceipt(persisted,receiptRef));
    const missingRef={...receiptRef,reviewId:reviewRace[0].ok?reviewB:reviewA};
    assert.deepEqual(await receiptClient('schedulerReconciliationReceipt',missingRef),projectReconciliationReceipt(null,missingRef));
    assert.equal(lookups,2);
    assert.equal(runSync(`SELECT count(*) FROM ${reconciliationTable};`).trim(),'1');
    console.log('PASS real local Auth to persisted reconciliation receipt HTTP boundary, scoped client and foreign credential denial');

    // Exercise the actual HTTP 429 boundary with a committed database debit.
    // The bridge is deliberately scratch-only; no production adapter is installed.
    const rateCounters=schema+'.account_access_rate_limits',rateFunction=schema+'.consume_account_access_rate_limit()';
    let rateLookups=0,rateDebits=0;
    const rateHandler=createReconciliationReviewHandler({enabled:true,origin:receiptOrigin,reviewerId:actor,
     authorizeRequest:async credential=>{
      const verifiedClaims=await verifyCredential(credential);
      const roles=await readRoles({credential,ownerId:verifiedClaims.sub});
      if(verifiedClaims.sub!==actor||roles.roles.length!==1||roles.roles[0]!=='admin')throw Error('Fixture administrator required');
      assert.match(verifiedClaims.session_id,uuid);assert.equal(verifiedClaims.role,'authenticated');assert.equal(verifiedClaims.is_anonymous,false);
      const minimal={sub:actor,session_id:verifiedClaims.session_id,role:'authenticated',is_anonymous:false};
      const result=runSync(`DO $rate_http_identity$ BEGIN
       PERFORM set_config('request.jwt.claims','${JSON.stringify(minimal)}',true);
       PERFORM set_config('request.jwt.claim.sub','${actor}',true);
       PERFORM set_config('request.jwt.claim.role','authenticated',true);
       END $rate_http_identity$;
       SELECT ${rateFunction};`).trim();
      assert.ok(['t','f'].includes(result));rateDebits++;return {actorId:actor,allowed:result==='t'};
     },
     receipt:async(credential,ownerId,input)=>{
      assert.equal(ownerId,actor);assert.equal(credential,identities.admin.token);rateLookups++;
      return projectReconciliationReceipt(getReceipt(input.invocationId,input.reviewId,ownerId,input.startedAt),input);
     }
    });
    const rateRequest=token=>rateHandler(new Request(receiptOrigin+receiptPath,{method:'POST',headers:{origin:receiptOrigin,'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(receiptRef)}));
    for(const token of [identities.candidate.token,identities.employer.token,tampered]){
     const denied=await rateRequest(token);assert.equal(denied.status,403);await denied.body?.cancel();
    }
    assert.equal(rateDebits,0);assert.equal(rateLookups,0);
    console.log('Daily slot acceptance phase=http-rate-boundary');
    let rateBoundaryVerified=false;
    for(let attempt=0;attempt<3;attempt++){
     const bucket=runSync(`DELETE FROM ${rateCounters}; INSERT INTO ${rateCounters}(actor_id,window_start,request_count) VALUES ('${actor}',date_trunc('minute',clock_timestamp(),'UTC'),9) RETURNING floor(extract(epoch from window_start)/60)::bigint;`).trim();
     assert.match(bucket,/^\d+$/);
     const beforeLookups=rateLookups,beforeDebits=rateDebits;
     const responses=[await rateRequest(identities.admin.token),await rateRequest(identities.admin.token)];
     const bodies=await Promise.all(responses.map(r=>r.json()));
     const observed=runSync('SELECT floor(extract(epoch from clock_timestamp())/60)::bigint;').trim();
     if(observed!==bucket)continue;
     assert.deepEqual(responses.map(r=>r.status),[200,429]);
     assert.deepEqual(bodies[0],projectReconciliationReceipt(persisted,receiptRef));
     assert.deepEqual(bodies[1],{status:'rate_limited'});
     assert.equal(responses[1].headers.get('cache-control'),'no-store, private');
     assert.equal(rateDebits-beforeDebits,2);assert.equal(rateLookups-beforeLookups,1,'Rate-limited request must not read audit data');
     assert.equal(runSync(`SELECT request_count FROM ${rateCounters} WHERE actor_id='${actor}';`).trim(),'10');
     rateBoundaryVerified=true;break;
    }
    assert.ok(rateBoundaryVerified,'HTTP rate boundary not verified within a single UTC minute');
    assert.equal(runSync(`SELECT count(*) FROM ${reconciliationTable};`).trim(),'1','Receipt rate limiting must not mutate audit history');
    console.log('PASS real PostgreSQL rate debit through reconciliation receipt HTTP: tenth accepted, eleventh denied before lookup, foreign credentials excluded');

   }finally{
    // Only this randomly named, marker-verified scratch schema is removed.
    console.log('Daily slot acceptance phase=scratch-cleanup');
    runSync('DROP SCHEMA IF EXISTS '+schema+' CASCADE;');
    sql("IF to_regnamespace('"+schema+"') IS NOT NULL THEN RAISE EXCEPTION 'Scratch cleanup unconfirmed'; END IF;");
   }
   console.log('PASS independent PostgreSQL connections: one durable reservation, unique conflict, atomic persistence and scratch cleanup');
  },
  async verifyDailySlotSchema(actor){
   assert.ok(verified);assert.match(actor,uuid);
   const review=readFileSync(new URL('../database/review/vacancy-import-review.sql',import.meta.url),'utf8');
   assert.ok(review.startsWith('-- REVIEW ONLY.')&&review.includes('create table private.vacancy_sync_daily_slots'));
   // Install the exact review schema inside a single rolled-back transaction.
   const ddl=review.replace(/^begin;$/m,'').replace(/^commit;\s*$/m,'');
   assert.notEqual(ddl,review);
   const test=`
   DO $slots$
   DECLARE owner_id uuid:='${actor}'; rev uuid:='10000000-0000-4000-8000-000000000091';
    first_id uuid:='10000000-0000-4000-8000-000000000092'; second_id uuid:='10000000-0000-4000-8000-000000000093';
    stamp timestamptz:='2026-12-04 10:05:00+00'; r text;
   BEGIN
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=owner_id AND email ~ '^pkaajobs-admin-test-admin-[0-9a-f-]{36}@example[.]invalid$') THEN RAISE EXCEPTION 'Synthetic actor missing'; END IF;
    INSERT INTO private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,recorded_by) VALUES ('fixture-slot','https://example.invalid','synthetic','2026-12-04',owner_id);
    INSERT INTO private.vacancy_import_feed_configs(source_id,feed_url) VALUES ('fixture-slot','https://example.invalid/feed');
    INSERT INTO private.vacancy_sync_schedules(source_id,revision,utc_minute) VALUES ('fixture-slot',rev,600);
    INSERT INTO private.vacancy_sync_schedule_events(event_id,source_id,actor_id,next_enabled,next_utc_minute) VALUES (rev,'fixture-slot',owner_id,false,600);
    INSERT INTO private.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) VALUES (first_id,'fixture-slot',owner_id,stamp);
    INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-slot','2026-12-04',first_id,rev,stamp);
    BEGIN
     INSERT INTO private.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) VALUES (second_id,'fixture-slot',owner_id,stamp);
     RAISE EXCEPTION 'Duplicate unresolved attempt accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    UPDATE private.vacancy_sync_attempts SET state='empty',finished_at=stamp WHERE batch_id=first_id;
    BEGIN
     INSERT INTO private.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) VALUES (second_id,'fixture-slot',owner_id,stamp);
     INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-slot','2026-12-04',second_id,rev,stamp);
     RAISE EXCEPTION 'Terminal attempt freed daily slot';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    IF EXISTS (SELECT 1 FROM private.vacancy_sync_attempts WHERE batch_id=second_id) THEN RAISE EXCEPTION 'Failed reservation was not atomic'; END IF;
    INSERT INTO private.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) VALUES (second_id,'fixture-slot',owner_id,stamp+interval '1 day');
    BEGIN
     INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-slot','2026-12-06',second_id,rev,stamp+interval '1 day');
     RAISE EXCEPTION 'Mismatched UTC date accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
     INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-slot','2026-12-05',second_id,rev,stamp+interval '1 day 1 minute');
     RAISE EXCEPTION 'Mismatched attempt timestamp accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
     INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-slot','2026-12-05',second_id,'10000000-0000-4000-8000-000000000099',stamp+interval '1 day');
     RAISE EXCEPTION 'Unknown schedule revision accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    INSERT INTO private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,recorded_by) VALUES ('fixture-other-slot','https://example.invalid','synthetic','2026-12-04',owner_id);
    INSERT INTO private.vacancy_import_feed_configs(source_id,feed_url) VALUES ('fixture-other-slot','https://example.invalid/feed');
    INSERT INTO private.vacancy_sync_schedules(source_id,revision,utc_minute) VALUES ('fixture-other-slot','10000000-0000-4000-8000-000000000094',600);
    INSERT INTO private.vacancy_sync_schedule_events(event_id,source_id,actor_id,next_enabled,next_utc_minute) VALUES ('10000000-0000-4000-8000-000000000094','fixture-other-slot',owner_id,false,600);
    BEGIN
     INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-slot','2026-12-05',second_id,'10000000-0000-4000-8000-000000000094',stamp+interval '1 day');
     RAISE EXCEPTION 'Foreign source revision accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
     INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-other-slot','2026-12-05',second_id,'10000000-0000-4000-8000-000000000094',stamp+interval '1 day');
     RAISE EXCEPTION 'Foreign source attempt accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    INSERT INTO private.vacancy_sync_daily_slots VALUES ('fixture-slot','2026-12-05',second_id,rev,stamp+interval '1 day');
    IF (SELECT count(*) FROM private.vacancy_sync_daily_slots)<>2 THEN RAISE EXCEPTION 'Daily slot count mismatch'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='private.vacancy_sync_daily_slots'::regclass AND relrowsecurity) THEN RAISE EXCEPTION 'Slot RLS missing'; END IF;
    FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     IF has_any_column_privilege(r,'private.vacancy_sync_daily_slots','SELECT') OR has_any_column_privilege(r,'private.vacancy_sync_daily_slots','INSERT') OR has_any_column_privilege(r,'private.vacancy_sync_daily_slots','UPDATE') THEN RAISE EXCEPTION 'Unexpected API slot column privilege'; END IF;
     IF has_table_privilege(r,'private.vacancy_sync_daily_slots','SELECT') OR has_table_privilege(r,'private.vacancy_sync_daily_slots','INSERT') OR has_table_privilege(r,'private.vacancy_sync_daily_slots','UPDATE') OR has_table_privilege(r,'private.vacancy_sync_daily_slots','DELETE') THEN RAISE EXCEPTION 'Unexpected API slot privilege'; END IF;
    END LOOP;
   END $slots$;
   `;
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+"IF to_regclass('private.vacancy_sync_daily_slots') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing review schema'; END IF;"+' END $fixture$;\n'+ddl+'\n'+test+'\nROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:20000});
   }catch{throw Error('Disposable daily slot schema acceptance failed');}
   sql("IF to_regclass('private.vacancy_sync_daily_slots') IS NOT NULL THEN RAISE EXCEPTION 'Review rollback unconfirmed'; END IF;");
   console.log('PASS real PostgreSQL daily slot constraints, atomic conflict rollback, terminal retention, UTC identity, API denial and schema rollback');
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
  async verifyTelegramAccountRaces(claims){
   assert.ok(verified);
   const {telegramAccountRacePlan}=await import('./telegram-account-race-plan.mjs');
   const {telegramNotificationRacePlan}=await import('./telegram-notification-race-plan.mjs');
   const plan=[...telegramAccountRacePlan(claims),...telegramNotificationRacePlan(claims)];
   const ddl=['telegram-persistence','telegram-account-transactions','telegram-notification-reservation'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'];
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const absent="IF to_regclass('private.telegram_account_links') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected Telegram test schema'; END IF;";
   const teardown='DROP FUNCTION private.telegram_claim_user_notification(uuid),private.telegram_claim_founder_notification(uuid,bigint),private.telegram_link_account(uuid,text,bigint,text,bigint),private.telegram_unlink_account(uuid,text),private.telegram_set_notification_preferences(uuid,text,boolean,text); DROP TABLE private.telegram_delivery_receipts,private.telegram_notification_queue,private.telegram_notification_preferences,private.telegram_account_links,private.telegram_identity_replays,private.telegram_webhook_receipts,private.telegram_ai_quota;';
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout)=>{if(error)reject(Error('Telegram race connection failed'));else resolve(stdout.trim());});
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   for(const scenario of plan){
    sql(absent);
    sync(guarded(ddl));
    try{
     if(scenario.seed)sync(guarded(scenario.seed));
     const settled=await Promise.allSettled(scenario.queries.map(execute));
     if(settled.some(x=>x.status!=='fulfilled'))throw Error('Telegram race execution failed');
     const actual=settled.map(x=>x.value).sort();
     if(scenario.allowed)assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected notification race outcome');
     else assert.deepEqual(actual,scenario.expected);
     assert.equal(sync(guarded(scenario.verify)),'t');
     if(!scenario.seed){
      assert.equal(sync(guarded("SELECT count(*)=1 FROM private.telegram_account_links;")),'t');
      assert.equal(sync(guarded("SELECT count(*)=1 FROM private.telegram_notification_preferences WHERE enabled=false;")),'t');
     }
     if(scenario.after)assert.equal(await execute(scenario.after),'t');
     console.log('PASS Telegram account race: '+scenario.name);
    }finally{
     sync(guarded(teardown));
     sql(absent);
    }
   }
  },
  async verifyTelegramProofRaces(claims){
   assert.ok(verified);
   const {telegramProofRacePlan}=await import('./telegram-proof-race-plan.mjs');
   const plan=telegramProofRacePlan(claims);
   const ddl=['telegram-reauthentication-proofs','telegram-reauthentication-lifecycle','telegram-reauthentication-issuance','telegram-operation-digest'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const absent="IF to_regclass('private.telegram_reauthentication_proofs') IS NOT NULL OR to_regclass('private.telegram_provider_reauth_events') IS NOT NULL OR to_regclass('private.telegram_operation_confirmations') IS NOT NULL OR to_regprocedure('private.telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)') IS NOT NULL OR to_regprocedure('private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)') IS NOT NULL OR to_regprocedure('private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)') IS NOT NULL OR to_regprocedure('private.telegram_revoke_reauthentication_proof(uuid,uuid,text)') IS NOT NULL OR to_regprocedure('private.telegram_cleanup_reauthentication_proofs(integer)') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected Telegram proof race schema'; END IF;";
   const teardown='DROP FUNCTION private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid),private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text),private.telegram_revoke_reauthentication_proof(uuid,uuid,text),private.telegram_cleanup_reauthentication_proofs(integer),private.telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text); DROP TABLE private.telegram_reauthentication_proofs,private.telegram_provider_reauth_events,private.telegram_operation_confirmations;';
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];if(state)console.error('Telegram proof race sqlstate='+state);reject(Error('Telegram proof race connection failed'));}else resolve(stdout.trim());
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   for(const scenario of plan){
    sql(absent+" IF to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Missing proof race session lock'; END IF;");
    sync(guarded(ddl));
    try{
     sync(guarded(scenario.seed));
     // Hold the exact actor row lock used by the shared session lock while
     // both independent worker transactions enter their lock wait.
     const actor=claims.candidate.sub;
     assert.match(actor,uuid);
     const tag='pkaa-proof-race-'+randomUUID();
     assert.ok(Buffer.byteLength(tag+'-1','utf8')<=63,'Race worker application_name exceeds PostgreSQL limit');
     const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
     blocker.stdin.on('error',()=>{});
     let ready=false;
     blocker.stdout.on('data',chunk=>{if(String(chunk).includes('PROOF_LOCK_READY'))ready=true;});
     const exited=new Promise(resolve=>blocker.once('close',resolve));
     let workers=[];
     try{
      blocker.stdin.write("BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; SELECT 1 FROM auth.users WHERE id='"+actor+"'::uuid FOR UPDATE; SELECT 'PROOF_LOCK_READY';\n");
      for(let i=0;i<100&&!ready;i++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.ok(ready,'Proof race blocker not ready');
      workers=scenario.queries.map((query,i)=>execute(query.replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';")));
      const settledPromise=Promise.allSettled(workers);
      let waiting=false;
      for(let i=0;i<60&&!waiting;i++){
       waiting=sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';"))==='t';
       if(!waiting)await new Promise(resolve=>setTimeout(resolve,100));
      }
      assert.ok(waiting,'Both proof race workers must reach lock contention');
      blocker.stdin.end('ROLLBACK;\n');
      await exited;
      var settled=await settledPromise;
     }finally{
      if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
      await exited;
      await Promise.allSettled(workers);
     }
     if(settled.some(x=>x.status!=='fulfilled'))throw Error('Telegram proof race execution failed: '+scenario.name);
     assert.deepEqual(settled.map(x=>x.value).sort(),scenario.expected);
     assert.equal(sync(guarded(scenario.verify)),'t');
     console.log('PASS Telegram proof race: '+scenario.name);
    }finally{
     sync(guarded(teardown));
     sql(absent);
    }
   }
   // Both workers must be observed waiting on locks before release.
   // Owner-level SQL only; provider provenance and restricted roles remain gates.
  },
  async verifyTelegramProofBehavior(claims){
   assert.ok(verified);
   const {telegramProofBehaviorSql}=await import('./telegram-proof-behavior-acceptance.mjs');
   const ddl=['telegram-persistence','telegram-account-transactions','telegram-reauthentication-proofs','telegram-reauthentication-lifecycle','telegram-reauthentication-issuance','telegram-operation-digest','telegram-proof-bound-account'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const check="IF to_regclass('private.telegram_account_links') IS NOT NULL OR to_regclass('private.telegram_reauthentication_proofs') IS NOT NULL OR to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Unexpected Telegram proof behavior prerequisites'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+telegramProofBehaviorSql(claims)+'\nROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    if(state)console.error('Telegram proof behavior sqlstate='+state);
    throw Error('Disposable Telegram proof behavior acceptance failed');
   }
   sql("IF to_regclass('private.telegram_account_links') IS NOT NULL OR to_regclass('private.telegram_reauthentication_proofs') IS NOT NULL OR to_regclass('private.telegram_provider_reauth_events') IS NOT NULL OR to_regclass('private.telegram_operation_confirmations') IS NOT NULL THEN RAISE EXCEPTION 'Telegram proof behavior rollback unconfirmed'; END IF;");
   console.log('PASS Telegram proof issuance, substitution, consumption and revocation with verified synthetic sessions; owner-level SQL and synthetic evidence only');
  },
  async verifyTelegramRestrictedNotificationRaces(claims){
   assert.ok(verified);
   const {telegramRestrictedNotificationRacePlan}=await import('./telegram-restricted-notification-race-plan.mjs');
   const plan=telegramRestrictedNotificationRacePlan(claims),actor=claims.candidate.sub;
   assert.match(actor,uuid);
   const roles=['pkaa_fixture_tg_user_notice','pkaa_fixture_tg_founder_notice','pkaa_tg_user_notice_owner','pkaa_tg_founder_notice_owner','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota'];
   const functions=['telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)','telegram_lock_notice_recipient(uuid)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)','telegram_complete_delivery(text,uuid,text)','telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)'];
   const absent="IF "+[...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...functions.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected restricted notification race residue'; END IF;";
   // Refuse to modify even a synthetic fixture with pre-existing access state.
   // The suspension scenario may create only a new row for this exact actor.
   const cleanActor="IF EXISTS(SELECT 1 FROM private.account_access_state WHERE user_id='"+actor+"') THEN RAISE EXCEPTION 'Notification race requires fresh synthetic access state'; END IF;";
   const ddl=['telegram-persistence','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-founder-notification-capability','telegram-user-notification-capability'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   // Catalog installation deliberately revokes the installer's owner SET
   // path. Use the same narrow, temporary grantor sequence as the passing
   // sequential behavior fixture, before starting independent connections.
   const setup=`
    CREATE ROLE pkaa_fixture_tg_user_notice NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    CREATE ROLE pkaa_fixture_tg_founder_notice NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    GRANT pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
    GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice;
    GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
    SET LOCAL ROLE pkaa_tg_user_notice_owner;
    GRANT EXECUTE ON FUNCTION private.telegram_user_notice_claim(uuid),private.telegram_user_notice_complete(uuid,text) TO pkaa_fixture_tg_user_notice;
    RESET ROLE;
    SET LOCAL ROLE pkaa_tg_founder_notice_owner;
    GRANT EXECUTE ON FUNCTION private.telegram_founder_notice_claim(uuid,bigint),private.telegram_founder_notice_complete(uuid,text) TO pkaa_fixture_tg_founder_notice;
    RESET ROLE;
    REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner FROM CURRENT_USER;
    DO $notice_race_grants$ DECLARE r text; o text; f text; BEGIN
     FOREACH r IN ARRAY ARRAY['user','founder'] LOOP
      o:='pkaa_fixture_tg_'||r||'_notice';
      IF NOT has_schema_privilege(o,'private','USAGE') OR pg_has_role(o,'pkaa_tg_'||r||'_notice_owner','MEMBER') THEN RAISE EXCEPTION 'Unsafe notice race caller'; END IF;
      f:='private.telegram_'||r||'_notice_claim('||CASE WHEN r='user' THEN 'uuid' ELSE 'uuid,bigint' END||')';
      IF NOT has_function_privilege(o,f,'EXECUTE') OR NOT has_function_privilege(o,'private.telegram_'||r||'_notice_complete(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Notice race wrapper grant ineffective' USING ERRCODE='42501'; END IF;
     END LOOP;
     IF has_function_privilege('pkaa_fixture_tg_user_notice','private.telegram_founder_notice_claim(uuid,bigint)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_founder_notice','private.telegram_user_notice_claim(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Cross-bot race capability exposed'; END IF;
     IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND (pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') OR pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET')) THEN RAISE EXCEPTION 'Notice race installer SET path retained'; END IF;
    END $notice_race_grants$;`;
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];if(state)console.error('Telegram restricted notice race sqlstate='+state);reject(Error('Restricted notice race connection failed'));}else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   // Wrappers belong to the restricted owners, not necessarily to the
   // non-superuser installer. Reacquire SET only during guarded cleanup.
   // All these roles were checked absent before the disposable fixture.
   const ownedWrappers={
    pkaa_tg_user_notice_owner:['telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)'],
    pkaa_tg_founder_notice_owner:['telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)']
   };
   const wrapperNames=new Set(Object.values(ownedWrappers).flat());
   // All dependencies are enumerated. Drop wrappers as their actual owners,
   // then remove the reviewed tables/routines and explicit schema grants.
   // Avoid broad DROP OWNED: restricted roles cannot necessarily perform
   // its cross-object ACL cleanup on the managed provider. DROP ROLE itself
   // must reject any unenumerated dependency; nothing is silently ignored.
   const teardown='GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; '+
    "SELECT 'NOTICE_CLEANUP=wrappers'; "+
    Object.entries(ownedWrappers).map(([owner,names])=>'SET LOCAL ROLE '+owner+'; DROP FUNCTION '+names.map(n=>'private.'+n).join(',')+'; RESET ROLE;').join(' ')+
    " SELECT 'NOTICE_CLEANUP=routines'; DROP FUNCTION "+functions.filter(n=>!wrapperNames.has(n)).map(n=>'private.'+n).join(',')+'; '+
    " SELECT 'NOTICE_CLEANUP=tables'; DROP TABLE "+tables.map(n=>'private.'+n).join(',')+'; '+
    " SELECT 'NOTICE_CLEANUP=schema-grants'; REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice,pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner; "+
    " SELECT 'NOTICE_CLEANUP=memberships'; REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner,pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice FROM CURRENT_USER; "+
    " SELECT 'NOTICE_CLEANUP=roles'; DROP ROLE "+roles.join(',')+';';
   for(const scenario of plan){
    console.log('Telegram restricted notice race scenario='+scenario.name+' phase=preflight');
    sql(absent+cleanActor);
    try{sync(guarded(ddl+'\n'+setup));}
    catch(error){
     const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
     console.error('Telegram restricted notice race setup sqlstate='+(state??'unknown'));
     sql(absent+cleanActor);throw Error('Restricted notice race setup failed');
    }
    try{
     console.log('Telegram restricted notice race scenario='+scenario.name+' phase=seed');
     sync(guarded(scenario.seed));
     console.log('Telegram restricted notice race scenario='+scenario.name+' phase=concurrent-execution');
     let settled;
     if(scenario.blocker){
      const tag='pkaa-notice-race-'+randomUUID();
      assert.ok(Buffer.byteLength(tag+'-1','utf8')<=63,'Race worker application_name exceeds PostgreSQL limit');
      const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
      blocker.stdin.on('error',()=>{});
      let output='',workers=[];
      blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
      const exited=new Promise(resolve=>blocker.once('close',resolve));
      try{
       blocker.stdin.write("BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'NOTICE_LOCK_READY';\n");
       for(let i=0;i<100&&!output.includes('NOTICE_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
       assert.ok(output.includes('NOTICE_LOCK_READY'),'Notification race blocker not ready');
       workers=scenario.queries.map((query,i)=>execute(query.replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';")));
       const results=Promise.allSettled(workers);
       let waiting=false;
       for(let i=0;i<60&&!waiting;i++){
        waiting=sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';"))==='t';
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,100));
       }
       assert.ok(waiting,'Both restricted notification workers must reach lock contention');
       blocker.stdin.end('ROLLBACK;\n');await exited;settled=await results;
      }finally{
       if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
       await exited;await Promise.allSettled(workers);
      }
     }else settled=await Promise.allSettled(scenario.queries.map(execute));
     if(settled.some(x=>x.status!=='fulfilled'))throw Error('Restricted notification race failed: '+scenario.name);
     const actual=settled.map(x=>x.value).sort();
     assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected restricted notification race outcome: '+scenario.name);
     assert.equal(sync(guarded(scenario.verify)),'t');
     if(scenario.after)assert.equal(await execute(scenario.after),'t');
     if(scenario.verifyOutcome)assert.equal(sync(guarded(scenario.verifyOutcome(settled[0].value))),'t','Persisted claim must match worker outcome after follow-up denial');
     console.log('PASS Telegram restricted notification race: '+scenario.name);
    }finally{
     // Only a freshly created synthetic state row may be removed.
     if(scenario.requiresAccessStateRestore)sync(guarded("DELETE FROM private.account_access_state WHERE user_id='"+actor+"';"));
     console.log('Telegram restricted notice race scenario='+scenario.name+' phase=cleanup');
     try{sync(guarded(teardown));sql(absent+cleanActor);}
     catch(error){
      const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
      const phase=[...String(error?.stdout??'').matchAll(/^NOTICE_CLEANUP=(wrappers|routines|tables|schema-grants|memberships|roles)\r?$/gm)].at(-1)?.[1]??'preflight';
      console.error('Telegram restricted notice race cleanup phase='+phase+' sqlstate='+(state??'unknown'));
      throw Error('Restricted notification race cleanup unconfirmed');
     }
    }
   }
  },
  async verifyTelegramLifecycleRaces(claims){
   assert.ok(verified);
   const {telegramNotificationLifecycleRacePlan}=await import('./telegram-notification-lifecycle-race-plan.mjs');
   const plan=telegramNotificationLifecycleRacePlan(claims),actor=claims.candidate.sub;
   assert.match(actor,uuid);
   const roles=['pkaa_fixture_tg_user_life','pkaa_fixture_tg_founder_life','pkaa_tg_user_notice_owner','pkaa_tg_founder_notice_owner','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota'];
   const functions=['telegram_stamp_notification_consent()','telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','telegram_user_notice_deny(uuid,uuid)','telegram_founder_notice_deny(uuid,uuid)','telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)','telegram_lock_notice_recipient(uuid)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)','telegram_complete_delivery(text,uuid,text)','telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)'];
   const absent="IF "+[...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...functions.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected notification lifecycle race residue'; END IF;";
   // Refuse to modify even a synthetic fixture with pre-existing access state.
   // The suspension scenario may create only a new row for this exact actor.
   const cleanActor="IF EXISTS(SELECT 1 FROM private.account_access_state WHERE user_id='"+actor+"') THEN RAISE EXCEPTION 'Notification race requires fresh synthetic access state'; END IF;";
   const ddl=['telegram-persistence','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-founder-notification-capability','telegram-user-notification-capability','telegram-notification-consent-timing','telegram-notification-delivery-authorization','telegram-notification-denial','telegram-notification-delivery-completion'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   // Catalog installation deliberately revokes the installer's owner SET
   // path. Use the same narrow, temporary grantor sequence as the passing
   // sequential behavior fixture, before starting independent connections.
   const setup=`
    CREATE ROLE pkaa_fixture_tg_user_life NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    CREATE ROLE pkaa_fixture_tg_founder_life NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    GRANT pkaa_fixture_tg_user_life,pkaa_fixture_tg_founder_life TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
    GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_user_life,pkaa_fixture_tg_founder_life;
    GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
    SET LOCAL ROLE pkaa_tg_user_notice_owner;
    GRANT EXECUTE ON FUNCTION private.telegram_user_notice_authorize(uuid,uuid,bigint,text,text),private.telegram_user_notice_deny(uuid,uuid),private.telegram_user_notice_complete(uuid,text) TO pkaa_fixture_tg_user_life;
    RESET ROLE;
    SET LOCAL ROLE pkaa_tg_founder_notice_owner;
    GRANT EXECUTE ON FUNCTION private.telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint),private.telegram_founder_notice_deny(uuid,uuid),private.telegram_founder_notice_complete(uuid,text) TO pkaa_fixture_tg_founder_life;
    RESET ROLE;
    REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner FROM CURRENT_USER;
    DO $notice_race_grants$ DECLARE r text; o text; f text; BEGIN
     FOREACH r IN ARRAY ARRAY['user','founder'] LOOP
      o:='pkaa_fixture_tg_'||r||'_life';
      IF NOT has_schema_privilege(o,'private','USAGE') OR pg_has_role(o,'pkaa_tg_'||r||'_notice_owner','MEMBER') THEN RAISE EXCEPTION 'Unsafe notice race caller'; END IF;
      f:='private.telegram_'||r||'_notice_authorize(uuid,uuid,bigint,text,text'||CASE WHEN r='user' THEN '' ELSE ',bigint' END||')';
      IF NOT has_function_privilege(o,f,'EXECUTE') OR NOT has_function_privilege(o,'private.telegram_'||r||'_notice_deny(uuid,uuid)','EXECUTE') OR NOT has_function_privilege(o,'private.telegram_'||r||'_notice_complete(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Notice race wrapper grant ineffective' USING ERRCODE='42501'; END IF;
     END LOOP;
     IF has_function_privilege('pkaa_fixture_tg_user_life','private.telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_founder_life','private.telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_user_life','private.telegram_founder_notice_deny(uuid,uuid)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_founder_life','private.telegram_user_notice_deny(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Cross-bot race capability exposed'; END IF;
     IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND (pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') OR pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET')) THEN RAISE EXCEPTION 'Notice race installer SET path retained'; END IF;
    END $notice_race_grants$;`;
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];if(state)console.error('Telegram notification lifecycle race sqlstate='+state);reject(Error('Notification lifecycle race connection failed'));}else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   // Wrappers belong to the restricted owners, not necessarily to the
   // non-superuser installer. Reacquire SET only during guarded cleanup.
   // All these roles were checked absent before the disposable fixture.
   const ownedWrappers={
    pkaa_tg_user_notice_owner:['telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','telegram_user_notice_deny(uuid,uuid)','telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)'],
    pkaa_tg_founder_notice_owner:['telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','telegram_founder_notice_deny(uuid,uuid)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)']
   };
   const wrapperNames=new Set(Object.values(ownedWrappers).flat());
   // All dependencies are enumerated. Drop wrappers as their actual owners,
   // then remove the reviewed tables/routines and explicit schema grants.
   // Avoid broad DROP OWNED: restricted roles cannot necessarily perform
   // its cross-object ACL cleanup on the managed provider. DROP ROLE itself
   // must reject any unenumerated dependency; nothing is silently ignored.
   const teardown='GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; '+
    "SELECT 'NOTICE_CLEANUP=wrappers'; "+
    Object.entries(ownedWrappers).map(([owner,names])=>'SET LOCAL ROLE '+owner+'; DROP FUNCTION '+names.map(n=>'private.'+n).join(',')+'; RESET ROLE;').join(' ')+
    " SELECT 'NOTICE_CLEANUP=routines'; DROP FUNCTION "+functions.filter(n=>!wrapperNames.has(n)&&n!=='telegram_stamp_notification_consent()').map(n=>'private.'+n).join(',')+'; '+
    " SELECT 'NOTICE_CLEANUP=tables'; DROP TABLE "+tables.map(n=>'private.'+n).join(',')+'; DROP FUNCTION private.telegram_stamp_notification_consent(); '+
    " SELECT 'NOTICE_CLEANUP=schema-grants'; REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_user_life,pkaa_fixture_tg_founder_life,pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner; "+
    " SELECT 'NOTICE_CLEANUP=memberships'; REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner,pkaa_fixture_tg_user_life,pkaa_fixture_tg_founder_life FROM CURRENT_USER; "+
    " SELECT 'NOTICE_CLEANUP=roles'; DROP ROLE "+roles.join(',')+';';
   for(const scenario of plan){
    console.log('Telegram notification lifecycle race scenario='+scenario.name+' phase=preflight');
    sql(absent+cleanActor);
    try{sync(guarded(ddl+'\n'+setup));}
    catch(error){
     const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
     console.error('Telegram notification lifecycle race setup sqlstate='+(state??'unknown'));
     sql(absent+cleanActor);throw Error('Notification lifecycle race setup failed');
    }
    try{
     console.log('Telegram notification lifecycle race scenario='+scenario.name+' phase=seed');
     sync(guarded(scenario.seed));
     console.log('Telegram notification lifecycle race scenario='+scenario.name+' phase=concurrent-execution');
     let settled;
     if(scenario.blocker){
      const tag='pkaa-notice-race-'+randomUUID();
      assert.ok(Buffer.byteLength(tag+'-1','utf8')<=63,'Race worker application_name exceeds PostgreSQL limit');
      const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
      blocker.stdin.on('error',()=>{});
      let output='',workers=[];
      blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
      const exited=new Promise(resolve=>blocker.once('close',resolve));
      try{
       blocker.stdin.write("BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'NOTICE_LOCK_READY';\n");
       for(let i=0;i<100&&!output.includes('NOTICE_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
       assert.ok(output.includes('NOTICE_LOCK_READY'),'Notification race blocker not ready');
       workers=scenario.queries.map((query,i)=>execute(query.replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';")));
       const results=Promise.allSettled(workers);
       let waiting=false;
       for(let i=0;i<60&&!waiting;i++){
        waiting=sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';"))==='t';
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,100));
       }
       assert.ok(waiting,'Both restricted notification workers must reach lock contention');
       blocker.stdin.end('ROLLBACK;\n');await exited;settled=await results;
      }finally{
       if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
       await exited;await Promise.allSettled(workers);
      }
     }else settled=await Promise.allSettled(scenario.queries.map(execute));
     if(settled.some(x=>x.status!=='fulfilled'))throw Error('Notification lifecycle race failed: '+scenario.name);
     const actual=settled.map(x=>x.value);
     assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected notification lifecycle race outcome: '+scenario.name);
     const verification=scenario.verifyByOutcome?scenario.verifyByOutcome.find(entry=>JSON.stringify(entry.outcome)===JSON.stringify(actual))?.sql:scenario.verify;
     assert.ok(verification,'Missing ordered lifecycle outcome verification');
     const checks=sync(guarded(verification)).split(/\r?\n/);
     assert.ok(checks.length>0&&checks.every(value=>value==='t'),'Persisted lifecycle state must match every expected outcome');
     if(scenario.after)assert.equal(await execute(scenario.after),'t');
     console.log('PASS Telegram notification lifecycle race: '+scenario.name);
    }finally{
     // Only a freshly created synthetic state row may be removed.
     if(scenario.requiresFreshAccessState)sync(guarded("DELETE FROM private.account_access_state WHERE user_id='"+actor+"';"));
     console.log('Telegram notification lifecycle race scenario='+scenario.name+' phase=cleanup');
     try{sync(guarded(teardown));sql(absent+cleanActor);}
     catch(error){
      const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
      const phase=[...String(error?.stdout??'').matchAll(/^NOTICE_CLEANUP=(wrappers|routines|tables|schema-grants|memberships|roles)\r?$/gm)].at(-1)?.[1]??'preflight';
      console.error('Telegram notification lifecycle race cleanup phase='+phase+' sqlstate='+(state??'unknown'));
      throw Error('Notification lifecycle race cleanup unconfirmed');
     }
    }
   }
  },
  async verifyTelegramDecisionRaces(claims){
   assert.ok(verified);
   const {telegramNotificationDecisionRacePlan}=await import('./telegram-notification-decision-race-plan.mjs');
   const plan=telegramNotificationDecisionRacePlan(claims),actor=claims.candidate.sub;
   assert.match(actor,uuid);
   const roles=['pkaa_fixture_tg_user_decision','pkaa_fixture_tg_founder_decision','pkaa_tg_user_notice_owner','pkaa_tg_founder_notice_owner','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota'];
   const functions=['telegram_user_notice_decide(uuid,uuid,bigint,text,text)','telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint)','telegram_stamp_notification_consent()','telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','telegram_user_notice_deny(uuid,uuid)','telegram_founder_notice_deny(uuid,uuid)','telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)','telegram_lock_notice_recipient(uuid)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)','telegram_complete_delivery(text,uuid,text)','telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)'];
   const absent="IF "+[...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...functions.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected notification decision race residue'; END IF;";
   // Refuse to modify even a synthetic fixture with pre-existing access state.
   // The suspension scenario may create only a new row for this exact actor.
   const cleanActor="IF EXISTS(SELECT 1 FROM private.account_access_state WHERE user_id='"+actor+"') THEN RAISE EXCEPTION 'Notification race requires fresh synthetic access state'; END IF;";
   const ddl=['telegram-persistence','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-founder-notification-capability','telegram-user-notification-capability','telegram-notification-consent-timing','telegram-notification-delivery-authorization','telegram-notification-denial','telegram-notification-delivery-completion','telegram-notification-authorization-decision'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   // Catalog installation deliberately revokes the installer's owner SET
   // path. Use the same narrow, temporary grantor sequence as the passing
   // sequential behavior fixture, before starting independent connections.
   const setup=`
    CREATE ROLE pkaa_fixture_tg_user_decision NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    CREATE ROLE pkaa_fixture_tg_founder_decision NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    GRANT pkaa_fixture_tg_user_decision,pkaa_fixture_tg_founder_decision TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
    GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_user_decision,pkaa_fixture_tg_founder_decision;
    GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
    SET LOCAL ROLE pkaa_tg_user_notice_owner;
    GRANT EXECUTE ON FUNCTION private.telegram_user_notice_decide(uuid,uuid,bigint,text,text),private.telegram_user_notice_complete(uuid,text) TO pkaa_fixture_tg_user_decision;
    RESET ROLE;
    SET LOCAL ROLE pkaa_tg_founder_notice_owner;
    GRANT EXECUTE ON FUNCTION private.telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint),private.telegram_founder_notice_complete(uuid,text) TO pkaa_fixture_tg_founder_decision;
    RESET ROLE;
    REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner FROM CURRENT_USER;
    DO $notice_race_grants$ DECLARE r text; o text; f text; BEGIN
     FOREACH r IN ARRAY ARRAY['user','founder'] LOOP
      o:='pkaa_fixture_tg_'||r||'_decision';
      IF NOT has_schema_privilege(o,'private','USAGE') OR pg_has_role(o,'pkaa_tg_'||r||'_notice_owner','MEMBER') THEN RAISE EXCEPTION 'Unsafe notice race caller'; END IF;
      f:='private.telegram_'||r||'_notice_decide(uuid,uuid,bigint,text,text'||CASE WHEN r='user' THEN '' ELSE ',bigint' END||')';
      IF NOT has_function_privilege(o,f,'EXECUTE') OR has_function_privilege(o,'private.telegram_'||r||'_notice_deny(uuid,uuid)','EXECUTE') OR has_function_privilege(o,replace(f,'_decide(','_authorize('),'EXECUTE') OR has_any_column_privilege(o,'private.telegram_delivery_receipts','SELECT,INSERT,UPDATE') OR NOT has_function_privilege(o,'private.telegram_'||r||'_notice_complete(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Notice race wrapper grant ineffective' USING ERRCODE='42501'; END IF;
     END LOOP;
     IF has_function_privilege('pkaa_fixture_tg_user_decision','private.telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_founder_decision','private.telegram_user_notice_decide(uuid,uuid,bigint,text,text)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_user_decision','private.telegram_founder_notice_complete(uuid,text)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_founder_decision','private.telegram_user_notice_complete(uuid,text)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_user_decision','private.telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_founder_decision','private.telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_user_decision','private.telegram_founder_notice_deny(uuid,uuid)','EXECUTE') OR has_function_privilege('pkaa_fixture_tg_founder_decision','private.telegram_user_notice_deny(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Cross-bot race capability exposed'; END IF;
     IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND (pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') OR pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET')) THEN RAISE EXCEPTION 'Notice race installer SET path retained'; END IF;
    END $notice_race_grants$;`;
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];if(state)console.error('Telegram notification decision race sqlstate='+state);reject(Error('Notification decision race connection failed'));}else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   // Wrappers belong to the restricted owners, not necessarily to the
   // non-superuser installer. Reacquire SET only during guarded cleanup.
   // All these roles were checked absent before the disposable fixture.
   const ownedWrappers={
    pkaa_tg_user_notice_owner:['telegram_user_notice_decide(uuid,uuid,bigint,text,text)','telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','telegram_user_notice_deny(uuid,uuid)','telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)'],
    pkaa_tg_founder_notice_owner:['telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint)','telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','telegram_founder_notice_deny(uuid,uuid)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)']
   };
   const wrapperNames=new Set(Object.values(ownedWrappers).flat());
   // All dependencies are enumerated. Drop wrappers as their actual owners,
   // then remove the reviewed tables/routines and explicit schema grants.
   // Avoid broad DROP OWNED: restricted roles cannot necessarily perform
   // its cross-object ACL cleanup on the managed provider. DROP ROLE itself
   // must reject any unenumerated dependency; nothing is silently ignored.
   const teardown='GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; '+
    "SELECT 'NOTICE_CLEANUP=wrappers'; "+
    Object.entries(ownedWrappers).map(([owner,names])=>'SET LOCAL ROLE '+owner+'; DROP FUNCTION '+names.map(n=>'private.'+n).join(',')+'; RESET ROLE;').join(' ')+
    " SELECT 'NOTICE_CLEANUP=routines'; DROP FUNCTION "+functions.filter(n=>!wrapperNames.has(n)&&n!=='telegram_stamp_notification_consent()').map(n=>'private.'+n).join(',')+'; '+
    " SELECT 'NOTICE_CLEANUP=tables'; DROP TABLE "+tables.map(n=>'private.'+n).join(',')+'; DROP FUNCTION private.telegram_stamp_notification_consent(); '+
    " SELECT 'NOTICE_CLEANUP=schema-grants'; REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_user_decision,pkaa_fixture_tg_founder_decision,pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner; "+
    " SELECT 'NOTICE_CLEANUP=memberships'; REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner,pkaa_fixture_tg_user_decision,pkaa_fixture_tg_founder_decision FROM CURRENT_USER; "+
    " SELECT 'NOTICE_CLEANUP=roles'; DROP ROLE "+roles.join(',')+';';
   for(const scenario of plan){
    console.log('Telegram notification decision race scenario='+scenario.name+' phase=preflight');
    sql(absent+cleanActor);
    try{sync(guarded(ddl+'\n'+setup));}
    catch(error){
     const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
     console.error('Telegram notification decision race setup sqlstate='+(state??'unknown'));
     sql(absent+cleanActor);throw Error('Notification decision race setup failed');
    }
    try{
     console.log('Telegram notification decision race scenario='+scenario.name+' phase=seed');
     sync(guarded(scenario.seed));
     console.log('Telegram notification decision race scenario='+scenario.name+' phase=concurrent-execution');
     let settled;
     if(scenario.blocker){
      const tag='pkaa-notice-race-'+randomUUID();
      assert.ok(Buffer.byteLength(tag+'-1','utf8')<=63,'Race worker application_name exceeds PostgreSQL limit');
      const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
      blocker.stdin.on('error',()=>{});
      let output='',workers=[];
      blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
      const exited=new Promise(resolve=>blocker.once('close',resolve));
      try{
       blocker.stdin.write("BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'NOTICE_LOCK_READY';\n");
       for(let i=0;i<100&&!output.includes('NOTICE_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
       assert.ok(output.includes('NOTICE_LOCK_READY'),'Notification race blocker not ready');
       workers=scenario.queries.map((query,i)=>execute(query.replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';")));
       const results=Promise.allSettled(workers);
       let waiting=false;
       for(let i=0;i<60&&!waiting;i++){
        waiting=sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';"))==='t';
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,100));
       }
       assert.ok(waiting,'Both restricted notification workers must reach lock contention');
       blocker.stdin.end('ROLLBACK;\n');await exited;settled=await results;
      }finally{
       if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
       await exited;await Promise.allSettled(workers);
      }
     }else settled=await Promise.allSettled(scenario.queries.map(execute));
     if(settled.some(x=>x.status!=='fulfilled'))throw Error('Notification decision race failed: '+scenario.name);
     const actual=settled.map(x=>x.value);
     assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected notification decision race outcome: '+scenario.name);
     const verification=scenario.verifyByOutcome?scenario.verifyByOutcome.find(entry=>JSON.stringify(entry.outcome)===JSON.stringify(actual))?.sql:scenario.verify;
     assert.ok(verification,'Missing ordered decision outcome verification');
     const checks=sync(guarded(verification)).split(/\r?\n/);
     assert.ok(checks.length>0&&checks.every(value=>value==='t'),'Persisted decision state must match every expected outcome');
     if(scenario.after)assert.equal(await execute(scenario.after),'t');
     console.log('PASS Telegram notification decision race: '+scenario.name);
    }finally{
     // Only a freshly created synthetic state row may be removed.
     if(scenario.requiresFreshAccessState)sync(guarded("DELETE FROM private.account_access_state WHERE user_id='"+actor+"';"));
     console.log('Telegram notification decision race scenario='+scenario.name+' phase=cleanup');
     try{sync(guarded(teardown));sql(absent+cleanActor);}
     catch(error){
      const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
      const phase=[...String(error?.stdout??'').matchAll(/^NOTICE_CLEANUP=(wrappers|routines|tables|schema-grants|memberships|roles)\r?$/gm)].at(-1)?.[1]??'preflight';
      console.error('Telegram notification decision race cleanup phase='+phase+' sqlstate='+(state??'unknown'));
      throw Error('Notification decision race cleanup unconfirmed');
     }
    }
   }
  },
  async verifyTelegramNotificationLifecycle(claims){
   assert.ok(verified);
   const {telegramNotificationLifecycleSql}=await import('./telegram-notification-lifecycle-acceptance.mjs');
   const stages=['telegram-persistence','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-founder-notification-capability','telegram-user-notification-capability','telegram-notification-consent-timing','telegram-notification-delivery-authorization','telegram-notification-denial','telegram-notification-delivery-completion'];
   const stage=n=>'\\echo TG_LIFECYCLE_STAGE='+n+'\n';
   const ddl=stages.map(n=>stage(n)+readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const roles=['pkaa_fixture_tg_user_life','pkaa_fixture_tg_founder_life','pkaa_tg_user_notice_owner','pkaa_tg_founder_notice_owner','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota'];
   const functions=['telegram_stamp_notification_consent()','telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','telegram_user_notice_deny(uuid,uuid)','telegram_founder_notice_deny(uuid,uuid)','telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)','telegram_lock_notice_recipient(uuid)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)','telegram_complete_delivery(text,uuid,text)','telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)'];
   const absent="IF "+[...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...functions.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Telegram lifecycle residue'; END IF;";
   const check=absent+" IF to_regclass('private.account_access_state') IS NULL THEN RAISE EXCEPTION 'Missing reviewed account access fixture'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:stage('prerequisites')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+stage('behavior')+telegramNotificationLifecycleSql(claims)+'\n'+stage('rollback')+'ROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const allowedStages=new Set(['prerequisites',...stages,'behavior','rollback']);
    const failedStage=[...String(error?.stdout??'').matchAll(/^TG_LIFECYCLE_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
    const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    console.error('Telegram notification lifecycle stage='+(allowedStages.has(failedStage)?failedStage:'unknown'));
    if(state)console.error('Telegram notification lifecycle sqlstate='+state);
    const detail=String(error?.stderr??'');
    const category=[
     [/must be owner of function/i,'wrapper-owner'],
     [/permission denied for schema private/i,'private-schema'],
     [/permission denied for schema auth/i,'auth-schema'],
     [/permission denied for table telegram_delivery_receipts/i,'receipt-table'],
     [/permission denied for table telegram_notification_queue/i,'queue-table'],
     [/permission denied for function telegram_/i,'restricted-routine'],
     [/permission denied to set role/i,'fixture-role-switch'],
     [/Lifecycle wrapper grant ineffective/i,'fixture-wrapper-grant'],
     [/row-level security policy/i,'row-policy'],
     [/Generic completion bypass retained/i,'generic-completion-bypass'],
     [/installer SET path retained|installer access retained/i,'installer-membership'],
     [/dependent objects still exist|cannot drop role/i,'cleanup-dependency'],
     [/Lifecycle exact receipt identity mismatch|Lifecycle persisted state mismatch/i,'receipt-state-mismatch']
    ].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram notification lifecycle category='+category);
    sql(absent);
    throw Error('Disposable Telegram notification lifecycle acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram restricted notification authorization, denial and completion lifecycle with disposable rollback; no live delivery or source provenance claim');
  },
  async verifyTelegramNotificationDecision(claims){
   assert.ok(verified);
   const {telegramNotificationDecisionSql}=await import('./telegram-notification-decision-acceptance.mjs');
   const stages=['telegram-persistence','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-founder-notification-capability','telegram-user-notification-capability','telegram-notification-consent-timing','telegram-notification-delivery-authorization','telegram-notification-denial','telegram-notification-delivery-completion','telegram-notification-authorization-decision'];
   const stage=n=>'\\echo TG_DECISION_STAGE='+n+'\n';
   const ddl=stages.map(n=>stage(n)+readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const roles=['pkaa_fixture_tg_user_decision','pkaa_fixture_tg_founder_decision','pkaa_tg_user_notice_owner','pkaa_tg_founder_notice_owner','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota'];
   const functions=['telegram_user_notice_decide(uuid,uuid,bigint,text,text)','telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint)','telegram_stamp_notification_consent()','telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','telegram_user_notice_deny(uuid,uuid)','telegram_founder_notice_deny(uuid,uuid)','telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)','telegram_lock_notice_recipient(uuid)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)','telegram_complete_delivery(text,uuid,text)','telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)'];
   const absent="IF "+[...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...functions.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Telegram decision residue'; END IF;";
   const check=absent+" IF to_regclass('private.account_access_state') IS NULL THEN RAISE EXCEPTION 'Missing reviewed account access fixture'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:stage('prerequisites')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+stage('behavior')+telegramNotificationDecisionSql(claims)+'\n'+stage('rollback')+'ROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const allowedStages=new Set(['prerequisites',...stages,'behavior','rollback']);
    const failedStage=[...String(error?.stdout??'').matchAll(/^TG_DECISION_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
    const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    console.error('Telegram notification decision stage='+(allowedStages.has(failedStage)?failedStage:'unknown'));
    if(state)console.error('Telegram notification decision sqlstate='+state);
    const detail=String(error?.stderr??'');
    const category=[
     [/must be owner of function/i,'wrapper-owner'],
     [/permission denied for schema private/i,'private-schema'],
     [/permission denied for schema auth/i,'auth-schema'],
     [/permission denied for table telegram_delivery_receipts/i,'receipt-table'],
     [/permission denied for table telegram_notification_queue/i,'queue-table'],
     [/permission denied for function telegram_/i,'restricted-routine'],
     [/permission denied to set role/i,'fixture-role-switch'],
     [/Unsafe decision fixture ACL/i,'fixture-wrapper-grant'],
     [/row-level security policy/i,'row-policy'],
     [/Generic completion bypass retained/i,'generic-completion-bypass'],
     [/installer SET path retained|installer access retained/i,'installer-membership'],
     [/dependent objects still exist|cannot drop role/i,'cleanup-dependency'],
     [/Exact decision receipt state mismatch|Unexpected decision receipt count/i,'receipt-state-mismatch']
    ].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram notification decision category='+category);
    sql(absent);
    throw Error('Disposable Telegram notification decision acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram restricted atomic notification decision with disposable rollback; no live delivery or source provenance claim');
  },
  async verifyTelegramNotificationCapability(claims){
   assert.ok(verified);
   const {telegramNotificationBehaviorSql}=await import('./telegram-notification-behavior-acceptance.mjs');
   // The shared capability catalog checks account routines as well as notification routines.
   const stages=['telegram-persistence','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-founder-notification-capability','telegram-user-notification-capability'];
   const stage=n=>'\\echo TG_NOTICE_STAGE='+n+'\n';
   const ddl=stages.map(n=>stage(n)+readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const acceptance=readFileSync(new URL('./telegram-notification-capability-acceptance.sql',import.meta.url),'utf8');
   const absent="IF to_regclass('private.telegram_notification_queue') IS NOT NULL OR to_regclass('private.telegram_delivery_receipts') IS NOT NULL OR to_regrole('pkaa_fixture_tg_user_notice') IS NOT NULL OR to_regrole('pkaa_fixture_tg_founder_notice') IS NOT NULL OR to_regrole('pkaa_tg_user_notice_owner') IS NOT NULL OR to_regrole('pkaa_tg_founder_notice_owner') IS NOT NULL OR to_regrole('pkaa_telegram_user_notice') IS NOT NULL OR to_regrole('pkaa_telegram_founder_notice') IS NOT NULL OR to_regprocedure('private.telegram_lock_notice_recipient(uuid)') IS NOT NULL OR to_regprocedure('private.telegram_user_notice_claim(uuid)') IS NOT NULL OR to_regprocedure('private.telegram_user_notice_complete(uuid,text)') IS NOT NULL OR to_regprocedure('private.telegram_founder_notice_claim(uuid,bigint)') IS NOT NULL OR to_regprocedure('private.telegram_founder_notice_complete(uuid,text)') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected Telegram notification capability residue'; END IF;";
   // The shared catalog also installs account, admission and AI reservation routines.
   // Require all those disposable dependencies to be absent before and after the fixture.
   const dependencyAbsent="IF to_regclass('private.telegram_account_links') IS NOT NULL OR to_regclass('private.telegram_identity_replays') IS NOT NULL OR to_regclass('private.telegram_notification_preferences') IS NOT NULL OR to_regclass('private.telegram_webhook_receipts') IS NOT NULL OR to_regclass('private.telegram_ai_quota') IS NOT NULL OR to_regprocedure('private.telegram_link_account(uuid,text,bigint,text,bigint)') IS NOT NULL OR to_regprocedure('private.telegram_unlink_account(uuid,text)') IS NOT NULL OR to_regprocedure('private.telegram_set_notification_preferences(uuid,text,boolean,text)') IS NOT NULL OR to_regprocedure('private.telegram_admit_update(text,bigint)') IS NOT NULL OR to_regprocedure('private.telegram_reserve_ai_unit(text)') IS NOT NULL OR to_regprocedure('private.telegram_complete_delivery(text,uuid,text)') IS NOT NULL OR to_regprocedure('private.telegram_claim_user_notification(uuid)') IS NOT NULL OR to_regprocedure('private.telegram_claim_founder_notification(uuid,bigint)') IS NOT NULL OR to_regrole('pkaa_telegram_account') IS NOT NULL OR to_regrole('pkaa_telegram_user_bot') IS NOT NULL OR to_regrole('pkaa_telegram_founder_bot') IS NOT NULL OR to_regrole('pkaa_telegram_user_ai') IS NOT NULL OR to_regrole('pkaa_telegram_founder_ai') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected Telegram shared dependency residue'; END IF;";
   const check=absent+dependencyAbsent+" IF to_regclass('private.account_access_state') IS NULL THEN RAISE EXCEPTION 'Missing reviewed account access fixture'; END IF;";

   // Reproduce the omitted dependency that previously caused SQLSTATE 42883.
   // All cases must reject the actual review SQL before creating any roles.
   const capabilitySql=readFileSync(new URL('../database/review/telegram-server-capabilities.sql',import.meta.url),'utf8');
   for(const [files,expected] of [
    [[], 'Missing Telegram capability table prerequisite: telegram_account_links'],
    [['telegram-persistence','telegram-atomic-admission','telegram-notification-reservation'], 'Missing Telegram capability routine prerequisite: telegram_link_account(uuid,text,bigint,text,bigint)'],
    [['telegram-persistence','telegram-atomic-admission','telegram-account-transactions'], 'Missing Telegram capability routine prerequisite: telegram_claim_user_notification(uuid)']
   ]){
    const prerequisites=files.map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
    let rejected=false;
    try{
     execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:'BEGIN; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+prerequisites+'\n'+capabilitySql+'\nROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:15000});
    }catch(error){
     const detail=String(error?.stderr??'');
     const state=detail.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
     if(state!=='55000'||!detail.includes(expected)){
      console.error('Telegram prerequisite negative test sqlstate='+(state??'unknown'));
      throw Error('Unexpected Telegram prerequisite rejection');
     }
     rejected=true;
    }
    assert.ok(rejected,'Incomplete Telegram capability prerequisites must fail');
    sql(absent+dependencyAbsent);
   }
   console.log('PASS missing Telegram capability prerequisites reject with exact SQLSTATE and no reserved role residue');

   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:stage('prerequisites')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+stage('catalog')+acceptance+'\n'+stage('behavior')+telegramNotificationBehaviorSql(claims)+'\n'+stage('rollback')+'ROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const allowedStages=new Set(['prerequisites',...stages,'catalog','behavior','rollback']);
    const failedStage=[...String(error?.stdout??'').matchAll(/^TG_NOTICE_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
    const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    console.error('Telegram notification capability stage='+(allowedStages.has(failedStage)?failedStage:'unknown'));
    if(state)console.error('Telegram notification capability sqlstate='+state);
    // Fixed error categories only; do not emit raw database errors, claims or identifiers.
    const detail=String(error?.stderr??'');
    const category=[
     [/permission denied for schema auth/i,'auth-schema'],
     [/permission denied for schema private/i,'private-schema'],
     [/permission denied for table users/i,'auth-users'],
     [/permission denied for table user_roles/i,'foundation-roles'],
     [/permission denied for table account_access_state/i,'account-access-state'],
     [/permission denied for table telegram_notification_queue/i,'queue-table'],
     [/permission denied for table telegram_delivery_receipts/i,'receipt-table'],
     [/permission denied for table telegram_account_links/i,'account-links-table'],
     [/permission denied for table telegram_notification_preferences/i,'preferences-table'],
     [/permission denied for function telegram_lock_notice_recipient/i,'recipient-lock-helper'],
     [/permission denied for function telegram_complete_delivery/i,'completion-helper'],
     [/permission denied for function telegram_(user|founder)_notice_(claim|complete)/i,'notice-wrapper'],
     [/permission denied to set role/i,'fixture-role-switch'],
     [/new row violates row-level security policy/i,'row-policy-denial'],
     [/Disposable notice caller grant ineffective/i,'fixture-wrapper-grant-ineffective'],
     [/permission denied to grant|must be owner/i,'fixture-grant-authority']
    ].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram notification capability category='+category);
    throw Error('Disposable Telegram notification capability catalog or behavioral acceptance failed');
   }
   sql(absent+dependencyAbsent);
   console.log('PASS Telegram dual notification capability catalogs and synthetic restricted notification behavior with disposable rollback; no source provenance or live delivery claim');
  },
  async verifyTelegramFoundationBridge(claims){
   assert.ok(verified);
   const {telegramFoundationBridgeSql}=await import('./telegram-foundation-bridge-acceptance.mjs');
   const ddl=readFileSync(new URL('../database/review/telegram-foundation-participant-bridge.sql',import.meta.url),'utf8');
   const absent="IF to_regprocedure('private.telegram_foundation_participant(uuid,text)') IS NOT NULL OR to_regrole('pkaa_fixture_tg_foundation_bridge') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected Foundation bridge fixture residue'; END IF;";
   const check=absent+" IF to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Missing reviewed participant session lock'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+telegramFoundationBridgeSql(claims)+'\nROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const detail=String(error?.stderr??'');
    const state=detail.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    const category=[[/permission denied for schema auth/i,'provider-auth-schema'],[/permission denied for table (sessions|users|user_roles)/i,'foundation-table'],[/Bridge fixture grant ineffective/i,'fixture-grant'],[/Unexpected bridge fixture direct Foundation capability/i,'direct-foundation-capability'],[/Bridge (candidate|employer) identity mismatch/i,'positive-control'],[/Bridge admitted unauthorized participant/i,'negative-control']].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram Foundation bridge sqlstate='+(state??'unknown')+' category='+category);
    sql(absent);
    throw Error('Disposable Telegram Foundation bridge acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram Foundation participant bridge with verified synthetic identities, invalid claim denial and no direct Auth schema or table capability; disposable rollback only');
  },
  async verifyTelegramFoundationIdentity(claims){
   assert.ok(verified);
   const {telegramFoundationIdentitySql}=await import('./telegram-foundation-identity-acceptance.mjs');
   const ddl=readFileSync(new URL('../database/review/telegram-foundation-identity.sql',import.meta.url),'utf8');
   const absent="IF to_regprocedure('private.telegram_foundation_claim_identity()') IS NOT NULL OR to_regprocedure('private.telegram_foundation_owns_actor(uuid)') IS NOT NULL OR to_regprocedure('private.telegram_foundation_owns_session(uuid,uuid)') IS NOT NULL OR to_regrole('pkaa_fixture_tg_identity') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected Foundation identity fixture residue'; END IF;";
   const check=absent;
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+telegramFoundationIdentitySql(claims)+'\nROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const detail=String(error?.stderr??'');
    const state=detail.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    const category=[[/permission denied for schema auth/i,'provider-auth-schema'],[/permission denied for table (sessions|users|user_roles)/i,'foundation-table'],[/Identity fixture grant ineffective/i,'fixture-grant'],[/Unexpected identity fixture capability/i,'direct-foundation-capability'],[/Foundation identity predicate mismatch/i,'claim-isolation']].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram Foundation identity sqlstate='+(state??'unknown')+' category='+category);
    sql(absent);
    throw Error('Disposable Telegram Foundation identity acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram Foundation identity predicates with verified synthetic claims, claim isolation and no direct Auth capability; disposable rollback only, not live authorization');
  },
  async verifyTelegramFoundationProof(claims){
   assert.ok(verified);
   const {telegramFoundationProofSql}=await import('./telegram-foundation-proof-acceptance.mjs');
   const stages=['telegram-reauthentication-proofs','telegram-foundation-participant-bridge','telegram-foundation-identity','telegram-foundation-proof-consumption'];
   const stage=n=>'\\echo TG_FOUNDATION_PROOF_STAGE='+n+'\n';
   const ddl=stages.map(n=>stage(n)+readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const signatures=['telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)'];
   const absent="IF to_regclass('private.telegram_reauthentication_proofs') IS NOT NULL OR to_regrole('pkaa_fixture_tg_foundation_proof') IS NOT NULL OR "+signatures.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL").join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation proof fixture residue'; END IF;";
   const check=absent+" IF to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Missing reviewed participant session lock'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:stage('preflight')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+stage('behavior')+telegramFoundationProofSql(claims)+'\n'+stage('rollback')+'ROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const detail=String(error?.stderr??'');
    const state=detail.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    const phase=[...String(error?.stdout??'').matchAll(/^TG_FOUNDATION_PROOF_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
    const category=[[/permission denied for schema auth/i,'provider-auth-schema'],[/permission denied for table telegram_reauthentication_proofs/i,'proof-table'],[/row-level security policy/i,'row-policy'],[/fixture grant ineffective/i,'fixture-grant'],[/fixture exceeds boundary/i,'fixture-boundary'],[/positive control failed/i,'positive-control'],[/Foreign proof visible/i,'foreign-proof'],[/persisted state mismatch/i,'persisted-state']].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram Foundation proof stage='+(['preflight',...stages,'behavior','rollback'].includes(phase)?phase:'unknown')+' sqlstate='+(state??'unknown')+' category='+category);
    sql(absent);
    throw Error('Disposable Telegram Foundation proof acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram Foundation proof consumption with forced RLS, exact identity, replay and rollback; no direct managed Auth access or issuance provenance claim');
  },
  async verifyTelegramAccountFoundationRls(claims){
   assert.ok(verified);
   const {telegramAccountFoundationRlsSql}=await import('./telegram-account-foundation-rls-acceptance.mjs');
   const stages=['telegram-persistence','telegram-reauthentication-proofs','telegram-foundation-identity','telegram-account-foundation-rls'];
   const stage=n=>'\\echo TG_ACCOUNT_RLS_STAGE='+n+'\n';
   const ddl=stages.map(n=>stage(n)+readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const tables=['telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota','telegram_reauthentication_proofs'];
   const routines=['telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)'];
   const absent="IF "+[...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...routines.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL"),"to_regrole('pkaa_tg_account_owner') IS NOT NULL"].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation account RLS residue'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:stage('preflight')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+absent+' END $fixture$;\n'+ddl+'\n'+stage('behavior')+telegramAccountFoundationRlsSql(claims)+'\n'+stage('rollback')+'ROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    const failed=[...String(error?.stdout??'').matchAll(/^TG_ACCOUNT_RLS_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
    const allowed=new Set(['preflight',...stages,'behavior','rollback']);
    const category=[[/Unsafe Foundation account RLS capability/i,'unsafe-capability'],[/Foundation RLS identity grant ineffective/i,'identity-grant'],[/forced RLS prerequisite missing/i,'forced-rls'],[/permission denied for schema auth/i,'managed-auth-dependency'],[/Forbidden Foundation RLS mutation admitted|Foreign .* mutation admitted|Foreign link deletion admitted/i,'mutation-isolation'],[/RLS isolation mismatch|Foreign session exposed proof rows|Invalid claim exposed account rows|Employer isolation mismatch/i,'read-isolation'],[/positive control failed/i,'positive-control'],[/Foundation RLS final state mismatch/i,'persisted-state'],[/membership retained|SET path retained/i,'membership-cleanup']].find(([pattern])=>pattern.test(String(error?.stderr??'')))?.[1]??'unclassified';
    console.error('Telegram Foundation account RLS stage='+(allowed.has(failed)?failed:'unknown')+' sqlstate='+(state??'unknown')+' category='+category);
    sql(absent);
    throw Error('Disposable Telegram Foundation account RLS acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram alternative Foundation account RLS isolation and replay denial; disposable rollback only, not live authorization');
  },
  async verifyTelegramFoundationReplay(claims){
   assert.ok(verified);
   const {telegramFoundationReplaySql}=await import('./telegram-foundation-replay-acceptance.mjs');
   const stages=['telegram-persistence','telegram-foundation-participant-bridge','telegram-foundation-replay'];
   const stage=n=>'\\echo TG_FOUNDATION_REPLAY_STAGE='+n+'\n';
   const ddl=stages.map(n=>stage(n)+readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const tables=['telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota'];
   const routines=['telegram_foundation_participant(uuid,text)','telegram_reserve_replay_via_foundation(uuid,text,text,bigint)'];
   const roles=['pkaa_tg_replay_owner','pkaa_fixture_tg_replay'];
   const absent="IF "+[...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...routines.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL"),...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation replay fixture residue'; END IF;";
   const check=absent+" IF to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Missing reviewed participant session lock'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:stage('preflight')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+stage('behavior')+telegramFoundationReplaySql(claims)+'\n'+stage('rollback')+'ROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch(error){
    const detail=String(error?.stderr??'');
    const state=detail.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    const failed=[...String(error?.stdout??'').matchAll(/^TG_FOUNDATION_REPLAY_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
    const allowed=new Set(['preflight',...stages,'behavior','rollback']);
    const category=[[/Unsafe Foundation replay capability|Replay caller exceeds boundary/i,'capability-boundary'],[/Replay fixture grant ineffective/i,'fixture-grant'],[/Replay forced RLS missing|row-level security policy/i,'row-policy'],[/permission denied for schema auth/i,'managed-auth-dependency'],[/permission denied for table telegram_identity_replays/i,'replay-table'],[/Replay result mismatch|positive control failed/i,'reservation-result'],[/Unauthorized replay reservation admitted|Direct replay access admitted/i,'unauthorized-access'],[/Replay persisted state mismatch/i,'persisted-state'],[/membership retained|SET path retained/i,'membership-cleanup']].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram Foundation replay stage='+(allowed.has(failed)?failed:'unknown')+' sqlstate='+(state??'unknown')+' category='+category);
    sql(absent);
    throw Error('Disposable Telegram Foundation replay acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram Foundation replay reservation, restricted caller, duplicate denial and atomic rollback; no signature provenance or live activation claim');
  },
  async verifyTelegramFoundationReplayRaces(claims){
   assert.ok(verified);
   const {telegramFoundationReplayRacePlan}=await import('./telegram-foundation-replay-race-plan.mjs');
   const plan=telegramFoundationReplayRacePlan(claims);
   const roles=['pkaa_tg_replay_owner','pkaa_fixture_tg_replay_race'];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota'];
   const routines=['telegram_foundation_participant(uuid,text)','telegram_reserve_replay_via_foundation(uuid,text,text,bigint)'];
   const absent="IF "+[...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...routines.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation replay race residue'; END IF;";
   const ddl=['telegram-persistence','telegram-foundation-participant-bridge','telegram-foundation-replay'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const setup=[
    'CREATE ROLE pkaa_fixture_tg_replay_race NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;',
    'GRANT pkaa_fixture_tg_replay_race TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;',
    'GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_replay_race;',
    'GRANT pkaa_tg_replay_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;',
    'SET LOCAL ROLE pkaa_tg_replay_owner;',
    'GRANT EXECUTE ON FUNCTION private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint) TO pkaa_fixture_tg_replay_race;',
    'RESET ROLE; REVOKE pkaa_tg_replay_owner FROM CURRENT_USER;',
    "DO $acl$ BEGIN IF NOT has_function_privilege('pkaa_fixture_tg_replay_race','private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint)','EXECUTE') OR NOT has_schema_privilege('pkaa_fixture_tg_replay_race','private','USAGE') OR has_schema_privilege('pkaa_fixture_tg_replay_race','auth','USAGE') OR has_schema_privilege('pkaa_fixture_tg_replay_race','private','CREATE') OR has_any_column_privilege('pkaa_fixture_tg_replay_race','private.telegram_identity_replays','SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('pkaa_fixture_tg_replay_race','private.telegram_identity_replays','DELETE,TRUNCATE,TRIGGER') OR has_function_privilege('pkaa_fixture_tg_replay_race','private.telegram_foundation_participant(uuid,text)','EXECUTE') OR pg_has_role('pkaa_fixture_tg_replay_race','pkaa_tg_replay_owner','MEMBER') OR pg_has_role('pkaa_fixture_tg_replay_race','authenticated','MEMBER') OR pg_has_role('pkaa_fixture_tg_replay_race','service_role','MEMBER') THEN RAISE EXCEPTION 'Unsafe replay race fixture capability'; END IF; END $acl$;"
   ].join('\n');
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram replay race worker sqlstate='+(state??'unknown'));reject(Error('Foundation replay race worker failed'));}
     else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   const dbEpoch=()=>{
    const value=sync(guarded('SELECT floor(extract(epoch from clock_timestamp()))::bigint;'));
    assert.match(value,/^[0-9]{1,12}$/);const n=Number(value);assert.ok(Number.isSafeInteger(n));return n;
   };
   const verify=query=>{
    const checks=sync(guarded(query)).split(/\r?\n/);
    assert.ok(checks.length>0&&checks.every(x=>x==='t'),'Persisted replay race state mismatch');
   };
   const teardown='GRANT pkaa_tg_replay_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE pkaa_tg_replay_owner; DROP FUNCTION private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint); RESET ROLE; DROP FUNCTION private.telegram_foundation_participant(uuid,text); DROP TABLE '+tables.map(n=>'private.'+n).join(',')+'; REVOKE USAGE ON SCHEMA private FROM pkaa_tg_replay_owner,pkaa_fixture_tg_replay_race; REVOKE pkaa_tg_replay_owner,pkaa_fixture_tg_replay_race FROM CURRENT_USER; DROP ROLE pkaa_tg_replay_owner,pkaa_fixture_tg_replay_race;';
   for(const scenario of plan){
    console.log('Telegram Foundation replay race scenario='+scenario.name+' phase=preflight');
    sql(absent);
    try{sync(guarded(ddl+'\n'+setup));}
    catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram replay race setup sqlstate='+(state??'unknown'));sql(absent);throw Error('Replay race setup failed');}
    try{
     let settled;
     if(scenario.blocker){
      const tag='pkaa-replay-race-'+randomUUID();
      assert.ok(Buffer.byteLength(tag+'-1','utf8')<=63,'Race worker application_name exceeds PostgreSQL limit');
      const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
      blocker.stdin.on('error',()=>{});
      let output='',workers=[],blockerResult;
      blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
      const exited=new Promise(resolve=>blocker.once('close',(code,signal)=>{blockerResult={code,signal};resolve();}));
      try{
       blocker.stdin.write("BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'REPLAY_LOCK_READY';\n");
       for(let i=0;i<100&&!output.includes('REPLAY_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
       assert.ok(output.includes('REPLAY_LOCK_READY'),'Replay blocker not ready');
       const fixed=scenario.releaseAfterExpiry?dbEpoch()-scenario.fixedAuthAge:null;
       if(fixed!==null){assert.equal(scenario.fixedAuthAge,295);assert.ok(Number.isSafeInteger(fixed)&&fixed>0);}
       workers=scenario.queries.map((query,i)=>{
        if(fixed!==null){assert.ok(query.includes('__FIXED_AUTH_DATE__'));query=query.replace('__FIXED_AUTH_DATE__',String(fixed));}
        assert.ok(!query.includes('__FIXED_AUTH_DATE__'));
        return execute(query.replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';"));
       });
       const results=Promise.allSettled(workers);
       const bothWaiting=()=>sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';"))==='t';
       let waiting=false;
       for(let i=0;i<40&&!waiting;i++){waiting=bothWaiting();if(!waiting)await new Promise(resolve=>setTimeout(resolve,50));}
       assert.ok(waiting,'Both restricted replay workers must reach lock contention');
       if(fixed!==null){
        let expired=false;
        for(let i=0;i<80&&!expired;i++){
         assert.ok(bothWaiting(),'Replay workers stopped waiting before expiry release');
         expired=dbEpoch()>fixed+300;
         if(!expired)await new Promise(resolve=>setTimeout(resolve,100));
        }
        assert.ok(expired,'Database replay freshness boundary not reached');
       }
       const release=scenario.release??'ROLLBACK';
       assert.ok(release==='ROLLBACK'||(release==='COMMIT'&&scenario.name==='competing-insert-commit'),'Unsafe replay blocker release');
       blocker.stdin.end(release+';\n');await exited;
       assert.equal(blockerResult?.code,0,'Replay blocker release failed');
       settled=await results;
      }finally{
       if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
       await exited;await Promise.allSettled(workers);
      }
     }else settled=await Promise.allSettled(scenario.queries.map(execute));
     assert.ok(settled.every(x=>x.status==='fulfilled'),'Replay race worker failure: '+scenario.name);
     const actual=settled.map(x=>x.value);
     assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected ordered replay race outcome: '+scenario.name);
     verify(scenario.verify);
     if(scenario.after)assert.equal(await execute(scenario.after),scenario.afterExpected);
     if(scenario.verifyAfter)verify(scenario.verifyAfter);
     console.log('PASS Telegram Foundation replay race: '+scenario.name);
    }finally{
     try{sync(guarded(teardown));sql(absent);}
     catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram replay race cleanup sqlstate='+(state??'unknown'));throw Error('Replay race cleanup unconfirmed');}
    }
   }
  },
  async verifyTelegramFoundationAccountRaces(claims,credential){
   assert.ok(verified);
   const {telegramFoundationAccountRacePlan}=await import('./telegram-foundation-account-race-plan.mjs');
   const plan=telegramFoundationAccountRacePlan(claims);
   const required=['same-proof-single-consumption','same-account-competing-identities','cross-account-shared-replay','cross-account-shared-identity','preference-vs-unlink','duplicate-unlink-proof','duplicate-preference-proof','unlink-vs-relink-cascade','competing-preference-proofs'];
   assert.equal(new Set(plan.map(s=>s.name)).size,plan.length,'Duplicate account race scenario');
   for(const name of required)assert.ok(plan.some(s=>s.name===name),'Missing mandatory account race: '+name);
   for(const scenario of plan){assert.equal(scenario.queries.length,2);assert.ok(scenario.allowed.length>0&&scenario.allowed.every(pair=>pair.length===2&&pair.every(v=>v==='t'||v==='f')),'Invalid account race outcome contract');}
   const caller='pkaa_fixture_tg_foundation_exec_race',owner='pkaa_tg_account_owner',replayOwner='pkaa_tg_replay_owner';
   const roles=[caller,owner,replayOwner];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota','telegram_reauthentication_proofs'];
   const wrappers=['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)'];
   const replay='telegram_reserve_replay_via_foundation(uuid,text,text,bigint)';
   const internal=['telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)','telegram_stamp_notification_consent()'];
   const routines=[...wrappers,replay,...internal];
   const qualified=names=>names.map(n=>'private.'+n).join(',');
   const incompatibleRoles=['pkaa_tg_foundation_account_owner'];
   const incompatibleRoutines=['telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_account_unlink(uuid,uuid,text)','telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)'];
   const absent="IF "+[...[...roles,...incompatibleRoles].map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...[...routines,...incompatibleRoutines].map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation account race residue'; END IF;";
   const ddl=['telegram-persistence','telegram-notification-consent-timing','telegram-reauthentication-proofs','telegram-operation-digest','telegram-foundation-participant-bridge','telegram-foundation-identity','telegram-foundation-proof-consumption','telegram-account-foundation-rls','telegram-foundation-replay','telegram-foundation-proof-bound-link','telegram-foundation-proof-bound-preferences','telegram-account-foundation-execution'].map(readFoundationStage).join('\n');
   const setup='CREATE ROLE '+caller+' NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT '+caller+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO '+caller+'; GRANT '+owner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+owner+'; GRANT EXECUTE ON FUNCTION '+qualified(wrappers)+' TO '+caller+'; RESET ROLE; REVOKE '+owner+' FROM CURRENT_USER; '+
    "DO $acl$ DECLARE t text; f text; BEGIN IF NOT has_schema_privilege('"+caller+"','private','USAGE') OR has_schema_privilege('"+caller+"','auth','USAGE') OR has_schema_privilege('"+caller+"','private','CREATE') OR pg_has_role('"+caller+"','"+owner+"','MEMBER') OR pg_has_role('"+caller+"','"+replayOwner+"','MEMBER') OR pg_has_role('"+caller+"','authenticated','MEMBER') OR pg_has_role('"+caller+"','service_role','MEMBER') THEN RAISE EXCEPTION 'Unsafe account race fixture role'; END IF; "+
    "FOREACH f IN ARRAY ARRAY["+wrappers.map(n=>"'private."+n+"'").join(',')+"] LOOP IF NOT has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race wrapper grant ineffective'; END IF; END LOOP; "+
    "FOREACH f IN ARRAY ARRAY["+[replay,...internal].map(n=>"'private."+n+"'").join(',')+"] LOOP IF has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race helper exposed'; END IF; END LOOP; "+
    "FOREACH t IN ARRAY ARRAY["+tables.map(n=>"'private."+n+"'").join(',')+",'auth.users','auth.sessions','public.user_roles'] LOOP IF has_any_column_privilege('"+caller+"',t,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('"+caller+"',t,'DELETE,TRUNCATE,TRIGGER') THEN RAISE EXCEPTION 'Account race direct table capability exposed'; END IF; END LOOP; END $acl$;";
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram account race worker sqlstate='+(state??'unknown'));reject(Error('Foundation account race worker failed'));}
     else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   const dbEpoch=()=>{
    const value=sync(guarded('SELECT floor(extract(epoch from clock_timestamp()))::bigint;'));
    assert.match(value,/^[0-9]{1,12}$/);const n=Number(value);assert.ok(Number.isSafeInteger(n));return n;
   };
   const verify=query=>{
    const checks=sync(guarded(query)).split(/\r?\n/);
    assert.ok(checks.length>0&&checks.every(x=>x==='t'),'Persisted account race state mismatch');
   };
   // Remove only the enumerated disposable objects, never CASCADE or DROP OWNED.
   const teardown='GRANT '+owner+','+replayOwner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+owner+'; DROP FUNCTION '+qualified(wrappers)+'; RESET ROLE; SET LOCAL ROLE '+replayOwner+'; DROP FUNCTION private.'+replay+'; RESET ROLE; DROP TABLE '+qualified(tables)+'; DROP FUNCTION '+qualified(internal)+'; REVOKE USAGE ON SCHEMA private FROM '+roles.join(',')+'; REVOKE '+roles.join(',')+' FROM CURRENT_USER; DROP ROLE '+roles.join(',')+';';
   for(const scenario of [{name:'transaction-adapter'},...plan]){
    console.log('Telegram Foundation account race scenario='+scenario.name+' phase=preflight');
    sql(absent);
    try{provisionFixture(guarded(ddl+'\n'+fixtureAccountGrants(setup)));}
    catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram account race setup sqlstate='+(state??'unknown'));sql(absent);throw Error('Foundation account race setup failed');}
    let expiryEpoch=null;
    const sessionMatch="id='"+claims.candidate.session_id+"' AND user_id='"+claims.candidate.sub+"'";
    try{
     if(scenario.name==='transaction-adapter'){
      const {runTelegramAdapterFixture}=await import('./telegram-foundation-adapter-fixture.mjs');
      const {connectFixturePsql}=await import('./communication-fixture-psql.mjs');
      const localPassword=randomBytes(32).toString('hex');
      const login='pkaa_fixture_tg_account_adapter',capability='pkaa_telegram_account';
      const {verifyCredential,readRoles}=localCommunicationAuthDependencies(env);
      console.log('Telegram adapter fixture: provision dedicated login');
      sync(guarded("CREATE ROLE "+login+" LOGIN NOINHERIT PASSWORD '"+localPassword+"'; CREATE ROLE "+capability+" NOLOGIN NOINHERIT; GRANT "+capability+" TO "+login+" WITH ADMIN FALSE, INHERIT FALSE, SET TRUE; GRANT USAGE ON SCHEMA private TO "+capability+";"));
      try{
       provisionFixture(guarded(fixtureAccountGrants("GRANT "+owner+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner+"; GRANT EXECUTE ON FUNCTION "+qualified(wrappers)+" TO "+capability+"; RESET ROLE; REVOKE "+owner+" FROM CURRENT_USER;")));
       console.log('Telegram adapter fixture: wrapper grants installed');
       await runTelegramAdapterFixture({claims:claims.candidate,credential,verifyCredential,readRoles,expectedLogin:login,
        connect:()=>connectFixturePsql(container,'telegramAccount',{localMarker:env.PK_LOCAL_DB_MARKER,localPassword}),sql});
      }finally{
       provisionFixture(guarded(fixtureAccountGrants("GRANT "+owner+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner+"; REVOKE EXECUTE ON FUNCTION "+qualified(wrappers)+" FROM "+capability+"; RESET ROLE; REVOKE "+owner+" FROM CURRENT_USER;")+
        " REVOKE USAGE ON SCHEMA private FROM "+capability+"; DROP ROLE "+login+","+capability+";"));
      }
      continue;
     }
     const epoch=dbEpoch();assert.ok(epoch>0);
     const bind=q=>{assert.equal(typeof q,'string');const bound=q.replaceAll('__ACCOUNT_AUTH_DATE__',String(epoch));assert.ok(!bound.includes('__ACCOUNT_AUTH_DATE__'));return bound;};
     sync(guarded(bind(scenario.seed)));
     let settled;
     if(scenario.blocker){
      // PostgreSQL truncates application_name at 63 bytes. Keep the
      // complete worker suffix observable by the exact lock-wait query.
      const tag='pkaa-tg-acct-'+randomUUID();
      assert.ok(Buffer.byteLength(tag+'-1','utf8')<=63,'Account race worker application_name exceeds PostgreSQL limit');
      const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
      blocker.stdin.on('error',()=>{});
      let output='',workers=[],blockerResult;
      blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
      const exited=new Promise(resolve=>blocker.once('close',(code,signal)=>{blockerResult={code,signal};resolve();}));
      try{
       blocker.stdin.write("BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'ACCOUNT_LOCK_READY';\n");
       for(let i=0;i<100&&!output.includes('ACCOUNT_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
       assert.ok(output.includes('ACCOUNT_LOCK_READY'),'Account race blocker not ready');
       if(scenario.sessionExpiry){
        assert.ok(['session-expiry-during-unlink-cascade','session-expiry-during-preference-lock','session-expiry-during-link-uniqueness'].includes(scenario.name),'Unexpected session expiry scenario');
        const deadline=dbEpoch()+8;
        assert.ok(Number.isSafeInteger(deadline));
        sql("PERFORM 1 FROM auth.users WHERE id='"+claims.candidate.sub+"' AND email ~ '^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic candidate missing'; END IF; UPDATE auth.sessions SET not_after=to_timestamp("+deadline+") WHERE "+sessionMatch+" AND not_after IS NULL; IF NOT FOUND THEN RAISE EXCEPTION 'Expected fresh synthetic candidate session'; END IF;");
        expiryEpoch=deadline;
       }
       workers=scenario.queries.map((query,i)=>execute(bind(query).replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';")));
       const results=Promise.allSettled(workers);
       let waiting=false;
       for(let i=0;i<60&&!waiting;i++){
        waiting=sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';"))==='t';
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,100));
       }
       assert.ok(waiting,'Both restricted account workers must reach lock contention');
       if(expiryEpoch!==null){
        let expired=false;
        for(let i=0;i<100&&!expired;i++){
         assert.equal(sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';")),'t','Both workers must remain blocked until session expiry');
         expired=dbEpoch()>=expiryEpoch;
         if(!expired)await new Promise(resolve=>setTimeout(resolve,100));
        }
        assert.ok(expired,'Synthetic session expiry boundary not reached');
       }
       const release=scenario.release??'ROLLBACK';
       assert.ok(release==='ROLLBACK'||(release==='COMMIT'&&scenario.name==='revoked-proof-contention'),'Unsafe account race blocker release');
       blocker.stdin.end(release+';\n');await exited;
       assert.equal(blockerResult?.code,0,'Account race blocker release failed');
       settled=await results;
      }finally{
       if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
       await exited;await Promise.allSettled(workers);
      }
     }else settled=await Promise.allSettled(scenario.queries.map(q=>execute(bind(q))));
     assert.ok(settled.every(x=>x.status==='fulfilled'),'Account race worker failure: '+scenario.name);
     const actual=settled.map(x=>x.value);
     assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected ordered account race outcome: '+scenario.name);
     if(scenario.verifyByOutcome){
      const match=scenario.verifyByOutcome.find(x=>JSON.stringify(x.outcome)===JSON.stringify(actual));
      assert.ok(match,'Missing account outcome verification');verify(match.sql);
     }else verify(scenario.verify);
     if(scenario.after){assert.ok(['t','f'].includes(scenario.afterExpected),'Missing post-race outcome contract');assert.equal(await execute(bind(scenario.after)),scenario.afterExpected);}
     if(scenario.verifyAfter)verify(bind(scenario.verifyAfter));
     console.log('PASS Telegram Foundation account race: '+scenario.name);
    }finally{
     try{
      try{
       if(expiryEpoch!==null)sql("UPDATE auth.sessions SET not_after=NULL WHERE "+sessionMatch+" AND not_after=to_timestamp("+expiryEpoch+"); IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic candidate session restoration unconfirmed'; END IF;");
      }finally{provisionFixture(guarded(asProvisioner('GRANT '+owners+' TO postgres WITH ADMIN TRUE, SET FALSE, INHERIT FALSE;')+teardown));sql(absent);}
     }
     catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram Foundation account race cleanup sqlstate='+(state??'unknown'));throw Error('Foundation account race cleanup unconfirmed');}
    }
   }
  },

  async verifyTelegramFoundationNotificationRaces(claims){
   assert.ok(verified);
   const {telegramFoundationNotificationRacePlan}=await import('./telegram-foundation-notification-race-plan.mjs');
   const plan=telegramFoundationNotificationRacePlan(claims);
   const required=['authorization-vs-unlink','authorization-vs-consent-withdrawal','cross-account-receipt-substitution','authorization-duplicate'];
   assert.equal(plan.length,required.length);
   for(const name of required)assert.equal(plan.filter(s=>s.name===name).length,1);
   for(const s of plan)assert.equal(s.queries.length,2);
   const caller='pkaa_fixture_tg_foundation_exec_race',owner='pkaa_tg_account_owner',replayOwner='pkaa_tg_replay_owner';
   const noticeCaller='pkaa_fixture_tg_foundation_notice_race',noticeOwner='pkaa_tg_user_notice_owner',founderOwner='pkaa_tg_founder_notice_owner';
   const baseRoles=['pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'];
   const roles=[caller,owner,replayOwner,noticeCaller,noticeOwner,founderOwner,...baseRoles];
   const noticeWrappers=['telegram_user_notice_authorize(uuid,uuid,bigint,text,text)','telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)'];
   const founderWrappers=['telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)'];
   const noticeInternals=['telegram_lock_notice_recipient(uuid)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)','telegram_complete_delivery(text,uuid,text)','telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)'];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota','telegram_reauthentication_proofs'];
   const wrappers=['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)'];
   const replay='telegram_reserve_replay_via_foundation(uuid,text,text,bigint)';
   const internal=['telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)','telegram_stamp_notification_consent()'];
   const routines=[...wrappers,replay,...internal,...noticeWrappers,...founderWrappers,...noticeInternals];
   const qualified=names=>names.map(n=>'private.'+n).join(',');
   const incompatibleRoles=['pkaa_tg_foundation_account_owner'];
   const incompatibleRoutines=['telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_account_unlink(uuid,uuid,text)','telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)'];
   const absent="IF "+[...[...roles,...incompatibleRoles].map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...[...routines,...incompatibleRoutines].map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation notification race residue'; END IF;";
   const ddl=['telegram-persistence','telegram-notification-consent-timing','telegram-reauthentication-proofs','telegram-operation-digest','telegram-foundation-participant-bridge','telegram-foundation-identity','telegram-foundation-proof-consumption','telegram-account-foundation-rls','telegram-foundation-replay','telegram-foundation-proof-bound-link','telegram-foundation-proof-bound-preferences','telegram-account-foundation-execution','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-founder-notification-capability','telegram-user-notification-capability','telegram-notification-delivery-authorization'].map(readFoundationStage).join('\n');
   const accountSetup='CREATE ROLE '+caller+' NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT '+caller+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO '+caller+'; GRANT '+owner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+owner+'; GRANT EXECUTE ON FUNCTION '+qualified(wrappers)+' TO '+caller+'; RESET ROLE; REVOKE '+owner+' FROM CURRENT_USER; '+
    "DO $acl$ DECLARE t text; f text; BEGIN IF NOT has_schema_privilege('"+caller+"','private','USAGE') OR has_schema_privilege('"+caller+"','auth','USAGE') OR has_schema_privilege('"+caller+"','private','CREATE') OR pg_has_role('"+caller+"','"+owner+"','MEMBER') OR pg_has_role('"+caller+"','"+replayOwner+"','MEMBER') OR pg_has_role('"+caller+"','authenticated','MEMBER') OR pg_has_role('"+caller+"','service_role','MEMBER') THEN RAISE EXCEPTION 'Unsafe account race fixture role'; END IF; "+
    "FOREACH f IN ARRAY ARRAY["+wrappers.map(n=>"'private."+n+"'").join(',')+"] LOOP IF NOT has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race wrapper grant ineffective'; END IF; END LOOP; "+
    "FOREACH f IN ARRAY ARRAY["+[replay,...internal].map(n=>"'private."+n+"'").join(',')+"] LOOP IF has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race helper exposed'; END IF; END LOOP; "+
    "FOREACH t IN ARRAY ARRAY["+tables.map(n=>"'private."+n+"'").join(',')+",'auth.users','auth.sessions','public.user_roles'] LOOP IF has_any_column_privilege('"+caller+"',t,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('"+caller+"',t,'DELETE,TRUNCATE,TRIGGER') THEN RAISE EXCEPTION 'Account race direct table capability exposed'; END IF; END LOOP; END $acl$;";
   const setup=accountSetup+' CREATE ROLE '+noticeCaller+' NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT '+noticeCaller+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO '+noticeCaller+'; GRANT '+noticeOwner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+noticeOwner+'; GRANT EXECUTE ON FUNCTION private.'+noticeWrappers[0]+' TO '+noticeCaller+'; RESET ROLE; REVOKE '+noticeOwner+' FROM CURRENT_USER; '+
    "DO $composed$ DECLARE t text; f text; r text; BEGIN FOREACH r IN ARRAY ARRAY['"+caller+"','"+noticeCaller+"'] LOOP IF has_schema_privilege(r,'auth','USAGE') OR has_schema_privilege(r,'private','CREATE') OR pg_has_role(r,'"+owner+"','MEMBER') OR pg_has_role(r,'"+replayOwner+"','MEMBER') OR pg_has_role(r,'"+noticeOwner+"','MEMBER') OR pg_has_role(r,'"+founderOwner+"','MEMBER') OR pg_has_role(r,'authenticated','MEMBER') OR pg_has_role(r,'service_role','MEMBER') THEN RAISE EXCEPTION 'Unsafe composed caller'; END IF; FOREACH t IN ARRAY ARRAY["+tables.map(n=>"'private."+n+"'").join(',')+",'auth.users','auth.sessions','public.user_roles'] LOOP IF has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER') THEN RAISE EXCEPTION 'Composed caller table bypass'; END IF; END LOOP; END LOOP; "+
    "IF NOT has_function_privilege('"+noticeCaller+"','private."+noticeWrappers[0]+"','EXECUTE') THEN RAISE EXCEPTION 'Notice authorization fixture grant ineffective'; END IF; "+
    "FOREACH f IN ARRAY ARRAY["+[...wrappers,replay,...internal,...noticeWrappers.slice(1),...founderWrappers,...noticeInternals].map(n=>"'private."+n+"'").join(',')+"] LOOP IF has_function_privilege('"+noticeCaller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Notice caller helper bypass'; END IF; END LOOP; "+
    "FOREACH f IN ARRAY ARRAY["+[...noticeWrappers,...founderWrappers,...noticeInternals].map(n=>"'private."+n+"'").join(',')+"] LOOP IF has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account caller notice bypass'; END IF; END LOOP; END $composed$;";
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram account race worker sqlstate='+(state??'unknown'));reject(Error('Foundation notification race worker failed'));}
     else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   const dbEpoch=()=>{
    const value=sync(guarded('SELECT floor(extract(epoch from clock_timestamp()))::bigint;'));
    assert.match(value,/^[0-9]{1,12}$/);const n=Number(value);assert.ok(Number.isSafeInteger(n));return n;
   };
   const verify=query=>{
    const checks=sync(guarded(query)).split(/\r?\n/);
    assert.ok(checks.length>0&&checks.every(x=>x==='t'),'Persisted account race state mismatch');
   };
   const owned={[owner]:wrappers,[replayOwner]:[replay],[noticeOwner]:noticeWrappers,[founderOwner]:founderWrappers};
   const ownerNames=Object.keys(owned);
   const teardown='GRANT '+ownerNames.join(',')+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; '+Object.entries(owned).map(([r,names])=>'SET LOCAL ROLE '+r+'; DROP FUNCTION '+qualified(names)+'; RESET ROLE;').join(' ')+' DROP TABLE '+qualified(tables)+'; DROP FUNCTION '+qualified([...internal,...noticeInternals])+'; REVOKE USAGE ON SCHEMA private FROM '+roles.join(',')+'; REVOKE '+roles.join(',')+' FROM CURRENT_USER; DROP ROLE '+roles.join(',')+';';
   for(const scenario of plan){
    console.log('Telegram Foundation notification race scenario='+scenario.name+' phase=preflight');
    sql(absent);
    try{provisionFixture(guarded(ddl+'\n'+fixtureAccountGrants(setup)));}
    catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram account race setup sqlstate='+(state??'unknown'));sql(absent);throw Error('Foundation notification race setup failed');}
    try{
     sync(guarded(scenario.seed));
     // Exercise both exact receipt/recipient pairs through the restricted
     // notice caller, then roll back the authorization markers.
     const positive="BEGIN; SET LOCAL statement_timeout='15s'; SET LOCAL ROLE "+noticeCaller+"; SELECT private.telegram_user_notice_authorize('00000000-0000-4000-8000-000000002103','00000000-0000-4000-8000-000000002102',951,'recruitment_status','en')->>'status'; SELECT private.telegram_user_notice_authorize('00000000-0000-4000-8000-000000002105','00000000-0000-4000-8000-000000002104',952,'recruitment_submission','en')->>'status'; ROLLBACK;";
     assert.equal(await execute(positive),'authorized','Composed authorization positive control failed');
     // execute returns only the final result; independently require the
     // candidate's positive result rather than relying on employer success.
     assert.equal(await execute("BEGIN; SET LOCAL ROLE "+noticeCaller+"; SELECT private.telegram_user_notice_authorize('00000000-0000-4000-8000-000000002103','00000000-0000-4000-8000-000000002102',951,'recruitment_status','en')->>'status'; ROLLBACK;"),'authorized','Candidate authorization positive control failed');
     verify("SELECT count(*)=2 AND count(*) FILTER(WHERE authorized_at IS NULL AND outcome='claimed')=2 FROM private.telegram_delivery_receipts;");

     let settled;
     if(scenario.blocker){
      // PostgreSQL truncates application_name at 63 bytes. Keep the
      // complete worker suffix observable by the exact lock-wait query.
      const tag='pkaa-tg-compose-'+randomUUID();
      assert.ok(Buffer.byteLength(tag+'-blocker','utf8')<=63,'Account race worker application_name exceeds PostgreSQL limit');
      const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
      blocker.stdin.on('error',()=>{});
      let output='',workers=[],blockerResult;
      blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
      const exited=new Promise(resolve=>blocker.once('close',(code,signal)=>{blockerResult={code,signal};resolve();}));
      try{
       blocker.stdin.write("BEGIN; SET LOCAL application_name='"+tag+"-blocker'; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'ACCOUNT_LOCK_READY';\n");
       for(let i=0;i<100&&!output.includes('ACCOUNT_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
       assert.ok(output.includes('ACCOUNT_LOCK_READY'),'Notification race blocker not ready');
       workers=scenario.queries.map((query,i)=>execute(query.replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';")));
       const results=Promise.allSettled(workers);
       let waiting=false;
       for(let i=0;i<60&&!waiting;i++){
        // Accept direct or queued (soft-blocked) workers only if the lock
        // dependency chain reaches this exact fixture blocker.
        waiting=sync(guarded("WITH RECURSIVE chain(root,pid,path) AS (SELECT pid,pid,ARRAY[pid] FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock' UNION ALL SELECT c.root,b.pid,c.path||b.pid FROM chain c CROSS JOIN LATERAL unnest(pg_catalog.pg_blocking_pids(c.pid)) b(pid) WHERE NOT b.pid=ANY(c.path) AND cardinality(c.path)<16) SELECT count(DISTINCT c.root)=2 FROM chain c JOIN pg_catalog.pg_stat_activity a ON a.pid=c.pid WHERE a.application_name='"+tag+"-blocker';"))==='t';
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,100));
       }
       assert.ok(waiting,'Both restricted workers must reach the exact composed fixture blocker');
       blocker.stdin.end('ROLLBACK;\n');await exited;
       assert.equal(blockerResult?.code,0,'Notification race blocker release failed');
       settled=await results;
      }finally{
       if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
       await exited;await Promise.allSettled(workers);
      }
     }else settled=await Promise.allSettled(scenario.queries.map(execute));
     assert.ok(settled.every(x=>x.status==='fulfilled'),'Account race worker failure: '+scenario.name);
     const actual=settled.map(x=>x.value);
     assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected ordered account race outcome: '+scenario.name);
     if(scenario.verifyByOutcome){
      const match=scenario.verifyByOutcome.find(x=>JSON.stringify(x.outcome)===JSON.stringify(actual));
      assert.ok(match,'Missing account outcome verification');verify(match.sql);
     }else verify(scenario.verify);
     if(scenario.after)assert.equal(await execute(scenario.after),scenario.afterExpected);
     if(scenario.verifyAfter)verify(scenario.verifyAfter);
     // A passing race must not create unrelated replay reservations or send receipts.
     verify("SELECT count(*)=0 FROM private.telegram_identity_replays; SELECT count(*)=0 FROM private.telegram_delivery_receipts WHERE outcome<>'claimed';");
     console.log('PASS Telegram Foundation notification race: '+scenario.name);
    }finally{
     try{provisionFixture(guarded(asProvisioner('GRANT '+owners+' TO postgres WITH ADMIN TRUE, SET FALSE, INHERIT FALSE;')+teardown));sql(absent);}
     catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram Foundation notification race cleanup sqlstate='+(state??'unknown'));throw Error('Foundation notification race cleanup unconfirmed');}
    }
   }
  },

  async verifyTelegramFoundationAccountExpiry(claims){
   assert.ok(verified);
   const {telegramFoundationAccountExpiryPlan}=await import('./telegram-foundation-account-expiry-plan.mjs');
   const plan=telegramFoundationAccountExpiryPlan(claims);
   const required=['session-expiry-before-proof-consumption','session-expiry-during-link-uniqueness','session-expiry-during-preference-lock','session-expiry-during-unlink-cascade'];
   assert.equal(plan.length,required.length);
   for(const name of required)assert.equal(plan.filter(s=>s.name===name).length,1);
   const caller='pkaa_fixture_tg_foundation_exec_race',owner='pkaa_tg_account_owner',replayOwner='pkaa_tg_replay_owner';
   const roles=[caller,owner,replayOwner];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota','telegram_reauthentication_proofs'];
   const wrappers=['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)'];
   const replay='telegram_reserve_replay_via_foundation(uuid,text,text,bigint)';
   const internal=['telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)','telegram_stamp_notification_consent()'];
   const routines=[...wrappers,replay,...internal];
   const qualified=names=>names.map(n=>'private.'+n).join(',');
   const incompatibleRoles=['pkaa_tg_foundation_account_owner'];
   const incompatibleRoutines=['telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_account_unlink(uuid,uuid,text)','telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)'];
   const absent="IF "+[...[...roles,...incompatibleRoles].map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...[...routines,...incompatibleRoutines].map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation account race residue'; END IF;";
   const ddl=['telegram-persistence','telegram-notification-consent-timing','telegram-reauthentication-proofs','telegram-operation-digest','telegram-foundation-participant-bridge','telegram-foundation-identity','telegram-foundation-proof-consumption','telegram-account-foundation-rls','telegram-foundation-replay','telegram-foundation-proof-bound-link','telegram-foundation-proof-bound-preferences','telegram-account-foundation-execution'].map(readFoundationStage).join('\n');
   const setup='CREATE ROLE '+caller+' NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT '+caller+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO '+caller+'; GRANT '+owner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+owner+'; GRANT EXECUTE ON FUNCTION '+qualified(wrappers)+' TO '+caller+'; RESET ROLE; REVOKE '+owner+' FROM CURRENT_USER; '+
    "DO $acl$ DECLARE t text; f text; BEGIN IF NOT has_schema_privilege('"+caller+"','private','USAGE') OR has_schema_privilege('"+caller+"','auth','USAGE') OR has_schema_privilege('"+caller+"','private','CREATE') OR pg_has_role('"+caller+"','"+owner+"','MEMBER') OR pg_has_role('"+caller+"','"+replayOwner+"','MEMBER') OR pg_has_role('"+caller+"','authenticated','MEMBER') OR pg_has_role('"+caller+"','service_role','MEMBER') THEN RAISE EXCEPTION 'Unsafe account race fixture role'; END IF; "+
    "FOREACH f IN ARRAY ARRAY["+wrappers.map(n=>"'private."+n+"'").join(',')+"] LOOP IF NOT has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race wrapper grant ineffective'; END IF; END LOOP; "+
    "FOREACH f IN ARRAY ARRAY["+[replay,...internal].map(n=>"'private."+n+"'").join(',')+"] LOOP IF has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race helper exposed'; END IF; END LOOP; "+
    "FOREACH t IN ARRAY ARRAY["+tables.map(n=>"'private."+n+"'").join(',')+",'auth.users','auth.sessions','public.user_roles'] LOOP IF has_any_column_privilege('"+caller+"',t,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('"+caller+"',t,'DELETE,TRUNCATE,TRIGGER') THEN RAISE EXCEPTION 'Account race direct table capability exposed'; END IF; END LOOP; END $acl$;";
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram account race worker sqlstate='+(state??'unknown'));reject(Error('Foundation account race worker failed'));}
     else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(query.replace('BEGIN;','BEGIN; DO $fixture$ BEGIN '+guard+' END $fixture$;'));
   });
   const dbEpoch=()=>{
    const value=sync(guarded('SELECT floor(extract(epoch from clock_timestamp()))::bigint;'));
    assert.match(value,/^[0-9]{1,12}$/);const n=Number(value);assert.ok(Number.isSafeInteger(n));return n;
   };
   const verify=query=>{
    const checks=sync(guarded(query)).split(/\r?\n/);
    assert.ok(checks.length>0&&checks.every(x=>x==='t'),'Persisted account race state mismatch');
   };
   // Remove only the enumerated disposable objects, never CASCADE or DROP OWNED.
   const teardown='GRANT '+owner+','+replayOwner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+owner+'; DROP FUNCTION '+qualified(wrappers)+'; RESET ROLE; SET LOCAL ROLE '+replayOwner+'; DROP FUNCTION private.'+replay+'; RESET ROLE; DROP TABLE '+qualified(tables)+'; DROP FUNCTION '+qualified(internal)+'; REVOKE USAGE ON SCHEMA private FROM '+roles.join(',')+'; REVOKE '+roles.join(',')+' FROM CURRENT_USER; DROP ROLE '+roles.join(',')+';';
   for(const scenario of plan){
    console.log('Telegram Foundation expiry scenario='+scenario.name+' phase=preflight');
    sql(absent);
    try{provisionFixture(guarded(ddl+'\n'+fixtureAccountGrants(setup)));}
    catch(error){sql(absent);throw Error('Foundation expiry fixture setup failed');}
    let deadline=null;
    const sessionMatch="id='"+claims.candidate.session_id+"' AND user_id='"+claims.candidate.sub+"'";
    const fresh="SELECT count(*)=1 FROM auth.sessions WHERE "+sessionMatch+" AND not_after IS NULL;";
    try{
     const epoch=dbEpoch();assert.ok(epoch>0);
     const bind=q=>{assert.equal(typeof q,'string');return q.replaceAll('__ACCOUNT_AUTH_DATE__',String(epoch));};
     sync(guarded(bind(scenario.seed)));
     verify(fresh);
     assert.equal(await execute(bind(scenario.positive)),scenario.positiveExpected,'Fresh authorization positive control failed');
     // Positive control rolls back. Explicitly verify proof was not spent.
     verify("SELECT count(*)=1 AND count(*) FILTER (WHERE consumed_at IS NULL AND revoked_at IS NULL)=1 FROM private.telegram_reauthentication_proofs;");
     // Preserve both exact names in pg_stat_activity (63-byte identifier limit).
     const tag='pkaa-tg-exp-'+randomUUID();
     assert.ok(['-blocker','-worker'].every(suffix=>Buffer.byteLength(tag+suffix,'utf8')<=63),'Expiry race application_name exceeds PostgreSQL limit');
     const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
     blocker.stdin.on('error',()=>{});
     let output='',worker,blockerResult;
     blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
     const exited=new Promise(resolve=>blocker.once('close',(code,signal)=>{blockerResult={code,signal};resolve();}));
     try{
      blocker.stdin.write("BEGIN; SET LOCAL application_name='"+tag+"-blocker'; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'EXPIRY_LOCK_READY';\n");
      for(let i=0;i<100&&!output.includes('EXPIRY_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.ok(output.includes('EXPIRY_LOCK_READY'),'Expiry blocker not ready');
      const proposed=dbEpoch()+9;
      sql("PERFORM 1 FROM auth.users WHERE id='"+claims.candidate.sub+"' AND email ~ '^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic candidate missing'; END IF; UPDATE auth.sessions SET not_after=to_timestamp("+proposed+") WHERE "+sessionMatch+" AND not_after IS NULL; IF NOT FOUND THEN RAISE EXCEPTION 'Expected fresh synthetic candidate session'; END IF;");
      deadline=proposed;
      worker=execute(bind(scenario.query).replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-worker';"));
      const settled=Promise.allSettled([worker]);
      const blocked=()=>sync(guarded("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_stat_activity w JOIN pg_catalog.pg_stat_activity b ON b.pid=ANY(pg_catalog.pg_blocking_pids(w.pid)) WHERE w.application_name='"+tag+"-worker' AND b.application_name='"+tag+"-blocker' AND w.wait_event_type='Lock');"))==='t';
      let waiting=false;
      for(let i=0;i<50&&!waiting;i++){assert.ok(dbEpoch()<deadline,'Worker did not block before expiry');waiting=blocked();if(!waiting)await new Promise(resolve=>setTimeout(resolve,50));}
      assert.ok(waiting,'Expected exact expiry blocker contention');
      let expired=false;
      for(let i=0;i<100&&!expired;i++){assert.ok(blocked(),'Worker stopped waiting before expiry');expired=dbEpoch()>=deadline;if(!expired)await new Promise(resolve=>setTimeout(resolve,100));}
      assert.ok(expired,'Database session deadline not reached');
      blocker.stdin.end('ROLLBACK;\n');await exited;assert.equal(blockerResult?.code,0);
      const [result]=await settled;
      assert.equal(result.status,'fulfilled','Expiry worker failed');
      assert.equal(result.value,scenario.expected);
      verify(scenario.verify);
     }finally{
      if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
      await exited;if(worker)await Promise.allSettled([worker]);
     }
    }finally{
     try{
      if(deadline!==null){sql("UPDATE auth.sessions SET not_after=NULL WHERE "+sessionMatch+" AND not_after=to_timestamp("+deadline+"); IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic session restoration unconfirmed'; END IF;");verify(fresh);}
     }finally{provisionFixture(guarded(asProvisioner('GRANT '+owners+' TO postgres WITH ADMIN TRUE, SET FALSE, INHERIT FALSE;')+teardown));sql(absent);}
    }
    console.log('PASS Telegram Foundation expiry scenario='+scenario.name);
   }
  },

  async verifyTelegramAccountFoundationExecution(claims){
   assert.ok(verified);
   const {telegramAccountFoundationExecutionSql}=await import('./telegram-account-foundation-execution-acceptance.mjs');
   const stages=['telegram-persistence','telegram-reauthentication-proofs','telegram-operation-digest','telegram-foundation-participant-bridge','telegram-foundation-identity','telegram-foundation-proof-consumption','telegram-account-foundation-rls','telegram-foundation-replay','telegram-foundation-proof-bound-link','telegram-foundation-proof-bound-preferences','telegram-account-foundation-execution'];
   const stage=n=>'\\echo TG_FOUNDATION_EXEC_STAGE='+n+'\n';
   const ddl=stages.map(n=>stage(n)+readFoundationStage(n)).join('\n');
   const roles=['pkaa_tg_account_owner','pkaa_tg_replay_owner','pkaa_fixture_tg_foundation_exec','pkaa_tg_foundation_account_owner'];
   const tables=['telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota','telegram_reauthentication_proofs'];
   const funcs=['telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_reserve_replay_via_foundation(uuid,text,text,bigint)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)','telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)','telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_account_unlink(uuid,uuid,text)','telegram_execute_account_preferences(uuid,uuid,text,boolean,text)','telegram_link_via_foundation_with_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_with_proof(uuid,uuid,text)','telegram_preferences_via_foundation_with_proof(uuid,uuid,text,boolean,text)','telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_account_unlink(uuid,uuid,text)','telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)'];
   const absent="IF "+[...roles.map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...funcs.map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation account execution residue'; END IF;";
   const check=absent+" IF to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Missing reviewed participant session lock'; END IF;";
   try{
    provisionFixture(stage('preflight')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+stage('behavior')+fixtureAccountGrants(telegramAccountFoundationExecutionSql(claims))+'\n'+stage('rollback')+'ROLLBACK;');
   }catch(error){
    // Classify only the primary PostgreSQL error. CONTEXT can echo the
    // entire guard body, including unrelated failure messages.
    const detail=String(error?.stderr??'').split(/\r?\n/).find(line=>/^(?:psql:.*?:\s*)?(?:ERROR|FATAL):\s/.test(line))??'';
    const state=detail.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    const phase=[...String(error?.stdout??'').matchAll(/^TG_FOUNDATION_EXEC_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
    const category=[[/Incompatible Foundation execution prerequisites/i,'incompatible-prerequisites'],[/Unsafe Foundation execution wrapper/i,'wrapper-catalog'],[/Foundation execution helper grant ineffective/i,'helper-execute-grant'],[/Unsafe composed Foundation owner attributes/i,'composed-owner-attributes'],[/Replay owner inherits account capability/i,'replay-inherits-account'],[/Composed Foundation bootstrap admin membership retained/i,'bootstrap-admin-membership-retained'],[/Composed Foundation owner SET membership retained/i,'composed-set-membership-retained'],[/Composed Foundation owner INHERIT membership retained/i,'composed-inherit-membership-retained'],[/Composed Foundation owner ADMIN membership retained/i,'composed-admin-membership-retained'],[/Composed Foundation owner membership retained/i,'composed-membership-retained'],[/Replay owner account execution bypass/i,'replay-execution-bypass'],[/Composed replay insert-only boundary failed/i,'replay-insert-only-boundary'],[/Composed Foundation owner has direct identity table capability/i,'composed-identity-table-capability'],[/Replay owner exceeds schema capability/i,'replay-schema-boundary'],[/Foundation execution owner exceeds capability/i,'account-owner-boundary'],[/Foundation execution requires forced RLS/i,'forced-rls-missing'],[/Foundation execution installer SET path retained/i,'installer-set-path-retained'],[/permission denied for schema auth/i,'provider-auth-schema'],[/permission denied for table telegram_identity_replays/i,'replay-table'],[/permission denied for table telegram_account_links/i,'link-table'],[/permission denied for table telegram_notification_preferences/i,'preference-table'],[/permission denied for table telegram_reauthentication_proofs/i,'proof-table'],[/row-level security policy/i,'row-policy'],[/grant ineffective/i,'fixture-grant'],[/Fixture bypass exposed/i,'caller-boundary'],[/Denied account link changed persisted state/i,'session-binding-denied-state'],[/Suspended account link was not denied/i,'suspension-denial'],[/Session at or before restoration cutoff was not denied/i,'restoration-cutoff-denial'],[/Eligible session could not link after restoration/i,'restoration-positive-control'],[/Cross-session Foundation account operation admitted|Missing Foundation account session admitted/i,'session-substitution'],[/Foreign proof admitted|Foreign unlink proof admitted/i,'foreign-proof'],[/Substituted identity admitted|Substituted preference admitted/i,'operation-substitution'],[/Global replay admitted|Old replay resurrected association/i,'global-replay'],[/Foreign association collision admitted/i,'association-collision'],[/Restricted employer link denied|Restricted preferences denied|Restricted unlink denied/i,'mutation-positive-control'],[/Foundation execution fixture privileges retained|Foundation execution fixture membership retained/i,'fixture-cleanup'],[/state mismatch/i,'persisted-state'],[/rollback fixture failed|denied after rollback/i,'rollback']].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram Foundation account execution stage='+(['preflight',...stages,'behavior','rollback'].includes(phase)?phase:'unknown')+' sqlstate='+(state??'unknown')+' category='+category);
    sql(absent);
    throw Error('Disposable Telegram Foundation account execution acceptance failed');
   }
   sql(absent);
   console.log('PASS Telegram split-owner Foundation account linking, unlinking, preferences, global replay, association conflict and rollback through restricted wrappers; no issuance provenance or live grant');
  },
  async verifyTelegramAccountCapability(claims){
   assert.ok(verified);
   const {telegramFoundationVisibilitySql}=await import('./telegram-foundation-visibility-acceptance.mjs');
   const {telegramRestrictedAccountBehaviorSql}=await import('./telegram-restricted-account-behavior.mjs');
   const stages=['telegram-persistence','telegram-atomic-admission','telegram-account-transactions','telegram-notification-reservation','telegram-server-capabilities','telegram-reauthentication-proofs','telegram-reauthentication-issuance','telegram-operation-digest','telegram-proof-bound-account','telegram-account-capability','telegram-account-execution'];
   const stage=n=>'\\echo TG_CAPABILITY_STAGE='+n+'\n';
   const ddl=stages.map(n=>{
    let source=readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8');
    if(n==='telegram-account-capability'){
     // Execute only the reviewed managed Auth DDL as the existing disposable
     // provider grantor. All application DDL and acceptance checks stay postgres.
     // The outer marker-guarded transaction rolls back every grant and policy.
     const managed=[
      /do \$auth_schema_grant\$[\s\S]*?end \$auth_schema_grant\$;/g,
      /grant execute on function auth\.uid\(\),auth\.jwt\(\) to pkaa_tg_account_owner;/g,
      /grant select\(id,user_id,not_after\) on auth\.sessions to pkaa_tg_account_owner;/g,
      /create policy tg_account_foundation_session_read on auth\.sessions for select to pkaa_tg_account_owner[\s\S]*?;/g
     ];
     for(const pattern of managed){
      assert.equal([...source.matchAll(pattern)].length,1,'Expected exactly one reviewed managed Auth statement');
      source=source.replace(pattern,statement=>asProvisioner(statement));
     }
    }
    return stage(n)+source;
   }).join('\n');
   const acceptance=readFileSync(new URL('./telegram-account-capability-acceptance.sql',import.meta.url),'utf8');
   const executionAcceptance=readFileSync(new URL('./telegram-account-execution-acceptance.sql',import.meta.url),'utf8');
   const check="IF to_regclass('private.telegram_account_links') IS NOT NULL OR to_regrole('pkaa_fixture_tg_account') IS NOT NULL OR to_regrole('pkaa_tg_account_owner') IS NOT NULL OR to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Unexpected Telegram account capability prerequisites'; END IF;";
   try{
    provisionFixture(stage('prerequisites')+'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+stage('catalog')+acceptance+'\n'+stage('execution-catalog')+executionAcceptance+'\n'+stage('foundation-visibility')+telegramFoundationVisibilitySql(claims)+'\n'+stage('restricted-mutations')+telegramRestrictedAccountBehaviorSql(claims).replace(/DO \$(fixture_account_grants|candidate|employer|admin|persisted|unlink|final)\$/g,(statement,label)=>stage('mutation-'+label.replaceAll('_','-'))+statement)+'\n'+stage('rollback')+'ROLLBACK;');
   }catch(error){
    const allowedStages=new Set(['prerequisites',...stages,'catalog','execution-catalog','foundation-visibility','restricted-mutations','mutation-fixture-account-grants','mutation-candidate','mutation-employer','mutation-admin','mutation-persisted','mutation-unlink','mutation-final','rollback']);
    const stageMatches=[...String(error?.stdout??'').matchAll(/^TG_CAPABILITY_STAGE=([a-z-]+)\r?$/gm)];
    const failedStage=stageMatches.at(-1)?.[1];
    console.error('Telegram restricted acceptance stage='+(allowedStages.has(failedStage)?failedStage:'unknown'));
    const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    if(state)console.error('Telegram account capability and Foundation visibility sqlstate='+state);
    // Fixed categories only: never emit raw SQL, provider claims, UUIDs or stderr.
    const detail=String(error?.stderr??'');
    const category=[
     [/Foreign proof admitted/i,'foreign-proof-admitted'],
     [/Substituted identity admitted/i,'substituted-identity-admitted'],
     [/Restricted link rollback fixture failed/i,'candidate-link-rollback-denied'],
     [/Restricted link denied after rollback/i,'candidate-link-retry-denied'],
     [/Restricted proof replay admitted/i,'candidate-proof-replay-admitted'],
     [/Restricted preferences denied/i,'candidate-preferences-denied'],
     [/Fixture bypass exposed/i,'fixture-bypass-exposed'],
     [/Wrong fixture execution role/i,'wrong-fixture-role'],
     [/permission denied for (table|relation) telegram_/i,'telegram-table-permission'],
     [/permission denied for function telegram_/i,'telegram-function-permission'],
     [/canceling statement due to statement timeout/i,'statement-timeout'],
     [/Account owner missing required schema usage: auth/i,'auth-schema-usage-grant'],
     [/Account owner missing required schema usage: (private|public)/i,'application-schema-usage-grant'],
     [/Account owner missing required Auth function/i,'auth-claim-function-grant'],
     [/Account owner missing required Auth session column/i,'session-column-grant'],
     [/Account owner missing required Foundation role column/i,'role-column-grant'],
     [/Account owner exceeds mutation boundary/i,'account-mutation-boundary'],
     [/Temporary account installer membership retained/i,'installer-membership-retained'],
     [/Premature account execution grant/i,'premature-account-execution'],
     [/Direct account table capability exposed/i,'direct-account-table-access'],
     [/Account forced RLS missing/i,'account-forced-rls'],
     [/Account owner membership exposed/i,'account-owner-membership'],
     [/Foundation account owner missing authorized Auth schema grantor/i,'auth-schema-grantor-unavailable'],
     [/Foundation row security prerequisite unavailable|Managed Auth sessions RLS disabled|Foundation role RLS disabled/i,'foundation-rls-prerequisite'],
     [/Account owner managed or public schema creation exposed/i,'unexpected-schema-create'],
     [/Foundation account owner missing Auth schema usage/i,'auth-schema-usage-grant'],
     [/Foundation account owner missing application schema usage/i,'application-schema-usage-grant'],
     [/Foundation account owner missing Auth claim function execute/i,'auth-claim-function-grant'],
     [/Foundation account owner missing scoped session column access/i,'session-column-grant'],
     [/Foundation account owner missing scoped role column access/i,'role-column-grant'],
     [/Foundation account owner missing participant lock execute/i,'participant-lock-grant'],
     [/Unexpected Foundation account owner write privilege/i,'foundation-write-privilege'],
     [/permission denied for table user_roles/i,'foundation-role-table'],
     [/permission denied for table sessions/i,'foundation-session-table'],
     [/must be owner of table sessions/i,'managed-session-policy-owner'],
     [/must be owner of table user_roles/i,'foundation-role-policy-owner'],
     [/permission denied for schema auth/i,'auth-schema'],
     [/permission denied for schema private/i,'private-schema'],
     [/permission denied for function auth|permission denied for function (uid|jwt)\b/i,'auth-claim-function'],
     [/permission denied for function communication_lock_participant_session/i,'participant-session-lock'],
     [/permission denied to set role/i,'fixture-role-switch'],
     [/permission denied to grant role|permission denied to grant privileges/i,'fixture-grant'],
     [/Communication (actor|role|session) unavailable/i,'participant-session-denial']
    ].find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
    console.error('Telegram restricted visibility failure category='+category);
    if(error?.code==='ETIMEDOUT')console.error('Telegram restricted acceptance transport=timeout');
    else if(error?.code==='ENOBUFS')console.error('Telegram restricted acceptance transport=output-limit');
    throw Error('Disposable Telegram account capability and Foundation visibility acceptance failed');
   }
   sql("IF to_regclass('private.telegram_reauthentication_proofs') IS NOT NULL OR to_regclass('private.telegram_account_links') IS NOT NULL OR to_regclass('private.telegram_provider_reauth_events') IS NOT NULL OR to_regclass('private.telegram_operation_confirmations') IS NOT NULL OR to_regrole('pkaa_fixture_tg_account') IS NOT NULL OR to_regrole('pkaa_tg_account_owner') IS NOT NULL OR to_regrole('pkaa_telegram_account') IS NOT NULL OR to_regprocedure('private.telegram_account_execution_allowed(uuid,text)') IS NOT NULL OR to_regprocedure('private.telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint)') IS NOT NULL OR to_regprocedure('private.telegram_execute_account_unlink(uuid,uuid,text)') IS NOT NULL OR to_regprocedure('private.telegram_execute_account_preferences(uuid,uuid,text,boolean,text)') IS NOT NULL THEN RAISE EXCEPTION 'Telegram account capability rollback unconfirmed'; END IF;");
   console.log('PASS Telegram account capability and wrapper catalogs, restricted Foundation visibility and synthetic proof-bound mutation acceptance; no real provider provenance or live activation claim');
  },
  async verifyTelegramAccountAcceptance(claims){
   assert.ok(verified);
   const {telegramAccountAcceptanceSql}=await import('./telegram-real-account-acceptance.mjs');
   const ddl=['telegram-persistence','telegram-account-transactions'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const check="IF to_regclass('private.telegram_account_links') IS NOT NULL OR to_regprocedure('private.communication_lock_participant_session(uuid,text)') IS NULL THEN RAISE EXCEPTION 'Unexpected Telegram acceptance prerequisites'; END IF;";
   try{
    execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+ddl+'\n'+telegramAccountAcceptanceSql(claims)+'\nROLLBACK;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:30000});
   }catch{throw Error('Disposable Telegram account acceptance failed');}
   sql("IF to_regclass('private.telegram_account_links') IS NOT NULL THEN RAISE EXCEPTION 'Telegram rollback unconfirmed'; END IF;");
   console.log('PASS Telegram sequential account association and replay assertions using verified fixture claims; owner-level SQL only');
  },
  async verifyRestoredCandidateSignIn(adapter){
   assert.ok(verified);
   const credentials={email:'pkaajobs-admin-test-candidate-'+randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url')+'Aa1!'};
   const {verifyCredential}=localCommunicationAuthDependencies(env);
   const user=await adapter.createUser({...credentials,email_confirm:true});
   let latestToken;
   try{
    assert.match(user.id,uuid);
    await adapter.assignRole(user.id,'candidate',credentials.email);
    const signIn=async()=>{
     const session=await adapter.signIn(credentials);
     latestToken=session.access_token;
     const claims=await verifyCredential(latestToken);
     assert.equal(claims.sub,user.id);
     assert.match(claims.session_id,uuid);
     return claims.session_id;
    };
    const checkAccess=(sessionId,expected)=>{
     const claims=JSON.stringify({sub:user.id,session_id:sessionId,role:'authenticated',is_anonymous:false});
     sql(`PERFORM set_config('request.jwt.claims','${claims}',true);
      PERFORM set_config('request.jwt.claim.sub','${user.id}',true);
      IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='${sessionId}' AND user_id='${user.id}')
      OR private.account_access_allowed() IS DISTINCT FROM ${expected}
      THEN RAISE EXCEPTION 'Unexpected restored candidate access'; END IF;`);
    };
    const oldSession=await signIn();
    checkAccess(oldSession,true);
    sql(`INSERT INTO private.account_access_state(user_id,suspended) VALUES('${user.id}',true);`);
    checkAccess(oldSession,false);
    sql(`UPDATE private.account_access_state SET suspended=false,sessions_valid_after=clock_timestamp()
     WHERE user_id='${user.id}' AND suspended;
     IF NOT FOUND THEN RAISE EXCEPTION 'Fixture restoration failed'; END IF;`);
    checkAccess(oldSession,false);
    const freshSession=await signIn();
    assert.notEqual(freshSession,oldSession);
    checkAccess(freshSession,true);
    checkAccess(oldSession,false);
   }finally{
    try{if(latestToken)await adapter.signOut(latestToken);}
    finally{await adapter.deleteUser(user.id,credentials.email);}
   }
   console.log('PASS restored synthetic candidate signs in with a new eligible session while the earlier session remains blocked');
  },
  async installRestrictedCommunication(){
   assert.ok(verified);
   const gate=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
   const start=gate.indexOf('create table private.account_access_state'),end=gate.indexOf('-- Restrictive policies intersect',start);
   assert.ok(start>=0&&end>start);
   const fragments=['communication-direct-access-barrier','communication-server-capabilities','communication-scoped-locks','communication-session-locks','communication-admission'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8'));
   const check="IF to_regclass('public.application_messages') IS NULL OR to_regclass('private.account_access_state') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected communication prerequisite'; END IF;";
   // Random, per-disposable-stack login credentials; never print or persist them.
   const password=()=>randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
   const participantPassword=password(),moderatorPassword=password();
   const roles="create role pkaa_fixture_comm_participant login noinherit password '"+participantPassword+"';create role pkaa_fixture_comm_moderator login noinherit password '"+moderatorPassword+"';grant pkaa_communication_participant to pkaa_fixture_comm_participant;grant pkaa_communication_moderator to pkaa_fixture_comm_moderator;";
   // Only the predicate/state prerequisite, not suspension operations or
   // restrictive Foundation policies. Disposable stack is destroyed by CI.
   try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:'BEGIN; DO $fixture$ BEGIN '+guard+check+' END $fixture$;\n'+gate.slice(start,end)+'\n'+fragments.join('\n')+'\n'+roles+'\nCOMMIT;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:20000});}
   catch(error){
    const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];
    if(state)console.error('Local restricted communication install sqlstate='+state);
    throw Error('Disposable restricted communication install failed');
   }
   const {connectFixturePsql}=await import('./communication-fixture-psql.mjs');
   return {connectParticipant:()=>connectFixturePsql(container,'participant',{localMarker:env.PK_LOCAL_DB_MARKER,localPassword:participantPassword}),connectModerator:()=>connectFixturePsql(container,'moderator',{localMarker:env.PK_LOCAL_DB_MARKER,localPassword:moderatorPassword})};
  },
  async assertCommunicationSessionRevoked({id,sessionId,applicationId=null}){
   assert.ok(verified);assert.match(id,uuid);assert.match(sessionId,uuid);
   const q=x=>"'"+x+"'::uuid";
   if(applicationId!==null)assert.match(applicationId,uuid);
   sql("IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id="+q(id)+" AND email ~ '^pkaajobs-storage-test-storage-owner-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false) THEN RAISE EXCEPTION 'Synthetic revocation identity missing'; END IF; IF EXISTS (SELECT 1 FROM auth.sessions WHERE id="+q(sessionId)+" AND user_id="+q(id)+") THEN RAISE EXCEPTION 'Provider session remains active'; END IF; "+(applicationId===null?"":"IF EXISTS (SELECT 1 FROM public.application_message_blocks WHERE application_id="+q(applicationId)+" AND blocker_id="+q(id)+") THEN RAISE EXCEPTION 'Revoked session created block'; END IF;"));
  },
  async withExpiredCommunicationSession({id,sessionId,work}){
   assert.ok(verified);assert.match(id,uuid);assert.match(sessionId,uuid);assert.equal(typeof work,'function');
   const u="'"+id+"'::uuid",s="'"+sessionId+"'::uuid";
   // A fresh synthetic session must have no existing expiry. Do not alter
   // account suspension, role membership, provider secrets or other sessions.
   const match="id="+s+" AND user_id="+u;
   const expired="'2000-01-01 00:00:00+00'::timestamptz";
   sql("PERFORM 1 FROM auth.users WHERE id="+u+" AND email ~ '^pkaajobs-admin-test-employer-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic employer missing'; END IF; UPDATE auth.sessions SET not_after="+expired+" WHERE "+match+" AND not_after IS NULL; IF NOT FOUND THEN RAISE EXCEPTION 'Expected fresh synthetic session'; END IF;");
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
async function verifyRecruitment(env,fixtures,db,lifecycle,adapter){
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
  stage='scheduled-daily-slot-schema';await db.verifyDailySlotSchema(admin.id);
  stage='scheduled-daily-slot-concurrency';await db.verifyDailySlotConcurrency(admin.id,{admin,candidate,employer});
  stage='analytics-baseline';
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
  stage='v1-069-recovery-capture';
  const recoveryCapture=await captureNativeRecoveryWithDependencies({origin:origin.origin,ci:process.env.GITHUB_ACTIONS,branch:process.env.GITHUB_REF,marker:env.PK_LOCAL_DB_MARKER,
   ids:{company,job,application,employer:employer.id,candidate:candidate.id,other:other.id,admin:admin.id},
   verificationIds:{approved:request,rejected:rejectedRequest},
   readDependencyRows:async()=>{
    const readRows=async(actor,path)=>{const r=await call(actor,path);assert.equal(r.status,200,'Recovery dependency read failed');const result=await r.json();assert.ok(Array.isArray(result));return result;};
    const verifications=await readRows(employer,'/rest/v1/employer_verifications?id=in.('+request+','+rejectedRequest+')&order=id.asc');
    const reviews=await readRows(admin,'/rest/v1/job_review_events?job_id=eq.'+job+'&order=id.asc');
    const history=await readRows(candidate,'/rest/v1/application_status_history?application_id=eq.'+application+'&order=id.asc');
    const eventIds=[...verifications,...reviews].map(r=>{assert.match(r.id,uuid);return r.id;});
    assert.equal(eventIds.length,4);assert.equal(new Set(eventIds).size,4);
    const audit=await readRows(admin,'/rest/v1/audit_evidence_register?event_id=in.('+eventIds.join(',')+')&order=source.asc,event_id.asc');
    const key=env.PK_LOCAL_SERVICE_ROLE_KEY;
    const response=await call({token:key},'/storage/v1/bucket/employer-verification','GET',undefined,{},key);
    assert.equal(response.status,200,'Verification bucket metadata unavailable');const bucket=await response.json();
    return {verifications,reviews,history,audit,verificationBucket:{id:bucket.id,public:bucket.public,file_size_limit:bucket.file_size_limit,allowed_mime_types:bucket.allowed_mime_types}};
   },
   readVerificationFile:async(role,path)=>{assert.ok([verificationPath,rejectedVerificationPath].includes(path));const actor={employer,admin}[role];assert.ok(actor);const r=await call(actor,'/storage/v1/object/authenticated/employer-verification/'+path);assert.equal(r.status,200);return Buffer.from(await r.arrayBuffer());},
   readGraph:async()=>{
    const key=env.PK_LOCAL_SERVICE_ROLE_KEY;
    const bucketResponse=await call({token:key},'/storage/v1/bucket/application-documents','GET',undefined,{},key);
    assert.equal(bucketResponse.status,200,'Recovery bucket metadata unavailable');
    const bucket=await bucketResponse.json();
    return {scope:'disposable-synthetic-only',company:await row(employer,companyPath),job:await row(employer,jobPath),application:await row(candidate,appPath),document:await row(candidate,'/rest/v1/application_documents?application_id=eq.'+application),bucket:{id:bucket.id,public:bucket.public,file_size_limit:bucket.file_size_limit,allowed_mime_types:bucket.allowed_mime_types}};
   },
   readFile:async role=>{const actor={candidate,employer,admin}[role];assert.ok(actor);const r=await call(actor,'/storage/v1/object/authenticated/application-documents/'+cvPath);assert.equal(r.status,200);return Buffer.from(await r.arrayBuffer());},
   readAnonymous:async()=> (await call(null,'/storage/v1/object/authenticated/application-documents/'+cvPath)).status,
   readUnrelated:async()=> (await call(other,'/storage/v1/object/authenticated/application-documents/'+cvPath)).status});
  assert.deepEqual(recoveryCapture,{captureVerified:true,baselinePermissionProbesPassed:true,restorationExecuted:false,restoredProviderPermissionsVerified:false});
  console.log('PASS V1-069 native recruitment dependency capture and baseline private object access; provider restoration not executed');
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
  stage='restored-candidate-sign-in';
  await db.verifyRestoredCandidateSignIn(adapter);
  stage='restricted-communication-auth-dependencies';
  const {verifyCredential,readRoles}=localCommunicationAuthDependencies(env);
  const {createIntegratedCommunication}=await import('../server/proposals/integrated-communication.mjs');
  const communicationOrigin='https://review.example.invalid';
  stage='telegram-real-account-acceptance';
  await db.verifyTelegramAccountAcceptance({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)});
  stage='telegram-notification-capability-acceptance';
  await db.verifyTelegramNotificationCapability({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)});
  await db.verifyTelegramNotificationLifecycle({candidate:await verifyCredential(candidate.token)});
  await db.verifyTelegramNotificationDecision({candidate:await verifyCredential(candidate.token)});
  stage='telegram-restricted-notification-race-acceptance';
  await db.verifyTelegramRestrictedNotificationRaces({candidate:await verifyCredential(candidate.token)});
  await db.verifyTelegramLifecycleRaces({candidate:await verifyCredential(candidate.token)});
  await db.verifyTelegramDecisionRaces({candidate:await verifyCredential(candidate.token)});
  stage='telegram-restricted-account-capability-acceptance';
  stage='telegram-foundation-bridge-acceptance';
  await db.verifyTelegramFoundationBridge({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token),admin:await verifyCredential(admin.token)});
  stage='telegram-foundation-identity-acceptance';
  await db.verifyTelegramFoundationIdentity({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token),admin:await verifyCredential(admin.token)});
  stage='telegram-restricted-account-capability-acceptance';
  stage='telegram-foundation-proof-acceptance';
  await db.verifyTelegramFoundationProof({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token),admin:await verifyCredential(admin.token)});
  stage='telegram-account-foundation-rls-acceptance';
  await db.verifyTelegramAccountFoundationRls({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token),admin:await verifyCredential(admin.token)});
  stage='telegram-foundation-replay-acceptance';
  await db.verifyTelegramFoundationReplay({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token),admin:await verifyCredential(admin.token)});
  stage='telegram-foundation-replay-race-acceptance';
  await db.verifyTelegramFoundationReplayRaces({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)});
  stage='telegram-restricted-account-capability-acceptance';
  stage='telegram-foundation-account-execution-acceptance';
  await db.verifyTelegramAccountFoundationExecution({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token),admin:await verifyCredential(admin.token)});
  stage='telegram-foundation-account-race-acceptance';
  await db.verifyTelegramFoundationAccountRaces({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)},candidate.token);
  stage='telegram-foundation-account-expiry-acceptance';
  await db.verifyTelegramFoundationAccountExpiry({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)});
  stage='telegram-foundation-notification-race-acceptance';
  await db.verifyTelegramFoundationNotificationRaces({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)});
  stage='telegram-restricted-account-capability-acceptance';
  await db.verifyTelegramAccountCapability({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token),admin:await verifyCredential(admin.token)});
  stage='telegram-proof-behavior-acceptance';
  await db.verifyTelegramProofBehavior({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)});
  stage='telegram-account-race-acceptance';
  await db.verifyTelegramAccountRaces({candidate:await verifyCredential(candidate.token),employer:await verifyCredential(employer.token)});
  stage='telegram-proof-race-acceptance';
  await db.verifyTelegramProofRaces({candidate:await verifyCredential(candidate.token)});
  stage='restricted-communication-router-construction';
  const communication=createIntegratedCommunication({enabled:true,origin:communicationOrigin,...connections,verifyCredential,readRoles,durableAdmission:true,features:{thread:true,submit:true,inbox:true,read:true,safety:true,receipt:true,moderationList:true,moderationEvidence:true,moderationResolve:true,moderationAudit:true}});
  const comm=(actor,path,input)=>communication(new Request(communicationOrigin+path,{method:'POST',headers:{origin:communicationOrigin,authorization:'Bearer '+actor.token,'content-type':'application/json'},body:JSON.stringify(input)}));
  stage='restricted-communication-historical-thread';
  const historical=await comm(candidate,'/communication/application-thread',{applicationId:application,before:null,limit:25});
  // Report only fixed stage labels and numeric status, never private response bodies.
  if(historical.status!==200)console.error('Restricted historical thread HTTP status: '+historical.status);
  assert.equal(historical.status,200);
  stage='restricted-communication-historical-thread-shape';
  const historicalBody=await historical.json();
  assert.ok(Array.isArray(historicalBody?.messages));
  stage='restricted-communication-historical-thread-count';
  assert.equal(historicalBody.messages.length,2);
  stage='restricted-communication-foreign-thread-denial';
  assert.notEqual((await comm(other,'/communication/application-thread',{applicationId:application,before:null,limit:25})).status,200);
  stage='restricted-communication-admin-inbox-denial';
  assert.equal((await comm(admin,'/communication/application-inbox',{before:null,limit:25})).status,403);
  stage='restricted-communication-direct-rest-denial';
  await denied(await call(candidate,thread));
  stage='restricted-communication-moderator-evidence';
  const moderationEvidence=await comm(admin,'/communication-admin/evidence',{reportId:report.id});assert.equal(moderationEvidence.status,200);assert.equal((await moderationEvidence.json()).message.body,reply.body);
  console.log('PASS provider-issued Auth to restricted historical thread and moderator evidence; direct REST denied');
  if(process.env.PK_LOCAL_BROWSER_OPT_IN==='real-disposable-browser-only'){
   stage='restricted-communication-authenticated-browser';
   const {verifyLocalCommunicationBrowser}=await import('./local-communication-browser.mjs');
   for(const width of [1440,390])await verifyLocalCommunicationBrowser({candidate,employer,admin,applicationId:application,bodies:historicalBody.messages.map(m=>m.body),reportBody:reply.body,communication,width});
   // Exercise actual website authentication, role-derived directory and native
   // inbox mounting with the same real backend. Browser logout rotates only
   // this synthetic participant's API session before subsequent acceptance.
   stage='native-website-communication-candidate';
   const nativeEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
   const nativeCommunication={applicationId:application,title:'Synthetic release vacancy',body:reply.body,verifyCredential,communication};
   for(const [kind,viewport] of [['candidate','390,844'],['employer','1440,900']]){
    stage='native-website-communication-'+kind;
    const incomingMessageIds=historicalBody.messages.filter(m=>m.sender_id!==fixtures[kind].id).map(m=>m.id);
    assert.equal(incomingMessageIds.length,1);
    let readConfirmations=0;
    const nativeRouter=async request=>{
     const response=await communication(request);
     if(new URL(request.url).pathname==='/communication/application-read'){
      assert.equal(response.status,200);const receipt=await response.clone().json();
      assert.equal(receipt.status,'recorded');assert.equal(receipt.applicationId,application);
      // Both historical messages were already read in the preceding bridge
      // scenarios; real native confirmation must be idempotent across reload.
      assert.equal(receipt.marked,0);readConfirmations++;
     }
     return response;
    };
    await lifecycle.runParticipantBrowser(kind,identity=>runAuthenticatedBrowser({env:nativeEnv,identity,viewport,nativeCommunication:{...nativeCommunication,incomingMessageIds,communication:nativeRouter}}));
    assert.equal(readConfirmations,2,'Expected explicit read confirmation before and after native reload');
    const actor=fixtures[kind],after=await comm(actor,'/communication/application-thread',{applicationId:application,before:null,limit:25});
    assert.equal(after.status,200);const persisted=await after.json();assert.deepEqual(persisted.messages,historicalBody.messages,'Native read-marker acceptance must preserve message history');
    console.log('PASS real native website '+kind+' communication inbox, thread, explicit idempotent read before/after reload, logout and rotated API session');
   }

  }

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
  stage='recruitment-plan-observation';
  await db.observeRecruitmentPlans({job,application});
  stage='recruitment-capacity-observation';
  await db.observeRecruitmentCapacity();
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
   assert.ok(response.body,'Missing bounded load response body');
   const reader=response.body.getReader(),chunks=[];let payloadBytes=0;
   try{
    while(true){
     const {done,value}=await reader.read();if(done)break;
     payloadBytes+=value.byteLength;
     assert.ok(payloadBytes<=1024,'Projected synthetic response exceeded proposed 1 KiB budget');
     chunks.push(Buffer.from(value));
    }
   }catch(error){try{await reader.cancel();}catch{}throw error;}
   finally{reader.releaseLock();}
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,payloadBytes)));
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
    // A newly submitted application must have a readable, empty thread for
    // both participants before any restricted message is recorded.
    stage='restricted-communication-new-thread-baseline';
    for(const participant of [actor,employer]){
     const baseline=await comm(participant,'/communication/application-thread',{applicationId:id,before:null,limit:25});
     if(baseline.status!==200)console.error('Restricted new thread HTTP status: '+baseline.status);
     assert.equal(baseline.status,200);
     const data=await baseline.json();
     assert.equal(data.applicationId,id);
     assert.equal(data.participantId,participant.id===employer.id?actor.id:employer.id);
     assert.deepEqual(data.messages,[]);
     assert.equal(data.hasEarlier,false);assert.equal(data.nextCursor,null);
    }
    stage='restricted-communication-new-thread-foreign-denial';
    const deniedThread=await comm(candidate,'/communication/application-thread',{applicationId:id,before:null,limit:25});
    assert.notEqual(deniedThread.status,200);await deniedThread.body?.cancel();
    const requestId=randomUUID(),body='Synthetic restricted employer message';
    stage='hiring-restricted-message-send';
    stage='restricted-communication-send';
    const sent=await comm(employer,'/communication/application-messages',{applicationId:id,requestId,body});if(sent.status!==201)console.error('Restricted communication send HTTP status: '+sent.status);assert.equal(sent.status,201);
    const result=await sent.json();assert.equal(result.message.sender_id,employer.id);assert.equal(result.message.body,body);
    // Deliberate synthetic replay, not an automatic client retry.
    stage='restricted-communication-idempotent-replay';
    const replay=await comm(employer,'/communication/application-messages',{applicationId:id,requestId,body});
    assert.equal(replay.status,200);assert.deepEqual(await replay.json(),result);
    const conflict=await comm(employer,'/communication/application-messages',{applicationId:id,requestId,body:body+' changed'});
    assert.equal(conflict.status,409);await conflict.body?.cancel();
    const replayThread=await comm(actor,'/communication/application-thread',{applicationId:id,before:null,limit:25});
    assert.equal(replayThread.status,200);
    const replayMessages=(await replayThread.json()).messages;
    assert.equal(replayMessages.length,1);assert.equal(replayMessages[0].id,result.message.id);
    stage='hiring-restricted-message-receipt';
    stage='restricted-communication-receipt';
    const receipt=await comm(employer,'/communication/application-receipt',{applicationId:id,requestId});if(receipt.status!==200)console.error('Restricted communication receipt HTTP status: '+receipt.status);assert.equal(receipt.status,200);assert.equal((await receipt.json()).messageId,result.message.id);
    // The receiver may see the conversation but cannot reconcile the sender's
    // request ID. Exercise the actual handler, not the browser bridge filter.
    stage='restricted-communication-receipt-owner-isolation';
    const receiverReceipt=await comm(actor,'/communication/application-receipt',{applicationId:id,requestId});
    assert.equal(receiverReceipt.status,200);
    assert.deepEqual(await receiverReceipt.json(),{status:'unconfirmed',applicationId:id,requestId,messageId:null,deliveryConfirmed:false,readConfirmed:false});
    const absentRequest=randomUUID();
    const absentReceipt=await comm(actor,'/communication/application-receipt',{applicationId:id,requestId:absentRequest});
    assert.equal(absentReceipt.status,200);
    assert.deepEqual(await absentReceipt.json(),{status:'unconfirmed',applicationId:id,requestId:absentRequest,messageId:null,deliveryConfirmed:false,readConfirmed:false});
    for(const unrelated of [candidate,admin]){
     const forbidden=await comm(unrelated,'/communication/application-receipt',{applicationId:id,requestId});
     assert.ok([403,503].includes(forbidden.status),'Unrelated receipt lookup accepted');await forbidden.body?.cancel();
    }
    const ownerAgain=await comm(employer,'/communication/application-receipt',{applicationId:id,requestId});
    assert.equal(ownerAgain.status,200);
    assert.deepEqual(await ownerAgain.json(),{status:'recorded',applicationId:id,requestId,messageId:result.message.id,deliveryConfirmed:false,readConfirmed:false});
    console.log('PASS real receipt owner isolation, indistinguishable absent request and preserved original receipt');
    stage='hiring-restricted-message-thread';
    stage='restricted-communication-outcome-thread';
    const page=await comm(actor,'/communication/application-thread',{applicationId:id,before:null,limit:25});if(page.status!==200)console.error('Restricted communication outcome-thread HTTP status: '+page.status);assert.equal(page.status,200);assert.ok((await page.json()).messages.some(m=>m.id===result.message.id));
    // Check all-or-nothing marker validation while the valid message is still unread.
    stage='restricted-communication-atomic-read-batch';
    const assertUnread=async expected=>{
     const response=await comm(actor,'/communication/application-inbox',{before:null,limit:25});
     assert.equal(response.status,200);
     const rows=(await response.json()).rows.filter(r=>r.application_id===id);
     assert.equal(rows.length,1);assert.equal(rows[0].unread_count,expected);
    };
    await assertUnread(1);
    const invalidBatch=await comm(actor,'/communication/application-read',{applicationId:id,messageIds:[result.message.id,randomUUID()]});
    assert.ok([403,503].includes(invalidBatch.status),'Mixed valid and nonexistent message batch accepted');
    await invalidBatch.body?.cancel();
    await assertUnread(1);
    stage='hiring-restricted-message-read';
    stage='restricted-communication-mark-read';
    const read=await comm(actor,'/communication/application-read',{applicationId:id,messageIds:[result.message.id]});if(read.status!==200)console.error('Restricted communication mark-read HTTP status: '+read.status);assert.equal(read.status,200);assert.equal((await read.json()).marked,1);
    console.log('PASS real provider Auth to restricted message recording, receipt, thread and explicit read marker');
    stage='restricted-communication-read-marker-replay';
    const markReplay=await comm(actor,'/communication/application-read',{applicationId:id,messageIds:[result.message.id]});
    assert.equal(markReplay.status,200);assert.equal((await markReplay.json()).marked,0);
    stage='restricted-communication-foreign-read-marker';
    for(const [reader,ids] of [[candidate,[result.message.id]],[employer,[result.message.id]],[admin,[result.message.id]],[actor,[result.message.id,randomUUID()]]]){
     const response=await comm(reader,'/communication/application-read',{applicationId:id,messageIds:ids});
     assert.ok([403,503].includes(response.status),'Unauthorized read marker accepted');await response.body?.cancel();
    }
    stage='restricted-communication-read-marker-state';
    const inboxAfterRead=await comm(actor,'/communication/application-inbox',{before:null,limit:25});
    assert.equal(inboxAfterRead.status,200);
    const inboxRows=(await inboxAfterRead.json()).rows;
    const matched=inboxRows.filter(r=>r.application_id===id);
    assert.equal(matched.length,1);assert.equal(matched[0].unread_count,0);
    const readThread=await comm(actor,'/communication/application-thread',{applicationId:id,before:null,limit:25});
    assert.equal(readThread.status,200);assert.deepEqual((await readThread.json()).messages,[result.message]);
    console.log('PASS real Auth read-marker replay, own-message and foreign-marker denial, unread count and history preservation');

    stage='restricted-communication-session-expiry';
    const {verifyCommunicationSessionExpiry}=await import('./local-communication-session-expiry.mjs');
    await verifyCommunicationSessionExpiry({db,employer,applicationId:id,requestId,messageId:result.message.id,comm,verifyCredential});
    if(process.env.PK_LOCAL_BROWSER_OPT_IN==='real-disposable-browser-only'){
     stage='restricted-communication-active-browser';
     const {verifyLocalCommunicationBrowser}=await import('./local-communication-browser.mjs');
     await verifyLocalCommunicationBrowser({candidate:actor,employer,admin,applicationId:id,bodies:[result.message.body],reportBody:result.message.body,communication,width:390,interactive:true});
     stage='restricted-communication-active-browser-persistence';
     const verifiedThread=await comm(actor,'/communication/application-thread',{applicationId:id,before:null,limit:25});
     assert.equal(verifiedThread.status,200);
     const persisted=(await verifiedThread.json()).messages;
     assert.equal(persisted.length,2);assert.deepEqual(persisted[0],result.message);
     assert.equal(persisted[1].body,'Synthetic browser message 390');assert.equal(persisted[1].sender_id,employer.id);
     await assertUnread(0);
     const safe=await comm(actor,'/communication/application-safety',{applicationId:id,action:'status'});
     assert.equal(safe.status,200);assert.equal((await safe.json()).ownBlocked,false);
     console.log('PASS active browser message independently persisted, unread zero and candidate block removed');
     stage='restricted-communication-active-browser-audit';
     const moderationQueue=await comm(admin,'/communication-admin/reports',{status:'resolved',category:'spam',before:null,limit:25});
     assert.equal(moderationQueue.status,200);
     const browserReports=(await moderationQueue.json()).rows.filter(r=>r.message_id===persisted[1].id);
     assert.equal(browserReports.length,1);
     const browserReportId=browserReports[0].id;
     const reviewAudit=await comm(admin,'/communication-admin/audit',{reportId:browserReportId});
     assert.equal(reviewAudit.status,200);const auditBody=await reviewAudit.json();
     assert.equal(auditBody.event.reviewer_id,admin.id);assert.equal(auditBody.event.decision,'resolved');
     assert.equal(auditBody.suspensionEnabled,false);assert.equal(auditBody.accountChanged,false);assert.equal(auditBody.messageDeleted,false);
     const reportEvidence=await comm(admin,'/communication-admin/evidence',{reportId:browserReportId});
     assert.equal(reportEvidence.status,200);assert.equal((await reportEvidence.json()).message.body,persisted[1].body);
     const foreignAudit=await comm(actor,'/communication-admin/audit',{reportId:browserReportId});
     assert.equal(foreignAudit.status,403);await foreignAudit.body?.cancel();
     console.log('PASS browser report and moderation audit independently verified, no protected action or participant audit access');
     stage='native-active-candidate-send';
     const nativeEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
     const sendBody='Synthetic native active message candidate';
     let sendCount=0,recordedMessage=null,nativeRequestId=null;
     const nativeRouter=async request=>{
      if(new URL(request.url).pathname==='/communication/application-messages'){
       const payload=await request.clone().json();
       assert.equal(payload.applicationId,id);assert.equal(payload.body,sendBody);
       assert.match(payload.requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
       nativeRequestId=payload.requestId;
      }
      const response=await communication(request);
      if(new URL(request.url).pathname==='/communication/application-messages'){
       assert.equal(response.status,201);
       const receipt=await response.clone().json();
       assert.equal(receipt.status,'recorded');assert.equal(receipt.deliveryConfirmed,false);assert.equal(receipt.readConfirmed,false);
       assert.equal(receipt.message.application_id,id);assert.equal(receipt.message.sender_id,actor.id);assert.equal(receipt.message.body,sendBody);
       recordedMessage=receipt.message;sendCount++;
      }
      return response;
     };
     assert.equal(actor.id,fixtures['storage-owner'].id);
     await lifecycle.runParticipantBrowser('storage-owner',identity=>runAuthenticatedBrowser({env:nativeEnv,identity,viewport:'390,844',nativeCommunication:{applicationId:id,title:'Synthetic release vacancy',body:result.message.body,sendBody,verifyCredential,communication:nativeRouter}}));
     assert.equal(sendCount,1);assert.ok(recordedMessage);
     stage='native-active-candidate-persistence';
     for(const participant of [actor,employer]){
      const after=await comm(participant,'/communication/application-thread',{applicationId:id,before:null,limit:25});
      assert.equal(after.status,200);
      assert.deepEqual((await after.json()).messages,[...persisted,recordedMessage]);
     }
     await assertUnread(0);
     stage='native-active-candidate-recipient-unread';
     const recipientInbox=await comm(employer,'/communication/application-inbox',{before:null,limit:25});
     assert.equal(recipientInbox.status,200);
     const recipientRows=(await recipientInbox.json()).rows.filter(row=>row.application_id===id);
     assert.equal(recipientRows.length,1);
     assert.equal(recipientRows[0].unread_count,1,'Native candidate message must create exactly one unread message for the employer');
     console.log('PASS native candidate send creates exactly one recipient unread message');
     stage='native-active-candidate-receipt-isolation';
     assert.ok(nativeRequestId);
     const senderReceipt=await comm(actor,'/communication/application-receipt',{applicationId:id,requestId:nativeRequestId});
     assert.equal(senderReceipt.status,200);
     assert.deepEqual(await senderReceipt.json(),{status:'recorded',applicationId:id,requestId:nativeRequestId,messageId:recordedMessage.id,deliveryConfirmed:false,readConfirmed:false});
     const recipientReceipt=await comm(employer,'/communication/application-receipt',{applicationId:id,requestId:nativeRequestId});
     assert.equal(recipientReceipt.status,200);
     assert.deepEqual(await recipientReceipt.json(),{status:'unconfirmed',applicationId:id,requestId:nativeRequestId,messageId:null,deliveryConfirmed:false,readConfirmed:false});
     for(const outsider of [candidate,admin]){
      const deniedReceipt=await comm(outsider,'/communication/application-receipt',{applicationId:id,requestId:nativeRequestId});
      assert.ok([403,503].includes(deniedReceipt.status),'Unrelated native message receipt accepted');await deniedReceipt.body?.cancel();
     }
     console.log('PASS real native candidate message recorded once, persisted for both participants after reload and API session rotation, with receipt ownership enforced');
     stage='native-active-candidate-send-replay';
     const nativeReplay=await comm(actor,'/communication/application-messages',{applicationId:id,requestId:nativeRequestId,body:sendBody});
     assert.equal(nativeReplay.status,200);
     const nativeReplayReceipt=await nativeReplay.json();
     assert.equal(nativeReplayReceipt.status,'recorded');
     assert.deepEqual(nativeReplayReceipt.message,recordedMessage);
     const nativeConflict=await comm(actor,'/communication/application-messages',{applicationId:id,requestId:nativeRequestId,body:sendBody+' changed'});
     assert.equal(nativeConflict.status,409);await nativeConflict.body?.cancel();
     for(const participant of [actor,employer]){
      const replayHistory=await comm(participant,'/communication/application-thread',{applicationId:id,before:null,limit:25});
      assert.equal(replayHistory.status,200);
      assert.deepEqual((await replayHistory.json()).messages,[...persisted,recordedMessage]);
     }
     console.log('PASS native candidate message API replay and conflicting payload preserve single persisted record');
     stage='native-active-candidate-read-denial';
     // Only the recipient can mark this native candidate message as read.
     for(const reader of [actor,candidate,admin]){
      const deniedRead=await comm(reader,'/communication/application-read',{applicationId:id,messageIds:[recordedMessage.id]});
      assert.ok([403,503].includes(deniedRead.status),'Unauthorized native message read marker accepted');
      await deniedRead.body?.cancel();
     }
     const invalidNativeBatch=await comm(employer,'/communication/application-read',{applicationId:id,messageIds:[recordedMessage.id,randomUUID()]});
     assert.ok([403,503].includes(invalidNativeBatch.status),'Mixed native read batch accepted');
     await invalidNativeBatch.body?.cancel();
     const beforeAuthorizedRead=await comm(employer,'/communication/application-inbox',{before:null,limit:25});
     assert.equal(beforeAuthorizedRead.status,200);
     const beforeAuthorizedRows=(await beforeAuthorizedRead.json()).rows.filter(row=>row.application_id===id);
     assert.equal(beforeAuthorizedRows.length,1);
     assert.equal(beforeAuthorizedRows[0].unread_count,1,'Denied read markers must preserve recipient unread state');
     await assertUnread(0);
     console.log('PASS native candidate message read authorization and atomic invalid-batch denial');
     stage='native-active-candidate-employer-read';
     const employerRead=await comm(employer,'/communication/application-read',{applicationId:id,messageIds:[recordedMessage.id]});
     assert.equal(employerRead.status,200);assert.equal((await employerRead.json()).marked,1);
     const employerReadReplay=await comm(employer,'/communication/application-read',{applicationId:id,messageIds:[recordedMessage.id]});
     assert.equal(employerReadReplay.status,200);assert.equal((await employerReadReplay.json()).marked,0);
     const employerInboxAfterRead=await comm(employer,'/communication/application-inbox',{before:null,limit:25});
     assert.equal(employerInboxAfterRead.status,200);
     const employerRowsAfterRead=(await employerInboxAfterRead.json()).rows.filter(row=>row.application_id===id);
     assert.equal(employerRowsAfterRead.length,1);assert.equal(employerRowsAfterRead[0].unread_count,0);
     await assertUnread(0);
     for(const participant of [actor,employer]){
      const afterRead=await comm(participant,'/communication/application-thread',{applicationId:id,before:null,limit:25});
      assert.equal(afterRead.status,200);assert.deepEqual((await afterRead.json()).messages,[...persisted,recordedMessage]);
     }
     console.log('PASS native candidate message employer read marker, replay and unchanged participant history');


    }

   }
   stage='hiring-outcome-transitions';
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
  stage='restricted-communication-provider-logout';
  const {verifyCommunicationSessionRevocation}=await import('./local-communication-session-revocation.mjs');
  const hired=outcomes.find(o=>o.status==='hired');
  assert.equal(hired.actor.id,fixtures['storage-owner'].id);
  await verifyCommunicationSessionRevocation({actor:hired.actor,employer,applicationId:hired.id,comm,verifyCredential,db,revokeStorageOwnerSession:lifecycle.revokeStorageOwnerSession});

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
     // Populated employer browser must persist exactly one private draft.
     const draftPath='/rest/v1/jobs?company_id=eq.'+company.id+'&created_by=eq.'+identity.id;
     const draftResponse=await call(draftPath,'GET');assert.ok(draftResponse.ok);const drafts=await draftResponse.json();assert.equal(drafts.length,1,'Browser draft persistence not confirmed');
     for(const draft of drafts){
      assert.match(draft.id,uuid);assert.equal(draft.company_id,company.id);assert.equal(draft.created_by,identity.id);assert.equal(draft.title,'Synthetic browser vacancy '+identity.id);assert.equal(draft.status,'pending','Browser vacancy submission persistence not confirmed');assert.equal(draft.location,'Phnom Penh');assert.ok(draft.description.startsWith('Disposable vacancy form acceptance only'));assert.ok(draft.description.endsWith(' — edited in authenticated browser'),'Browser vacancy edit persistence not confirmed');
      const publicDraft=await fetch(acceptanceURL(origin,'/rest/v1/jobs?id=eq.'+draft.id+'&select=id'),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
      assert.equal(publicDraft.status,200);assert.deepEqual(await publicDraft.json(),[],'Browser draft exposed to anonymous search');
      console.log('PASS browser-created pending vacancy and edited content independently confirmed; public visibility denied');
     }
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
     // Separate synthetic reviewer: never revoke the primary administrator's API session.
     const reviewerEmail='pkaajobs-admin-test-admin-'+randomUUID()+'@example.invalid';
     // Match the established fixture password format and stay below bcrypt's 72-byte limit.
     const reviewerPassword=randomBytes(32).toString('base64url')+'Aa1!';
     assert.ok(Buffer.byteLength(reviewerPassword)>=32&&Buffer.byteLength(reviewerPassword)<=72);
     console.log('Browser reviewer fixture stage create');
     console.log('Browser reviewer acceptance stage: create synthetic reviewer');
     const reviewer=await adapter.createUser({email:reviewerEmail,password:reviewerPassword,email_confirm:true});
     console.log('Browser reviewer fixture stage identity');
     assert.match(reviewer.id,uuid);assert.equal(reviewer.email,reviewerEmail);assert.notEqual(reviewer.id,identity.id);
     try{
      console.log('Browser reviewer fixture stage assign-role');
      console.log('Browser reviewer acceptance stage: assign exact administrator role');
      await adapter.assignRole(reviewer.id,'admin',reviewerEmail);
      console.log('Browser reviewer fixture stage browser-review');
      console.log('Browser reviewer acceptance stage: run isolated administrator browser');
      await runAuthenticatedBrowser({env:browserEnv,identity:{id:reviewer.id,email:reviewerEmail,password:reviewerPassword,role:'admin'},viewport,reviewFixture:{company:company.id,owner:identity.id,request:request.id,approveCompany:true,publishVacancy:true,job:drafts[0].id}});
      console.log('Browser reviewer fixture stage independent-request-check');
      console.log('Browser reviewer acceptance stage: independent verification of persisted decision');
      const unchanged=await call('/rest/v1/employer_verifications?id=eq.'+request.id,'GET');assert.ok(unchanged.ok);const reviewed=await unchanged.json();assert.equal(reviewed.length,1);assert.equal(reviewed[0].status,'approved');assert.equal(reviewed[0].reviewed_by,reviewer.id);assert.equal(reviewed[0].notes,'Synthetic browser company approval');assert.ok(Number.isFinite(Date.parse(reviewed[0].reviewed_at)));
      console.log('Browser reviewer fixture stage independent-company-check');
      const verifiedCompany=await call(companyPath,'GET');assert.ok(verifiedCompany.ok);const verifiedRows=await verifiedCompany.json();assert.equal(verifiedRows.length,1);assert.equal(verifiedRows[0].id,company.id);assert.equal(verifiedRows[0].verification_status,'verified');
      console.log('Browser reviewer fixture stage independent-audit-check');
      await dbAdapter.verifyBrowserApprovalEvidence({company:company.id,owner:identity.id,request:request.id,reviewer:reviewer.id});
      console.log('PASS browser company approval audit evidence independently confirmed');
      console.log('Browser reviewer fixture stage independent-vacancy-check');
      const publishedResponse=await call(draftPath,'GET');assert.ok(publishedResponse.ok);const published=await publishedResponse.json();assert.equal(published.length,1);assert.equal(published[0].id,drafts[0].id);assert.equal(published[0].status,'approved');assert.equal(published[0].description,drafts[0].description);
      await dbAdapter.verifyBrowserPublicationEvidence({company:company.id,owner:identity.id,job:drafts[0].id,reviewer:reviewer.id});
      const publicPublished=await fetch(acceptanceURL(origin,'/rest/v1/jobs?id=eq.'+drafts[0].id+'&select=id,title,status'),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
      assert.equal(publicPublished.status,200);assert.deepEqual(await publicPublished.json(),[{id:drafts[0].id,title:drafts[0].title,status:'approved'}]);
      console.log('PASS real administrator vacancy publication, independent audit and anonymous visibility');
      // CAN-R05-I-C07-A: exercise the published vacancy while its exact review fixture remains live.
      // Use a separate disposable candidate so the existing participant replay credentials
      // and one-shot communication browser sessions remain untouched.
      const candidateEmail='pkaajobs-admin-test-candidate-'+randomUUID()+'@example.invalid';
      const candidatePassword=randomBytes(32).toString('base64url')+'Aa1!';
      const candidate=await adapter.createUser({email:candidateEmail,password:candidatePassword,email_confirm:true});
      assert.match(candidate.id,uuid);assert.equal(candidate.email,candidateEmail);
      assert.notEqual(candidate.id,identity.id);assert.notEqual(candidate.id,reviewer.id);
      try{
       await adapter.assignRole(candidate.id,'candidate',candidateEmail);
       assert.equal(published[0].skills,'Project Management','Published AI fixture skills missing');
       const secondEmail='pkaajobs-admin-test-candidate-'+randomUUID()+'@example.invalid';
       const secondPassword=randomBytes(32).toString('base64url')+'Aa1!';
       const second=await adapter.createUser({email:secondEmail,password:secondPassword,email_confirm:true});
       assert.match(second.id,uuid);assert.equal(second.email,secondEmail);
       assert.notEqual(second.id,candidate.id);assert.notEqual(second.id,identity.id);assert.notEqual(second.id,reviewer.id);
       try{
        await adapter.assignRole(second.id,'candidate',secondEmail);
        const noticeId=randomUUID();
        // The browser journey precedes installation of review-only notification
        // triggers. Seed exactly one private notice only after the real application
        // exists; the independent recruitment test verifies actual trigger delivery.
        await runAuthenticatedBrowser({env:browserEnv,identity:{id:candidate.id,email:candidateEmail,password:candidatePassword,role:'candidate'},viewport,candidateVacancy:{owner:identity.id},secondCandidate:{id:second.id,email:secondEmail,password:secondPassword,role:'candidate'},seedApplicationNotice:async()=>{
         const response=await call('/rest/v1/applications?select=id,applicant_id,job_id,status&applicant_id=eq.'+candidate.id+'&job_id=eq.'+drafts[0].id,'GET');
         assert.ok(response.ok);const rows=await response.json();assert.ok(rows.length===1&&rows[0].applicant_id===candidate.id&&rows[0].job_id===drafts[0].id&&rows[0].status==='submitted'&&uuid.test(rows[0].id));
         const created=await call('/rest/v1/notifications','POST',{id:noticeId,user_id:candidate.id,title:'Application submitted',message:drafts[0].title+': your application was submitted.',type:'recruitment_submission'});
         assert.ok(created.ok,'Scoped candidate notification fixture creation failed');
        }});
        const notices=await call('/rest/v1/notifications?select=id,user_id,type,read_at&user_id=in.('+candidate.id+','+second.id+')','GET');
        assert.ok(notices.ok);const noticeRows=await notices.json();assert.equal(noticeRows.length,1);assert.equal(noticeRows[0].id,noticeId);assert.equal(noticeRows[0].user_id,candidate.id);assert.equal(noticeRows[0].type,'recruitment_submission');assert.ok(Number.isFinite(Date.parse(noticeRows[0].read_at)));
        console.log('PASS candidate notice navigation to own real application, explicit read persistence and same-browser notification isolation');
        const bookmarkRows=await call('/rest/v1/saved_jobs?select=user_id,job_id&job_id=eq.'+drafts[0].id+'&user_id=in.('+candidate.id+','+second.id+')','GET');
        assert.ok(bookmarkRows.ok);assert.deepEqual(await bookmarkRows.json(),[{user_id:candidate.id,job_id:drafts[0].id}],'Cross-account bookmark isolation not confirmed');
        console.log('PASS same-browser synthetic candidate switch, owner-scoped bookmarks and applications, foreign PDF denial and delayed private response isolation');
       }finally{await adapter.deleteUser(second.id,secondEmail);}
       const applications=await call('/rest/v1/applications?applicant_id=eq.'+candidate.id+'&select=id,applicant_id,job_id,company_id,status,cover_letter,application_documents(owner_id,storage_path,content_type)','GET');
       assert.ok(applications.ok);const applied=await applications.json();assert.equal(applied.length,1,'Expected exactly one browser application');
       const app=applied[0];assert.match(app.id,uuid);assert.equal(app.applicant_id,candidate.id);assert.equal(app.job_id,drafts[0].id);assert.equal(app.company_id,company.id);assert.equal(app.status,'submitted');assert.equal(app.cover_letter,'Synthetic candidate AI browser positive submission');
       const documentPath=candidate.id+'/'+app.id+'/cv.pdf';
       assert.deepEqual(app.application_documents,[{owner_id:candidate.id,storage_path:documentPath,content_type:'application/pdf'}]);
       const document=await call('/storage/v1/object/authenticated/application-documents/'+documentPath,'GET');
       assert.equal(document.status,200);const bytes=Buffer.from(await document.arrayBuffer());assert.ok(bytes.length<=10485760&&bytes.toString('utf8').startsWith('%PDF-1.4')&&bytes.toString('utf8').includes('Synthetic acceptance only'));
       const anonymous=await fetch(acceptanceURL(origin,'/storage/v1/object/authenticated/application-documents/'+documentPath),{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
       assert.ok([400,401,403,404].includes(anonymous.status),'Browser application PDF exposed anonymously');
       console.log('PASS real approved vacancy multilingual browser journey, declined and positive consent, duplicate rejection, application history and independently verified private PDF');
      }finally{
       // Remove only exact files under this fresh synthetic candidate, including
       // an unlinked upload if the browser failed after uploading the PDF.
       try{
        const list=async(bucket,prefix)=>{const response=await call('/storage/v1/object/list/'+bucket,'POST',{prefix,limit:10,offset:0});assert.ok(response.ok,'Browser candidate storage listing failed');const objects=await response.json();assert.ok(Array.isArray(objects)&&objects.length<10);return objects;};
        const folders=await list('application-documents',candidate.id);
        assert.ok(folders.length<=1&&folders.every(o=>typeof o.name==='string'&&uuid.test(o.name)&&o.id===null),'Unexpected browser candidate application folder');
        for(const folder of folders){
         const prefix=candidate.id+'/'+folder.name,files=await list('application-documents',prefix);
         assert.ok(files.length<=1&&files.every(o=>o.name==='cv.pdf'),'Unexpected browser candidate PDF');
         if(files.length){const removed=await call('/storage/v1/object/application-documents','DELETE',{prefixes:[prefix+'/cv.pdf']});assert.ok(removed.ok);}
         assert.deepEqual(await list('application-documents',prefix),[],'Browser application PDF cleanup unconfirmed');
        }
        assert.deepEqual(await list('application-documents',candidate.id),[],'Browser application attachment cleanup unconfirmed');
        const privateFiles=await list('candidate-cvs',candidate.id);
        assert.ok(privateFiles.length<=1&&privateFiles.every(o=>o.name==='cv.pdf'),'Unexpected browser private CV');
        if(privateFiles.length){const removed=await call('/storage/v1/object/candidate-cvs','DELETE',{prefixes:[candidate.id+'/cv.pdf']});assert.ok(removed.ok);}
        assert.deepEqual(await list('candidate-cvs',candidate.id),[],'Browser private CV cleanup unconfirmed');
       }finally{
        try{await dbAdapter.cleanupBrowserCandidateApplication({company:company.id,owner:identity.id,job:drafts[0].id,candidate:candidate.id,email:candidateEmail});}
        finally{
         await adapter.deleteUser(candidate.id,candidateEmail);
         const remaining=await call('/rest/v1/saved_jobs?select=user_id,job_id&user_id=eq.'+candidate.id+'&job_id=eq.'+drafts[0].id,'GET');
         assert.ok(remaining.ok);assert.deepEqual(await remaining.json(),[],'Synthetic candidate bookmark cascade cleanup unconfirmed');
        }
       }
      }

     }finally{
      try{
       try{await dbAdapter.cleanupBrowserPublishedVacancy({company:company.id,owner:identity.id,job:drafts[0].id,reviewer:reviewer.id});}
       finally{console.log('Browser reviewer fixture stage review-cleanup');await dbAdapter.cleanupBrowserApprovedVerification({company:company.id,owner:identity.id,request:request.id,reviewer:reviewer.id});}
      }
      finally{console.log('Browser reviewer fixture stage identity-cleanup');await adapter.deleteUser(reviewer.id,reviewerEmail);}
      console.log('Browser reviewer fixture stage cleanup-complete');
     }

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
       const jobsPath='/rest/v1/jobs?company_id=eq.'+company.id;
       const listedJobs=await call(jobsPath,'GET');assert.ok(listedJobs.ok);const jobs=await listedJobs.json();
       assert.ok(jobs.length<=1&&jobs.every(j=>uuid.test(j.id)&&j.created_by===identity.id&&j.company_id===company.id&&['draft','pending'].includes(j.status)&&j.title==='Synthetic browser vacancy '+identity.id),'Unexpected browser vacancy cleanup scope');
       for(const job of jobs){const removedJob=await call(jobsPath+'&id=eq.'+job.id+'&created_by=eq.'+identity.id+'&status=eq.'+job.status,'DELETE');assert.ok(removedJob.ok,'Browser vacancy cleanup failed');}
       const remainingJobs=await call(jobsPath,'GET');assert.ok(remainingJobs.ok);assert.deepEqual(await remainingJobs.json(),[],'Browser vacancy cleanup unconfirmed');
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
  if(process.env.GITHUB_STEP_SUMMARY){
   assert.ok(['candidate','employer','admin'].includes(identity.role));
   appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '- '+identity.role+' browser login, reload and logout passed on desktop (1440×900) and mobile (390×844) against disposable Supabase.\n');
  }
 }:undefined;
 if(browserWork)env.PK_LOCAL_BROWSER_OPT_IN='real-disposable-browser-only';
 await withLocalFixtures({env,adapter,browserWork,work:async (fixtures,lifecycle)=>{console.log('PASS five synthetic identities, login and exact role verification');await runFixtureHarnesses({env,fixtures});await verifyCredentialBoundaries(env,fixtures);await verifyCommunicationAuthContext(env,fixtures);await verifyPopulatedProfiles(env,fixtures);await verifyRecruitment(env,fixtures,dbAdapter,lifecycle,adapter);await verifyNotificationPrivacy(env,fixtures);await verifyCandidateAlertCloudRuntime({env,fixtures,adapter,lifecycle});}});
 console.log('PASS real local Auth, administrator REST, private CV Storage and synthetic cleanup');
}
try{await main();}catch{console.error('Disposable integrated acceptance failed; credentials and raw responses withheld.');process.exitCode=1;}
