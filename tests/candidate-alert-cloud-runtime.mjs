// CAN-R07-C02: real loopback PostgREST; existing disposable identities only.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {verifyCandidateAlertLifecycleRaces} from './candidate-alert-lifecycle-races.mjs';
import {verifyProtectedProviderLifecycle} from './protected-provider-lifecycle-runtime.mjs';
import {verifyRealCandidateConsent,verifyRevokedCandidateConsent,verifyRealCandidateReservation,verifyRealCandidateAdmission} from './local-candidate-consent-runtime.mjs';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {acceptanceOrigin,acceptanceURL,assertPublishableKey} from './acceptance-origin.mjs';
import {createCandidateCloudAlerts} from '../client/proposals/candidate-alert-cloud-client.mjs';
import {runAuthenticatedBrowser} from './local-authenticated-browser.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const table='/rest/v1/candidate_job_alerts';
const fields='id,user_id,keyword,industry,location,experience,frequency,paused';
export async function verifyCandidateAlertCloudRuntime({env,fixtures,adapter,lifecycle}){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.match(env.PK_LOCAL_DB_MARKER,uuid);
 assertPublishableKey(env.PK_TEST_PUBLISHABLE_KEY);
 const a=fixtures.candidate,b=fixtures['storage-other'],employer=fixtures.employer;
 for(const f of [a,b,employer]){assert.match(f.id,uuid);assert.ok(typeof f.token==='string'&&f.token.length>0);}
 assert.equal(new Set([a.id,b.id,employer.id]).size,3);
 for(const f of [a,b])assert.deepEqual(await adapter.readRoles(f.id,f.token),['candidate']);
 assert.deepEqual(await adapter.readRoles(employer.id,employer.token),['employer']);
 const dockerEnv={PATH:process.env.PATH,HOME:process.env.HOME};
 const container=execFileSync('docker',['ps','--filter','network=pkaa-runtime','--filter','name=supabase_db_','--format','{{.ID}}'],{env:dockerEnv,encoding:'utf8',timeout:5000}).trim();
 assert.match(container,/^[a-f0-9]{12}$/);
 const guard="IF current_database()<>'postgres' OR current_user<>'postgres' OR NOT EXISTS (SELECT 1 FROM private.pkaajobs_local_acceptance_marker WHERE singleton AND marker='"+env.PK_LOCAL_DB_MARKER+"'::uuid) THEN RAISE EXCEPTION 'Local marker mismatch'; END IF;";
 const runSql=sql=>{
  try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate'],{input:sql,env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:20000});}
  catch(error){
   // psql output is untrusted: emit only a fixed checkpoint and a SQLSTATE.
   const stdout=String(error.stdout??'').slice(-65536);
   const stderr=String(error.stderr??'').slice(-65536);
   const checkpoint=[...stdout.matchAll(/^NOTICE_CHECKPOINT ([A-Z0-9_]{1,48})\s*$/gm)].at(-1)?.[1]??'UNKNOWN';
   const state=stderr.match(/(?:^|\n)(?:psql:[^\n]*?: )?(?:ERROR|FATAL|PANIC):\s+([0-9A-Z]{5})(?:\s|$)/)?.[1]??'UNKNOWN';
   console.error('Disposable alert SQL failure checkpoint='+checkpoint+' sqlstate='+state);
   throw Error('Disposable alert SQL failed');
  }
 };
 const check=(body='')=>'DO $local_alert$ BEGIN '+guard+body+' END $local_alert$;\n';
 // Only the fixture database-name guard changes; policies, grants and quota
 // invariants are identical to the already tested review SQL.
 const original=readFileSync(new URL('../database/review/smart-job-alerts.sql',import.meta.url),'utf8');
 const old="if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then\n  raise exception 'Smart Job Alerts review requires disposable fixture';\n end if;";
 assert.equal(original.split(old).length,2);
 const install=original.replace(old,guard+" IF to_regclass('public.candidate_job_alerts') IS NOT NULL OR to_regprocedure('public.assign_candidate_job_alert_slot()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing alert schema'; END IF;");
 const strict=readFileSync(new URL('../database/review/smart-job-alerts-lifecycle.sql',import.meta.url),'utf8');
 const strictGuard="if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then\n  raise exception 'Smart Job Alerts lifecycle requires disposable fixture';\n end if;";
 assert.equal(strict.split(strictGuard).length,2);
 const installStrict=strict.replace(strictGuard,guard+" IF to_regprocedure('private.candidate_alert_lock_active_session()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing alert lifecycle lock'; END IF;");
 const syntheticB="PERFORM 1 FROM auth.users WHERE id='"+b.id+"'::uuid AND email ~ '^pkaajobs-storage-test-storage-other-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic alert identity unavailable'; END IF;";
 const mutateB=body=>runSql('BEGIN;\n'+check(syntheticB+body)+'COMMIT;');
 const response=async(f,path,method='GET',body,prefer)=>{
  assert.equal(path.split('?')[0],table);
  return fetch(acceptanceURL(origin,path),{method,headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,...(f?{Authorization:'Bearer '+f.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...(prefer?{Prefer:prefer}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
 };
 const request=async(f,path,method='GET',body,prefer)=>{
  const r=await response(f,path,method,body,prefer);
  if(!r.ok){
   // Only bounded status and fixed-format SQLSTATE/PGRST code. No raw body.
   const problem=await r.json().catch(()=>null);
   const code=typeof problem?.code==='string'&&/^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(problem.code)?problem.code:'unknown';
   console.error('Candidate alert HTTP failure method='+method+' status='+r.status+' code='+code);
   throw Error('Alert HTTP rejected status='+r.status);
  }
  return r.json();
 };
 const path=(extra={})=>table+'?'+new URLSearchParams({select:fields,...extra});
 function device(f){
  let session={owner:f.id,role:'candidate',generation:1,verified:true};
  const client=createCandidateCloudAlerts({enabled:true,getSession:()=>session,newId:randomUUID,request:(...args)=>request(f,...args)});
  return {client,logout(){session=null;client.clear();}};
 }
 const values={keyword:'វិស្វករ Engineer',industry:'Construction',location:'Phnom Penh',experience:'',frequency:'daily',paused:true};
 let installed=false,accessStateCreated=false,phase='install';
 try{
  runSql(install);installed=true;
  runSql(installStrict);
  mutateB("IF EXISTS (SELECT 1 FROM private.account_access_state WHERE user_id='"+b.id+"'::uuid) THEN RAISE EXCEPTION 'Unexpected prior synthetic account state'; END IF;");
  runSql('BEGIN;\n'+check()+"NOTIFY pgrst, 'reload schema';\nCOMMIT;");
  phase='schema-cache';
  let ready=false;
  for(let n=0;n<20;n++){
   const r=await response(a,path({user_id:'eq.'+a.id}));
   if(r.ok){assert.deepEqual(await r.json(),[]);ready=true;break;}
   if(r.status!==404)throw Error('Unexpected schema readiness status');
   assert.equal((await r.json()).code,'PGRST205');
   await delay(250);
  }
  assert.ok(ready,'Alert schema cache not ready');
  phase='owner-and-cross-device';
  const first=device(a),second=device(a),other=device(b);
  assert.deepEqual(await first.client.list(),[]);
  phase='owner-create';
  const created=await first.client.create(values);
  phase='populated-read-only-rest';
  assert.deepEqual(await second.client.list(),[created]);
  console.log('PASS normalized cross-device populated alert list');
  phase='populated-read-only-rest-raw-owner';
  const populated=await request(a,path({id:'eq.'+created.id}));
  // The public client intentionally strips user_id after verifying ownership.
  // Direct REST must still return the exact owner and all expected fields.
  assert.deepEqual(populated,[{...created,user_id:a.id}]);
  console.log('PASS populated owner REST GET under read-only transaction');
  phase='owner-and-cross-device';
  assert.deepEqual(await other.client.list(),[]);
  const unrelated=await other.client.create(values);
  await first.client.list();
  const resumed=await second.client.update(created.id,{...values,paused:false},true);
  assert.equal(resumed.paused,false);
  await assert.rejects(()=>first.client.update(created.id,{...values,frequency:'weekly'},true),/not confirmed/);
  await assert.rejects(()=>first.client.remove(created.id,true),/Refresh/);
  assert.deepEqual(await first.client.list(),[resumed]);
  phase='notification-eligibility-review';
  const notificationSQL=readFileSync(new URL('../database/review/candidate-alert-notification-eligibility.sql',import.meta.url),'utf8');
  const notificationGuard="if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then\n  raise exception 'Notification eligibility requires disposable fixture';\n end if;";
  assert.equal(notificationSQL.split(notificationGuard).length,2);
  // All consent DDL, fixture changes and assertions are rolled back together.
  // Verified fixture JWTs are used only by the trusted postgres harness.
  const companyId=randomUUID(),jobId=randomUUID(),closedJobId=randomUUID(),expiredJobId=randomUUID(),unverifiedCompanyId=randomUUID(),unverifiedJobId=randomUUID();
  // Verify provider identity before deriving the minimal trusted fixture context.
  for(const identity of [a,b,employer]){
   const verified=await adapter.getUser(identity.token);
   assert.equal(verified.id,identity.id);assert.equal(verified.is_anonymous,false);
  }
  const checkpoint=label=>'\\echo NOTICE_CHECKPOINT '+label+'\n';
  const claimSQL=identity=>{
   const claims=JSON.parse(Buffer.from(identity.token.split('.')[1],'base64url'));
   assert.equal(claims.sub,identity.id);assert.match(claims.session_id,uuid);
   assert.equal(claims.role,'authenticated');assert.equal(claims.is_anonymous,false);
   assert.ok(Number.isSafeInteger(claims.iat)&&Number.isSafeInteger(claims.exp));
   return checkpoint('JWT_CONTEXT')+"SELECT set_config('request.jwt.claims','"+JSON.stringify({sub:identity.id,session_id:claims.session_id,role:'authenticated',is_anonymous:false,iat:claims.iat,exp:claims.exp})+"',true);\nSELECT set_config('request.jwt.claim.sub','"+identity.id+"',true);\n";
  };
  const decision="private.review_candidate_alert_eligibility('"+created.id+"'::uuid,'"+jobId+"'::uuid)";
  const deny=decision+" IS DISTINCT FROM '{\"status\":\"ineligible\",\"deliveryAuthorized\":false}'::jsonb";
  const eligible=decision+" IS DISTINCT FROM '{\"status\":\"eligible_for_review\",\"kind\":\"candidate_job_alert\",\"locale\":\"en\",\"frequency\":\"daily\",\"deliveryAuthorized\":false}'::jsonb";
  const assertSQL=(condition,label)=>checkpoint(label.toUpperCase().replace(/[^A-Z0-9]+/g,'_').slice(0,48))+"DO $notice_test$ BEGIN IF "+condition+" THEN RAISE EXCEPTION '"+label+"'; END IF; END $notice_test$;\n";
  const owner="'"+a.id+"'::uuid",job="'"+jobId+"'::uuid",company="'"+companyId+"'::uuid";
  const pref="public.notification_preferences WHERE user_id="+owner;
  const alert="public.candidate_job_alerts WHERE user_id="+owner+" AND id='"+created.id+"'::uuid";
  let sql=checkpoint('INSTALL_REVIEW_SQL')+notificationSQL.replace(notificationGuard,guard).replace(/commit;\s*$/i,'');
  sql+=assertSQL("has_function_privilege('authenticated','private.review_candidate_alert_eligibility(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','private.review_set_candidate_alert_consent(boolean,text,boolean,uuid)','EXECUTE') OR has_table_privilege('service_role','private.candidate_alert_notification_consent','SELECT') OR has_table_privilege('authenticated','private.candidate_alert_consent_revision','SELECT') OR has_function_privilege('authenticated','private.review_candidate_alert_consent_revision()','EXECUTE') OR has_function_privilege('service_role','private.review_set_candidate_alert_consent(boolean,text,boolean,uuid)','EXECUTE')",'Unexpected notification review ACL');
  sql+=checkpoint('COMPANY_FIXTURE')+"INSERT INTO public.companies(id,owner_id,name,verification_status) VALUES("+company+",'"+employer.id+"'::uuid,'Synthetic notification company','verified');\n";
  sql+=checkpoint('VACANCY_FIXTURE')+"INSERT INTO public.jobs(id,company_id,created_by,title,description,status,location,industry,expires_at) VALUES("+job+","+company+",'"+employer.id+"'::uuid,'វិស្វករ Engineer','Synthetic notification job','approved','Phnom Penh','Construction',clock_timestamp()+interval '1 day');\n";
  // Seed distinct immutable negative vacancy states before applying any JWT
  // context. This is disposable fixture setup, not a moderation operation.
  const closedJob="'"+closedJobId+"'::uuid",expiredJob="'"+expiredJobId+"'::uuid",unverifiedCompany="'"+unverifiedCompanyId+"'::uuid",unverifiedJob="'"+unverifiedJobId+"'::uuid";
  sql+=checkpoint('NEGATIVE_COMPANY_FIXTURE')+"INSERT INTO public.companies(id,owner_id,name,verification_status) VALUES("+unverifiedCompany+",'"+employer.id+"'::uuid,'Synthetic unverified notification company','unverified');\n";
  const seedVacancy=(id,companyRef,status,expiry)=>"INSERT INTO public.jobs(id,company_id,created_by,title,description,status,location,industry,expires_at) VALUES("+id+","+companyRef+",'"+employer.id+"'::uuid,'វិស្វករ Engineer','Synthetic notification job','"+status+"','Phnom Penh','Construction',"+expiry+");\n";
  sql+=checkpoint('NEGATIVE_VACANCY_FIXTURES')+seedVacancy(closedJob,company,'closed',"clock_timestamp()+interval '1 day'")+seedVacancy(expiredJob,company,'approved',"clock_timestamp()-interval '1 day'")+seedVacancy(unverifiedJob,unverifiedCompany,'approved',"clock_timestamp()+interval '1 day'");
  sql+=checkpoint('PREFERENCE_FIXTURE')+"INSERT INTO public.notification_preferences(user_id,in_app_enabled) VALUES("+owner+",true) ON CONFLICT(user_id) DO UPDATE SET in_app_enabled=true;\n";
  sql+=claimSQL(a)+assertSQL('auth.uid() IS DISTINCT FROM '+owner,'Trusted owner context mismatch')+assertSQL('private.candidate_alert_lock_active_session() IS DISTINCT FROM true','Active candidate gate rejected')+assertSQL(deny,'Default preference is not explicit consent');
  sql+=assertSQL("private.review_set_candidate_alert_consent(true,'en',false,private.review_candidate_alert_consent_revision()) IS DISTINCT FROM false",'Unconfirmed consent accepted');
  sql+=assertSQL("private.review_set_candidate_alert_consent(true,'en',true,private.review_candidate_alert_consent_revision()) IS DISTINCT FROM true",'Explicit consent rejected');
  sql+=assertSQL(eligible,'Eligible owner rejected');
  const savedRevision="nullif(current_setting('pkaa.review_revision',true),'')::uuid";
  const saveRevision="SELECT set_config('pkaa.review_revision',private.review_candidate_alert_consent_revision()::text,true);\n";
  sql+=saveRevision+assertSQL(savedRevision+" IS NULL",'Missing active confirmation revision');
  sql+=assertSQL("private.review_set_candidate_alert_consent(true,'en',true,"+savedRevision+") IS DISTINCT FROM true",'Current revision rejected');
  sql+=assertSQL("private.review_set_candidate_alert_consent(false,'en',true,"+savedRevision+") IS DISTINCT FROM false",'Consumed revision replay accepted');
  sql+=assertSQL(eligible,'Replay changed valid consent');
  sql+=saveRevision;

  // Keep the positive consent sequence under one verified candidate identity.
  // Cross-identity negative cases run in rollback-isolated savepoints below.
  sql+="UPDATE public.notification_preferences SET in_app_enabled=false WHERE user_id="+owner+";\n"+assertSQL(deny,'Opt-out ignored');
  sql+=assertSQL("EXISTS(SELECT 1 FROM private.candidate_alert_notification_consent WHERE user_id="+owner+")",'Opt-out consent row retained');
  sql+=assertSQL("private.review_candidate_alert_consent_revision() IS NOT NULL",'Disabled preference issued revision');
  sql+=assertSQL("private.review_set_candidate_alert_consent(true,'en',true,"+savedRevision+") IS DISTINCT FROM false",'Disabled preference accepted stale consent');
  sql+="UPDATE public.notification_preferences SET in_app_enabled=true WHERE user_id="+owner+";\n"+assertSQL(deny,'Opt-in silently restored consent');
  sql+=assertSQL("NOT EXISTS(SELECT 1 FROM "+pref+" AND in_app_enabled)",'Reenabled preference missing');
  sql+=assertSQL("private.review_set_candidate_alert_consent(true,'en',true,"+savedRevision+") IS DISTINCT FROM false",'Opt-out revision survived reenable');
  sql+=assertSQL("private.review_candidate_alert_consent_revision() IS NOT DISTINCT FROM "+savedRevision,'Recreated revision reused stale token');
  sql+=assertSQL(deny,'Stale consent changed eligibility');
  sql+=assertSQL("auth.uid() IS DISTINCT FROM "+owner,'Reconfirmation owner mismatch');
  sql+=assertSQL("private.candidate_alert_lock_active_session() IS DISTINCT FROM true",'Reconfirmation session rejected');
  sql+=assertSQL("private.review_set_candidate_alert_consent(true,'en',true,private.review_candidate_alert_consent_revision()) IS DISTINCT FROM true",'Reconfirmation rejected');
  sql+=assertSQL(eligible,'Reconfirmed owner not eligible');
  // Install review-only admission inside the existing rollback fixture.
  const reservationSQL=readFileSync(new URL('../database/review/candidate-alert-notification-reservation.sql',import.meta.url),'utf8');
  const reservationGuard="if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then\n  raise exception 'Candidate reservation requires disposable fixture';\n end if;";
  assert.equal(reservationSQL.split(reservationGuard).length,2);
  sql+=checkpoint('INSTALL_RESERVATION_REVIEW')+reservationSQL.replace(reservationGuard,guard).replace(/^begin;$/mi,'').replace(/commit;\s*$/i,'');
  const reservation="private.review_reserve_candidate_alert('"+created.id+"'::uuid,"+job+","+savedRevision+")";
  const rejected="'{\"status\":\"not_reserved\",\"deliveryAuthorized\":false}'::jsonb";
  const admitted="'{\"status\":\"reserved_for_review\",\"deliveryAuthorized\":false}'::jsonb";
  const reservationRows="(SELECT count(*) FROM private.candidate_alert_review_reservations)";
  sql+=assertSQL("NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='private' AND c.relname='candidate_alert_review_reservations' AND c.relrowsecurity AND c.relforcerowsecurity)",'Reservation RLS required');
  sql+=assertSQL("NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='private' AND c.relname='candidate_alert_review_rate_limits' AND c.relrowsecurity AND c.relforcerowsecurity)",'Admission RLS required');
  for(const role of ['anon','authenticated','service_role']){
   sql+=assertSQL("has_function_privilege('"+role+"','private.review_admit_candidate_alert()','EXECUTE') OR has_table_privilege('"+role+"','private.candidate_alert_review_rate_limits','SELECT,INSERT,UPDATE,DELETE')",'Admission ACL denied '+role);
   sql+=assertSQL("has_function_privilege('"+role+"','private.review_reserve_candidate_alert(uuid,uuid,uuid)','EXECUTE') OR has_table_privilege('"+role+"','private.candidate_alert_review_reservations','SELECT,INSERT,UPDATE,DELETE')",'Reservation ACL denied '+role);
  }
  sql+=assertSQL(reservation+" IS DISTINCT FROM "+rejected,'Stale revision reserved');
  sql+=saveRevision;
  sql+=assertSQL(reservationRows+"<>0",'Unexpected initial reservation');
  sql+="SAVEPOINT reservation_rollback;\n"+assertSQL(reservation+" IS DISTINCT FROM "+admitted,'Valid reservation rejected')+assertSQL(reservationRows+"<>1",'Reservation missing')+"ROLLBACK TO SAVEPOINT reservation_rollback; RELEASE SAVEPOINT reservation_rollback;\n"+assertSQL(reservationRows+"<>0",'Reservation rollback leaked');
  sql+=assertSQL(reservation+" IS DISTINCT FROM "+admitted,'Reservation retry after rollback rejected');
  sql+=assertSQL(reservation+" IS DISTINCT FROM "+rejected,'Duplicate reservation admitted');
  const secondAlert=randomUUID();
  sql+="INSERT INTO public.candidate_job_alerts(user_id,id,keyword,industry,location,frequency,paused) VALUES("+owner+",'"+secondAlert+"'::uuid,'Engineer','Construction','Phnom Penh','weekly',false);\n";
  sql+=assertSQL("private.review_candidate_alert_eligibility('"+secondAlert+"'::uuid,"+job+")->>'status' IS DISTINCT FROM 'eligible_for_review'",'Second alert positive control rejected');
  sql+=assertSQL("private.review_reserve_candidate_alert('"+secondAlert+"'::uuid,"+job+","+savedRevision+") IS DISTINCT FROM "+rejected,'Duplicate vacancy admitted across alerts');
  sql+=assertSQL(reservationRows+"<>1 OR NOT EXISTS(SELECT 1 FROM private.candidate_alert_review_reservations WHERE user_id="+owner+" AND job_id="+job+")",'Reservation identity or uniqueness mismatch');
  for(const negative of [expiredJob,closedJob,unverifiedJob])sql+=assertSQL(reservation.replace(job,negative)+" IS DISTINCT FROM "+rejected,'Ineligible vacancy reserved');
  sql+="SAVEPOINT reservation_optout;\nUPDATE public.notification_preferences SET in_app_enabled=false WHERE user_id="+owner+";\n"+assertSQL(reservation+" IS DISTINCT FROM "+rejected,'Opted out reservation admitted')+assertSQL(reservationRows+"<>1",'Optout erased duplicate boundary')+"ROLLBACK TO SAVEPOINT reservation_optout; RELEASE SAVEPOINT reservation_optout;\n";
  sql+="SAVEPOINT reservation_foreign;\n"+claimSQL(b)+assertSQL(reservation+" IS DISTINCT FROM "+rejected,'Foreign reservation admitted')+"ROLLBACK TO SAVEPOINT reservation_foreign; RELEASE SAVEPOINT reservation_foreign;\n";
  sql+="SAVEPOINT reservation_employer;\n"+claimSQL(employer)+assertSQL(reservation+" IS DISTINCT FROM "+rejected,'Employer reservation admitted')+"ROLLBACK TO SAVEPOINT reservation_employer; RELEASE SAVEPOINT reservation_employer;\n";
  sql+=assertSQL(reservationRows+"<>1",'Unauthorized reservation changed state');
  sql+="SAVEPOINT foreign_notice;\n"+claimSQL(b)+assertSQL("auth.uid() IS DISTINCT FROM '"+b.id+"'::uuid",'Foreign context mismatch')+assertSQL("private.candidate_alert_lock_active_session() IS DISTINCT FROM true",'Foreign active session rejected')+assertSQL(deny,'Foreign alert eligible')+"ROLLBACK TO SAVEPOINT foreign_notice; RELEASE SAVEPOINT foreign_notice;\n";
  sql+="SAVEPOINT employer_notice;\n"+claimSQL(employer)+assertSQL("auth.uid() IS DISTINCT FROM '"+employer.id+"'::uuid",'Employer context mismatch')+assertSQL("private.candidate_alert_lock_active_session() IS DISTINCT FROM false",'Employer gate unexpectedly allowed')+assertSQL(deny,'Employer eligible')+"ROLLBACK TO SAVEPOINT employer_notice; RELEASE SAVEPOINT employer_notice;\n";
  sql+=assertSQL("auth.uid() IS DISTINCT FROM "+owner,'Restored owner context mismatch')+assertSQL(eligible,'Owner eligibility lost after negative cases');
  // Check the row state independently from the advisory result. No candidate
  // is given authority to close/reapprove a vacancy or verify a company.
  const deniedFor=id=>deny.replace(job,id);
  sql+=assertSQL("NOT EXISTS(SELECT 1 FROM public.jobs WHERE id="+expiredJob+" AND status='approved' AND expires_at<=clock_timestamp())",'Expired fixture state mismatch');
  sql+=assertSQL(deniedFor(expiredJob),'Expired vacancy eligible');
  sql+=assertSQL(eligible,'Valid expiry restoration rejected');
  sql+=assertSQL("NOT EXISTS(SELECT 1 FROM public.jobs WHERE id="+closedJob+" AND status='closed')",'Closed fixture state mismatch');
  sql+=assertSQL(deniedFor(closedJob),'Closed vacancy eligible');
  sql+=assertSQL(eligible,'Approved vacancy positive control rejected');
  sql+=assertSQL("NOT EXISTS(SELECT 1 FROM public.jobs j JOIN public.companies c ON c.id=j.company_id WHERE j.id="+unverifiedJob+" AND j.status='approved' AND c.verification_status='unverified')",'Unverified fixture state mismatch');
  sql+=assertSQL(deniedFor(unverifiedJob),'Unverified company eligible');
  sql+=assertSQL(eligible,'Verified company positive control rejected');
  sql+="UPDATE public.candidate_job_alerts SET paused=true WHERE user_id="+owner+" AND id='"+created.id+"'::uuid;\n"+assertSQL(deny,'Paused alert eligible')+assertSQL(reservation+" IS DISTINCT FROM "+rejected,'Paused candidate reserved');
  sql+="UPDATE public.candidate_job_alerts SET paused=false WHERE user_id="+owner+" AND id='"+created.id+"'::uuid;\n"+assertSQL(eligible,'Resumed alert not eligible');
  sql+="INSERT INTO private.account_access_state(user_id,suspended) VALUES("+owner+",true);\n"+assertSQL(deny,'Suspended candidate eligible')+assertSQL(reservation+" IS DISTINCT FROM "+rejected,'Suspended candidate reserved');
  sql+=assertSQL("private.review_set_candidate_alert_consent(true,'en',true,private.review_candidate_alert_consent_revision()) IS DISTINCT FROM false",'Suspended consent accepted');
  sql+=checkpoint('ROLLBACK_CLEANUP')+"ROLLBACK;\n"+check("IF to_regclass('private.candidate_alert_review_rate_limits') IS NOT NULL OR to_regprocedure('private.review_admit_candidate_alert()') IS NOT NULL OR to_regclass('private.candidate_alert_review_reservations') IS NOT NULL OR to_regprocedure('private.review_reserve_candidate_alert(uuid,uuid,uuid)') IS NOT NULL OR to_regclass('private.candidate_alert_notification_consent') IS NOT NULL OR to_regclass('private.candidate_alert_consent_revision') IS NOT NULL OR to_regprocedure('private.review_candidate_alert_consent_revision()') IS NOT NULL OR to_regprocedure('private.review_candidate_alert_eligibility(uuid,uuid)') IS NOT NULL OR to_regprocedure('private.review_set_candidate_alert_consent(boolean,text,boolean,uuid)') IS NOT NULL OR to_regprocedure('private.review_clear_candidate_alert_consent()') IS NOT NULL OR EXISTS(SELECT 1 FROM public.jobs WHERE id IN("+[job,closedJob,expiredJob,unverifiedJob].join(",")+")) OR EXISTS(SELECT 1 FROM public.companies WHERE id IN("+[company,unverifiedCompany].join(",")+")) THEN RAISE EXCEPTION 'Notification fixture cleanup failed'; END IF;");
  runSql(sql);
  console.log('PASS private notification review: explicit consent, opt-out, reconfirmation, owner and role isolation, vacancy restrictions, paused and suspended denial, rollback cleanup');
  console.log('PASS durable candidate reservation review: ACL, RLS, revision binding, unique vacancy admission across alerts, invalid vacancy denial, role and owner denial, optout, suspension, rollback and schema cleanup');
  phase='notification-consent-physical-races';
  // Real independent PostgreSQL sessions. Install the exact review-only SQL
  // temporarily in the marker-guarded disposable stack, never a hosted DB.
  const raceActor="'"+b.id+"'::uuid";
  const raceScope="user_id="+raceActor;
  const raceGuard=check(syntheticB);
  const raceArgs=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate'];
  const raceQuery=source=>{
   try{return execFileSync('docker',raceArgs,{input:raceGuard+source,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:8000}).trim();}
   catch{throw Error('Consent race database check failed');}
  };
  // Preserve every column of the designated synthetic preference row.
  const preferenceBackup=raceQuery("SELECT coalesce((SELECT row_to_json(n)::text FROM public.notification_preferences n WHERE "+raceScope+"),'null');");
  assert.ok(preferenceBackup==='null'||JSON.parse(preferenceBackup).user_id===b.id);
  const raceBegin=tag=>"BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='12s'; SET LOCAL statement_timeout='16s'; SET LOCAL application_name='"+tag+"'; "+raceGuard;
  const raceContext=claimSQL(b);
  const revisionQuery="SELECT 'REVISION='||private.review_candidate_alert_consent_revision();";
  const currentRevision=()=>{
   const output=raceQuery(raceBegin('pkaa-consent-revision')+raceContext+revisionQuery+'COMMIT;');
   const revision=output.match(/^REVISION=([0-9a-f-]{36})$/m)?.[1];assert.match(revision??'',uuid);return revision;
  };
  const consentCall=(revision,granted=true)=>"SELECT 'CONSENT='||private.review_set_candidate_alert_consent("+granted+",'en',true,'"+revision+"'::uuid)::text;";
  const optOut="WITH changed AS (UPDATE public.notification_preferences SET in_app_enabled=false WHERE "+raceScope+" RETURNING user_id) SELECT 'OPTOUT='||count(*) FROM changed;";
  const enablePreference=()=>raceQuery("INSERT INTO public.notification_preferences(user_id,in_app_enabled) VALUES("+raceActor+",true) ON CONFLICT(user_id) DO UPDATE SET in_app_enabled=true;");
  const consentCount=()=>raceQuery("SELECT count(*) FROM private.candidate_alert_notification_consent WHERE "+raceScope+" AND granted;");
  const revisionCount=()=>raceQuery("SELECT count(*) FROM private.candidate_alert_consent_revision WHERE "+raceScope+";");
  const preferenceState=()=>raceQuery("SELECT in_app_enabled FROM public.notification_preferences WHERE "+raceScope+";");
  function raceConnection(){
   const child=spawn('docker',raceArgs,{env:dockerEnv,stdio:['pipe','pipe','pipe']});
   let out='',err='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
   child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);child.stdin.on('error',()=>{});
   const done=new Promise(resolve=>{child.once('error',()=>resolve({code:-1,out:'',state:'UNKNOWN'}));child.once('close',code=>resolve({code,out,state:err.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5})(?:\s|$)/)?.[1]??'UNKNOWN'}));});
   return {child,done,out:()=>out,send:v=>child.stdin.write(v+'\n'),end:v=>child.stdin.end(v+'\n')};
  }
  const raceUntil=async(fn,label)=>{for(let n=0;n<90;n++){if(fn())return;await delay(80);}throw Error(label);};
  let raceInstalled=false;
  try{
   runSql(notificationSQL.replace(notificationGuard,guard));
   raceInstalled=true;
   for(const order of ['optout-first','consent-first','competing-confirmations']){
    enablePreference();
    const revision=currentRevision();
    const tag='pkaa-consent-'+randomUUID(),first=raceConnection(),second=raceConnection();
    const firstOptOut=order==='optout-first',secondOptOut=order==='consent-first';
    try{
     first.send(raceBegin(tag+'-a')+raceContext+(firstOptOut?optOut:consentCall(revision))+"SELECT 'FIRST_HELD';");
     await raceUntil(()=>first.out().includes('FIRST_HELD'),'Consent first connection barrier unavailable');
     assert.ok(first.out().includes(firstOptOut?'OPTOUT=1':'CONSENT=true'));
     second.end(raceBegin(tag+'-b')+raceContext+(secondOptOut?optOut:consentCall(revision,order!=='competing-confirmations'))+'COMMIT;');
     await raceUntil(()=>raceQuery("SELECT count(*) FROM pg_stat_activity w WHERE w.application_name='"+tag+"-b' AND w.wait_event_type='Lock' AND EXISTS(SELECT 1 FROM pg_stat_activity h WHERE h.application_name='"+tag+"-a' AND h.pid=ANY(pg_blocking_pids(w.pid)));")==='1','Consent physical lock contention unavailable');
     first.end('COMMIT;');
     const resultA=await first.done,resultB=await second.done;
     if(resultA.code!==0||resultB.code!==0){console.error('Consent race SQLSTATE='+resultA.state+','+resultB.state);throw Error('Consent race transaction failed');}
     assert.ok(resultB.out.includes(secondOptOut?'OPTOUT=1':'CONSENT=false'));
     if(order==='competing-confirmations'){
      assert.equal(preferenceState(),'t');assert.equal(consentCount(),'1');assert.equal(revisionCount(),'1');
     }else{
      assert.equal(preferenceState(),'f');assert.equal(consentCount(),'0');assert.equal(revisionCount(),'0');
      enablePreference();
      assert.ok(raceQuery(raceBegin(tag+'-stale')+raceContext+consentCall(revision)+'COMMIT;').includes('CONSENT=false'));
      assert.equal(consentCount(),'0');
     }
     console.log('PASS private consent physical contention: '+order);
    }finally{
     first.child.kill();second.child.kill();await Promise.allSettled([first.done,second.done]);
    }
   }
   phase='credential-bound-real-consent';
   await verifyRealCandidateConsent({env,container,a,b,employer,enablePreference,disablePreference:()=>raceQuery(optOut),
    snapshot:()=>raceQuery("SELECT json_build_array((SELECT coalesce(json_agg(row_to_json(c) ORDER BY c.user_id),'[]'::json) FROM private.candidate_alert_notification_consent c),(SELECT coalesce(json_agg(row_to_json(r) ORDER BY r.user_id),'[]'::json) FROM private.candidate_alert_consent_revision r))::text;")});
   phase='durable-reservation-physical-races';
   // Use the already verified storage-other candidate and new, exact synthetic
   // vacancies. Keep existing alert rows and preference restoration unchanged.
   const reservationCompany=randomUUID(),reservationAlert=randomUUID(),alternateAlert=randomUUID();
   const reservationJobs=Array.from({length:6},()=>randomUUID());
   const qid=id=>{assert.match(id,uuid);return "'"+id+"'::uuid";};
   const jobSet=reservationJobs.map(qid).join(',');
   const alertSet=[reservationAlert,alternateAlert].map(qid).join(',');
   const reservationTable='private.candidate_alert_review_reservations';
   const reservationFixtureGuard=check(syntheticB+"PERFORM 1 FROM auth.users WHERE id="+qid(employer.id)+" AND email ~ '^pkaajobs-admin-test-employer-[0-9a-f-]{36}@example[.]invalid$' AND is_anonymous=false; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic reservation employer unavailable'; END IF;");
   const noticeBaseline=raceQuery("SELECT count(*) FROM public.notifications WHERE "+raceScope+";");
   const reservationCount=id=>raceQuery("SELECT count(*) FROM "+reservationTable+" WHERE "+raceScope+" AND job_id="+qid(id)+";");
   const reservationSnapshot=id=>raceQuery("SELECT coalesce((SELECT row_to_json(r)::text FROM "+reservationTable+" r WHERE "+raceScope+" AND job_id="+qid(id)+"),'null');");
   const reserve=(id,revision,alertId=reservationAlert)=>"SELECT 'RESERVED='||(private.review_reserve_candidate_alert("+qid(alertId)+","+qid(id)+","+qid(revision)+")->>'status');";
   const reconfirm=()=>{
    enablePreference();
    assert.ok(raceQuery(raceBegin('pkaa-reservation-confirm')+raceContext+consentCall(currentRevision())+'COMMIT;').includes('CONSENT=true'));
    return currentRevision();
   };
   const invokeReservation=(id,revision,alertId)=>raceQuery(raceBegin('pkaa-reservation-replay')+raceContext+reserve(id,revision,alertId)+'COMMIT;');
   let reservationInstalled=false;
   try{
    const companyRef=qid(reservationCompany);
    const installReservation=reservationSQL.replace(reservationGuard,guard).replace(/commit;\s*$/i,'');
    let seed=reservationFixtureGuard+"INSERT INTO public.companies(id,owner_id,name,verification_status) VALUES("+companyRef+","+qid(employer.id)+",'Synthetic reservation race company','verified');\n";
    for(const id of reservationJobs)seed+=seedVacancy(qid(id),companyRef,'approved',"clock_timestamp()+interval '1 day'");
    seed+=raceContext;
    for(const [id,frequency] of [[reservationAlert,'weekly'],[alternateAlert,'instant']]){
     seed+="INSERT INTO public.candidate_job_alerts(user_id,id,keyword,industry,location,frequency,paused) VALUES("+raceActor+","+qid(id)+",'Engineer','Construction','Phnom Penh','"+frequency+"',false);\n";
    }
    runSql(installReservation+seed+'COMMIT;');
    reservationInstalled=true;
    for(const [index,order] of ['duplicate-commit','duplicate-rollback','optout-first','reservation-first'].entries()){
     const id=reservationJobs[index],revision=reconfirm();
     const tag='pkaa-reserve-'+randomUUID(),first=raceConnection(),second=raceConnection();
     const firstOptOut=order==='optout-first',secondOptOut=order==='reservation-first';
     try{
      assert.equal(reservationCount(id),'0');
      first.send(raceBegin(tag+'-a')+raceContext+(firstOptOut?optOut:reserve(id,revision))+"SELECT 'FIRST_HELD';");
      await raceUntil(()=>first.out().includes('FIRST_HELD'),'Reservation first connection barrier unavailable');
      assert.ok(first.out().includes(firstOptOut?'OPTOUT=1':'RESERVED=reserved_for_review'),'First reservation operation rejected');
      // Outside transactions must not see an uncommitted admission.
      assert.equal(reservationCount(id),'0');
      second.end(raceBegin(tag+'-b')+raceContext+(secondOptOut?optOut:reserve(id,revision,alternateAlert))+'COMMIT;');
      await raceUntil(()=>raceQuery("SELECT count(*) FROM pg_stat_activity w WHERE w.application_name='"+tag+"-b' AND w.wait_event_type='Lock' AND EXISTS(SELECT 1 FROM pg_stat_activity h WHERE h.application_name='"+tag+"-a' AND h.pid=ANY(pg_blocking_pids(w.pid)));")==='1','Reservation physical lock contention unavailable');
      first.end(order==='duplicate-rollback'?'ROLLBACK;':'COMMIT;');
      const resultA=await first.done,resultB=await second.done;
      if(resultA.code!==0||resultB.code!==0){console.error('Reservation race SQLSTATE='+resultA.state+','+resultB.state);throw Error('Reservation physical transaction failed');}
      const expected=secondOptOut?'OPTOUT=1':order==='duplicate-rollback'?'RESERVED=reserved_for_review':'RESERVED=not_reserved';
      assert.ok(resultB.out.includes(expected),'Unexpected competing reservation result');
      if(firstOptOut){
       assert.equal(reservationCount(id),'0');
       assert.equal(preferenceState(),'f');
       assert.equal(consentCount(),'0');
       const fresh=reconfirm();
       assert.ok(invokeReservation(id,revision).includes('RESERVED=not_reserved'));
       assert.ok(invokeReservation(id,fresh).includes('RESERVED=reserved_for_review'));
      }else{
       assert.equal(reservationCount(id),'1');
       if(secondOptOut){assert.equal(preferenceState(),'f');assert.equal(consentCount(),'0');}
      }
      const durable=reservationSnapshot(id);
      const row=JSON.parse(durable);
      assert.deepEqual(Object.keys(row).sort(),['job_id','reserved_at','user_id']);
      assert.equal(row.user_id,b.id);assert.equal(row.job_id,id);assert.ok(Number.isFinite(Date.parse(row.reserved_at)));
      // A fresh consent revision and separate session must never erase the
      // committed duplicate boundary, including after an opt-out.
      const fresh=reconfirm();
      assert.ok(invokeReservation(id,fresh,alternateAlert).includes('RESERVED=not_reserved'));
      assert.ok(reservationSnapshot(id)===durable,'Duplicate changed committed reservation');
      console.log('PASS durable reservation physical contention and persistence: '+order);
     }finally{
      first.child.kill();second.child.kill();await Promise.allSettled([first.done,second.done]);
     }
    }
    assert.equal(raceQuery("SELECT count(*) FROM "+reservationTable+" WHERE "+raceScope+" AND job_id IN ("+jobSet+");"),'4');
    assert.equal(raceQuery("SELECT count(*) FROM "+reservationTable+";"),'4');
    assert.equal(raceQuery("SELECT count(*) FROM public.notifications WHERE "+raceScope+";"),noticeBaseline,'Reservation emitted a notification');
    console.log('PASS durable reservation committed cross-session persistence, minimal row state and no notification delivery');
    phase='reservation-lifecycle-retention';
    assert.equal(raceQuery("SELECT count(*) FROM pg_constraint WHERE conrelid='"+reservationTable+"'::regclass AND contype='f' AND confdeltype='c' AND confrelid IN ('auth.users'::regclass,'public.jobs'::regclass);"),'2');
    assert.equal(raceQuery("SELECT count(*) FROM pg_index i WHERE i.indrelid='"+reservationTable+"'::regclass AND i.indisvalid AND i.indkey[0]=(SELECT attnum FROM pg_attribute WHERE attrelid=i.indrelid AND attname='job_id');"),'1');
    // Governance is draft. Preserve admission across deletion of the alert;
    // never infer time-based purge authority from age, opt-out or preference.
    const retainedId=reservationJobs[0],retainedBefore=reservationSnapshot(retainedId);
    const retainRevision=reconfirm();
    runSql(raceBegin('pkaa-reservation-alert-delete')+raceContext+"DELETE FROM public.candidate_job_alerts WHERE "+raceScope+" AND id="+qid(reservationAlert)+"; COMMIT;");
    assert.equal(raceQuery("SELECT count(*) FROM public.candidate_job_alerts WHERE "+raceScope+" AND id="+qid(reservationAlert)+";"),'0');
    assert.ok(invokeReservation(retainedId,retainRevision,alternateAlert).includes('RESERVED=not_reserved'));
    assert.equal(reservationSnapshot(retainedId),retainedBefore);
    console.log('PASS alert deletion preserves committed duplicate boundary');
    // Race a real parent DELETE against a fresh reservation in each order.
    for(const [index,order] of ['vacancy-delete-first','reservation-before-vacancy-delete'].entries()){
     const id=reservationJobs[index+4],revision=reconfirm(),tag='pkaa-reservation-delete-'+randomUUID();
     const first=raceConnection(),second=raceConnection(),deleteFirst=index===0;
     const erase="WITH changed AS (DELETE FROM public.jobs WHERE id="+qid(id)+" AND company_id="+companyRef+" AND created_by="+qid(employer.id)+" AND description='Synthetic notification job' RETURNING id) SELECT 'DELETED='||count(*) FROM changed;";
     const firstOperation=deleteFirst?erase:raceContext+reserve(id,revision,alternateAlert);
     const secondOperation=deleteFirst?raceContext+reserve(id,revision,alternateAlert):erase;
     try{
      assert.equal(reservationCount(id),'0');
      first.send(raceBegin(tag+'-a')+reservationFixtureGuard+firstOperation+"SELECT 'FIRST_HELD';");
      await raceUntil(()=>first.out().includes('FIRST_HELD'),'Reservation deletion first barrier unavailable');
      assert.ok(first.out().includes(deleteFirst?'DELETED=1':'RESERVED=reserved_for_review'));
      assert.equal(reservationCount(id),'0');
      second.end(raceBegin(tag+'-b')+reservationFixtureGuard+secondOperation+'COMMIT;');
      await raceUntil(()=>raceQuery("SELECT count(*) FROM pg_stat_activity w WHERE w.application_name='"+tag+"-b' AND w.wait_event_type='Lock' AND EXISTS(SELECT 1 FROM pg_stat_activity h WHERE h.application_name='"+tag+"-a' AND h.pid=ANY(pg_blocking_pids(w.pid)));")==='1','Reservation deletion physical lock contention unavailable');
      first.end('COMMIT;');
      const resultA=await first.done,resultB=await second.done;
      if(resultA.code!==0||resultB.code!==0){console.error('Reservation deletion SQLSTATE='+resultA.state+','+resultB.state);throw Error('Reservation deletion race failed');}
      assert.ok(resultB.out.includes(deleteFirst?'RESERVED=not_reserved':'DELETED=1'));
      assert.equal(raceQuery("SELECT count(*) FROM public.jobs WHERE id="+qid(id)+";"),'0');
      assert.equal(reservationCount(id),'0');
      assert.ok(invokeReservation(id,revision,alternateAlert).includes('RESERVED=not_reserved'));
      assert.equal(reservationSnapshot(retainedId),retainedBefore);
      console.log('PASS reservation physical vacancy lifecycle: '+order);
     }finally{
      first.child.kill();second.child.kill();await Promise.allSettled([first.done,second.done]);
     }
    }
    // Use a dedicated provider-created identity, not either shared fixture.
    const deletionEmail='pkaajobs-storage-test-storage-other-'+randomUUID()+'@example.invalid';
    // Match the established local Auth fixture password format (47 ASCII bytes).
    const deletionPassword=randomBytes(32).toString('base64url')+'Aa1!';
    assert.ok(Buffer.byteLength(deletionPassword,'utf8')>=32&&Buffer.byteLength(deletionPassword,'utf8')<=72,'Deletion fixture password length invalid');
    let deletionTarget=null;
    try{
     phase='reservation-account-create';
     const user=await adapter.createUser({email:deletionEmail,password:deletionPassword,email_confirm:true});
     assert.match(user.id,uuid);assert.equal(user.email,deletionEmail);
     assert.ok(![a.id,b.id,employer.id].includes(user.id));deletionTarget=user.id;
     phase='reservation-account-role';
     await adapter.assignRole(deletionTarget,'candidate',deletionEmail);
     phase='reservation-account-session';
     const token=(await adapter.signIn({email:deletionEmail,password:deletionPassword})).access_token;
     const identity=await adapter.getUser(token);
     assert.equal(identity.id,deletionTarget);assert.equal(identity.email,deletionEmail);assert.equal(identity.is_anonymous,false);
     assert.deepEqual(await adapter.readRoles(deletionTarget,token),['candidate']);
     const target=qid(deletionTarget),targetAlert=randomUUID(),targetAlternateAlert=randomUUID();
     const targetScope="user_id="+target;
     const targetGuard=check("IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id="+target+" AND email='"+deletionEmail+"' AND NOT is_anonymous) THEN RAISE EXCEPTION 'Unexpected reservation deletion fixture'; END IF;");
     const targetContext=claimSQL({id:deletionTarget,token});
     phase='reservation-account-seed';
     runSql(raceBegin('pkaa-reservation-account-seed')+targetGuard+targetContext+
      "INSERT INTO public.notification_preferences(user_id,in_app_enabled) VALUES("+target+",true) ON CONFLICT(user_id) DO UPDATE SET in_app_enabled=true; "+
      "INSERT INTO public.candidate_job_alerts(user_id,id,keyword,industry,location,frequency,paused) VALUES("+target+","+qid(targetAlert)+",'Engineer','Construction','Phnom Penh','weekly',false),("+target+","+qid(targetAlternateAlert)+",'Engineer','Construction','Phnom Penh','instant',false); "+
      assertSQL("private.review_set_candidate_alert_consent(true,'en',true,private.review_candidate_alert_consent_revision()) IS DISTINCT FROM true",'Deletion fixture consent rejected')+'COMMIT;');
     const targetRevision=raceQuery("SELECT revision FROM private.candidate_alert_consent_revision WHERE "+targetScope+";");assert.match(targetRevision,uuid);
     phase='reservation-admission-adapter';
     const rateTable='private.candidate_alert_review_rate_limits';
     const quotaSnapshot=()=>raceQuery("SELECT coalesce((SELECT request_count::text FROM "+rateTable+" WHERE "+targetScope+"),'0');");
     const seedQuota=(count,expired)=>{assert.ok([9,10].includes(count));runSql(raceBegin('pkaa-reservation-admission-seed')+targetGuard+"UPDATE "+rateTable+" SET request_count="+count+",window_start=clock_timestamp()"+(expired?"-interval '61 seconds'":"")+" WHERE "+targetScope+"; COMMIT;");};
     const verifyDeletedAdmission=await verifyRealCandidateAdmission({env,container,token,employerToken:employer.token,snapshot:quotaSnapshot,seed:seedQuota});
     phase='reservation-credential-adapter';
     // Only the already-provisioned synthetic peer may acquire a temporary
     // quota row. Verify its exact identity and zero baseline before testing.
     const peerScope="user_id="+qid(a.id),employerScope="user_id="+qid(employer.id);
     const peerGuard=check("IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id="+qid(a.id)+" AND email ~ '^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example[.]invalid()=>raceQuery("SELECT count(*) FROM "+reservationTable+" WHERE "+targetScope+" AND job_id="+qid(retainedId)+";")});
     assert.equal(raceQuery("SELECT count(*) FROM "+reservationTable+" WHERE "+targetScope+" AND job_id="+qid(retainedId)+";"),'1');
     phase='reservation-account-signout';
     await adapter.signOut(token);
     phase='reservation-account-delete';
     await adapter.deleteUser(deletionTarget,deletionEmail);
     deletionTarget=null;
     phase='reservation-account-cascade';
     assert.equal(raceQuery("SELECT count(*) FROM auth.users WHERE id="+target+";"),'0');
     for(const table of [reservationTable,rateTable,'public.candidate_job_alerts','private.candidate_alert_notification_consent','private.candidate_alert_consent_revision']){
      assert.equal(raceQuery("SELECT count(*) FROM "+table+" WHERE "+targetScope+";"),'0');
     }
     phase='reservation-account-stale-replay';
     assert.ok(raceQuery(raceBegin('pkaa-reservation-deleted-replay')+targetContext+reserve(retainedId,targetRevision,targetAlert)+'COMMIT;').includes('RESERVED=not_reserved'));
     await verifyDeletedReservation();
     await verifyDeletedAdmission();
     assert.equal(reservationSnapshot(retainedId),retainedBefore);
     console.log('PASS real disposable provider account deletion cascades reservation, consent and alert; stale context denied and peer retained');
    }finally{
     if(deletionTarget)await adapter.deleteUser(deletionTarget,deletionEmail);
    }
    phase='reservation-retention-final';
    assert.equal(raceQuery("SELECT count(*) FROM "+reservationTable+";"),'4');
    assert.equal(raceQuery("SELECT count(*) FROM public.notifications WHERE "+raceScope+";"),noticeBaseline);
    console.log('PASS reservation lifecycle retention boundary and exact peer isolation; no purge or delivery');
   }finally{
    if(reservationInstalled){
     // Drop only the new review schema and remove exact synthetic fixture rows.
     runSql('BEGIN;\n'+reservationFixtureGuard+
      "DO $reservation_cleanup$ BEGIN IF EXISTS(SELECT 1 FROM "+reservationTable+" WHERE user_id<>"+raceActor+" OR job_id NOT IN ("+jobSet+")) OR EXISTS(SELECT 1 FROM public.jobs WHERE id IN ("+jobSet+") AND (company_id IS DISTINCT FROM "+qid(reservationCompany)+" OR created_by IS DISTINCT FROM "+qid(employer.id)+" OR description IS DISTINCT FROM 'Synthetic notification job')) OR EXISTS(SELECT 1 FROM public.companies WHERE id="+qid(reservationCompany)+" AND (owner_id IS DISTINCT FROM "+qid(employer.id)+" OR name IS DISTINCT FROM 'Synthetic reservation race company')) THEN RAISE EXCEPTION 'Unexpected reservation cleanup scope'; END IF; END $reservation_cleanup$;\n"+
      "DO $quota_cleanup$ BEGIN IF EXISTS(SELECT 1 FROM private.candidate_alert_review_rate_limits) THEN RAISE EXCEPTION 'Unexpected quota cleanup scope'; END IF; END $quota_cleanup$; DROP FUNCTION private.review_admit_candidate_alert(); DROP TABLE private.candidate_alert_review_rate_limits; DROP FUNCTION private.review_reserve_candidate_alert(uuid,uuid,uuid); DROP TABLE "+reservationTable+"; "+
      "DELETE FROM public.jobs WHERE id IN ("+jobSet+") AND company_id="+qid(reservationCompany)+" AND created_by="+qid(employer.id)+"; "+
      "DELETE FROM public.companies WHERE id="+qid(reservationCompany)+" AND owner_id="+qid(employer.id)+" AND name='Synthetic reservation race company'; "+
      "DELETE FROM public.candidate_job_alerts WHERE "+raceScope+" AND id IN ("+alertSet+"); "+
      "COMMIT;");
     assert.equal(raceQuery("SELECT (to_regclass('private.candidate_alert_review_rate_limits') IS NULL AND to_regprocedure('private.review_admit_candidate_alert()') IS NULL AND to_regclass('"+reservationTable+"') IS NULL AND to_regprocedure('private.review_reserve_candidate_alert(uuid,uuid,uuid)') IS NULL AND NOT EXISTS(SELECT 1 FROM public.jobs WHERE id IN ("+jobSet+")) AND NOT EXISTS(SELECT 1 FROM public.companies WHERE id="+qid(reservationCompany)+") AND NOT EXISTS(SELECT 1 FROM public.candidate_job_alerts WHERE "+raceScope+" AND id IN ("+alertSet+")))::text;"),'true');
     console.log('PASS durable reservation physical fixture exact schema and row cleanup');
    }
   }
  }finally{
   if(raceInstalled){
    // Restore only the designated synthetic preference and remove only
    // the review objects created by this phase. No CASCADE or global cleanup.
    const backupLiteral="'"+preferenceBackup.replaceAll("'","''")+"'";
    runSql('BEGIN;\n'+raceGuard+
     "DROP TRIGGER review_clear_candidate_alert_consent ON public.notification_preferences; "+
     "DROP FUNCTION private.review_clear_candidate_alert_consent(); "+
     "DROP FUNCTION private.review_candidate_alert_eligibility(uuid,uuid); "+
     "DROP FUNCTION private.review_set_candidate_alert_consent(boolean,text,boolean,uuid); "+
     "DROP FUNCTION private.review_candidate_alert_consent_revision(); "+
     "DROP TABLE private.candidate_alert_notification_consent; DROP TABLE private.candidate_alert_consent_revision; "+
     "DELETE FROM public.notification_preferences WHERE "+raceScope+"; "+
     (preferenceBackup==='null'?'':"INSERT INTO public.notification_preferences SELECT (json_populate_record(NULL::public.notification_preferences,"+backupLiteral+"::json)).*; ")+
     "COMMIT;");
    assert.equal(raceQuery("SELECT coalesce((SELECT row_to_json(n)::text FROM public.notification_preferences n WHERE "+raceScope+"),'null');"),preferenceBackup);
    assert.equal(raceQuery("SELECT (to_regclass('private.candidate_alert_notification_consent') IS NULL AND to_regclass('private.candidate_alert_consent_revision') IS NULL AND to_regprocedure('private.review_candidate_alert_consent_revision()') IS NULL AND to_regprocedure('private.review_set_candidate_alert_consent(boolean,text,boolean,uuid)') IS NULL AND to_regprocedure('private.review_candidate_alert_eligibility(uuid,uuid)') IS NULL AND to_regprocedure('private.review_clear_candidate_alert_consent()') IS NULL)::text;"),'true');
    console.log('PASS private consent race exact synthetic restoration and schema cleanup');
   }
  }
  phase='denial';
  const foreign=path({user_id:'eq.'+a.id,id:'eq.'+created.id});
  assert.deepEqual(await request(b,foreign),[]);
  assert.deepEqual(await request(b,foreign,'PATCH',{paused:true},'return=representation'),[]);
  assert.deepEqual(await request(b,foreign,'DELETE',undefined,'return=representation'),[]);
  assert.equal((await response(b,path(),'POST',{id:randomUUID(),user_id:a.id,...values},'return=representation')).status,403);
  assert.deepEqual(await request(employer,path()),[]);
  assert.equal((await response(employer,path(),'POST',{id:randomUUID(),user_id:employer.id,...values},'return=representation')).status,403);
  assert.ok([401,403].includes((await response(null,path())).status),'Anonymous access not denied');
  assert.deepEqual(await first.client.list(),[resumed]);
  assert.deepEqual(await other.client.list(),[unrelated]);
  phase='quota';
  for(let n=1;n<=29;n++){
   const result=await request(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Synthetic quota '+n},'return=representation');
   assert.equal(result.length,1);
  }
  assert.equal((await first.client.list()).length,30);
  await assert.rejects(()=>first.client.create({...values,keyword:'Overflow'}),/quota/);
  const overflow=await response(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Overflow'},'return=representation');
  assert.equal(overflow.status,400);assert.equal((await overflow.json()).code,'23514');
  phase='delete-and-client-logout';
  await first.client.remove(created.id,true);
  assert.equal((await second.client.list()).length,29);
  first.logout();
  await assert.rejects(()=>first.client.list(),/unavailable/);
  assert.deepEqual(await other.client.list(),[unrelated]);
  await request(a,path({user_id:'eq.'+a.id}),'DELETE',undefined,'return=representation');
  await request(b,path({user_id:'eq.'+b.id}),'DELETE',undefined,'return=representation');
  assert.deepEqual(await second.client.list(),[]);
  assert.deepEqual(await other.client.list(),[]);
  console.log('PASS candidate cloud alerts: real provider owner CRUD, independent client synchronization, stale writes, cross-account/role/anonymous denial, quota and local logout');
  phase='real-browser-workspace';
  assert.equal(env.PK_LOCAL_BROWSER_OPT_IN,'real-disposable-browser-only');
  assert.equal(typeof lifecycle?.runCloudAlertBrowser,'function');
  const sentinel=await request(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Synthetic foreign owner alert'},'return=representation');
  assert.equal(sentinel.length,1);
  phase='strict-account-lifecycle';
  const lifecycleRow=await request(b,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Synthetic lifecycle alert'},'return=representation');
  assert.equal(lifecycleRow.length,1);
  const own=path({user_id:'eq.'+b.id,id:'eq.'+lifecycleRow[0].id});
  const blocked=async identity=>{
   assert.deepEqual(await request(identity,path()),[]);
   assert.deepEqual(await request(identity,own,'PATCH',{paused:false},'return=representation'),[]);
   assert.deepEqual(await request(identity,own,'DELETE',undefined,'return=representation'),[]);
   assert.equal((await response(identity,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Denied lifecycle insert'},'return=representation')).status,403);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  };
  assert.deepEqual(await request(b,own),lifecycleRow);
  phase='protected-administrator-missing-state';
  const administrator=fixtures.admin;
  assert.match(administrator.id,uuid);
  assert.ok(![a.id,b.id,employer.id].includes(administrator.id));
  assert.deepEqual(await adapter.readRoles(administrator.id,administrator.token),['admin']);
  const verifiedAdmin=await adapter.getUser(administrator.token);
  assert.equal(verifiedAdmin.id,administrator.id);assert.equal(verifiedAdmin.is_anonymous,false);
  // Execute the exact reviewed private database transition in the disposable
  // stack. Extract only its event table and function, not hosted policies,
  // operation orchestration, grants, or other protected entrypoints.
  const gateProposal=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
  const gateStart=gateProposal.indexOf('create table private.account_access_events (');
  const gateEnd=gateProposal.indexOf('-- Durable journal proposal.',gateStart);
  assert.ok(gateStart>=0&&gateEnd>gateStart);
  const protectedFragment=gateProposal.slice(gateStart,gateEnd);
  assert.ok(protectedFragment.includes('create function private.change_account_access_state(')&&protectedFragment.includes('from public, anon, authenticated, service_role;'));
  const protectedSignature='private.change_account_access_state(uuid,uuid,bigint,boolean,text)';
  runSql('BEGIN;\n'+check("IF to_regclass('private.account_access_events') IS NOT NULL OR to_regprocedure('"+protectedSignature+"') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing protected lifecycle schema'; END IF;")+protectedFragment+"\n"+check("IF has_function_privilege('authenticated','"+protectedSignature+"','EXECUTE') OR has_function_privilege('anon','"+protectedSignature+"','EXECUTE') OR has_function_privilege('service_role','"+protectedSignature+"','EXECUTE') THEN RAISE EXCEPTION 'Unexpected protected lifecycle execution grant'; END IF;")+"COMMIT;");
  try{
   await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:lifecycleRow[0].id,mutateB,mode:'protected-admin-missing-state',administrator});
   assert.deepEqual(await request(b,own),lifecycleRow);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  }finally{
   runSql('BEGIN;\n'+check("IF EXISTS(SELECT 1 FROM private.account_access_events) OR EXISTS(SELECT 1 FROM private.account_access_state WHERE user_id='"+b.id+"'::uuid) THEN RAISE EXCEPTION 'Protected lifecycle cleanup not confirmed'; END IF;")+"DROP FUNCTION "+protectedSignature+"; DROP TABLE private.account_access_events;\n"+check("IF to_regclass('private.account_access_events') IS NOT NULL OR to_regprocedure('"+protectedSignature+"') IS NOT NULL THEN RAISE EXCEPTION 'Protected lifecycle schema remains'; END IF;")+"COMMIT;");
   console.log('PASS disposable protected administrator lifecycle schema cleanup');
  }
  phase='protected-administrator-role-writer';
  // Apply only the fingerprint-guarded reviewed role writer in the local
  // fixture; keep existing invoker RPC, ownership and ACL unchanged.
  const roleSignature='private.change_ordinary_account_role(uuid,text,boolean,boolean,text)';
  const rpcSignature='public.admin_change_ordinary_account_role(uuid,text,boolean,boolean,text)';
  const roleReference=JSON.parse(readFileSync(new URL('../database/reference/foundation-current-functions-private.json',import.meta.url),'utf8')).functions.find(f=>f.function_name==='change_ordinary_account_role');
  assert.equal(roleReference.fingerprint,'08b5ea10bd4bc93c051307d5936aa218');
  const writerStart=gateProposal.indexOf('CREATE OR REPLACE FUNCTION private.change_ordinary_account_role(');
  const writerEnd=gateProposal.indexOf('end $function$;',writerStart)+'end $function$;'.length;
  assert.ok(writerStart>=0&&writerEnd>writerStart);
  const writer=gateProposal.slice(writerStart,writerEnd);
  assert.ok(writer.includes('if not private.account_access_allowed()')&&!writer.includes('GRANT '));
  const originalWriterCheck="IF md5(pg_get_functiondef('"+roleSignature+"'::regprocedure))<>'"+roleReference.fingerprint+"' OR md5(pg_get_functiondef('"+rpcSignature+"'::regprocedure))<>'3e63bb032e7b4c482ccf4eb8bc867270' THEN RAISE EXCEPTION 'Role writer definition drift'; END IF;";
  const aclCheck="IF NOT has_function_privilege('authenticated','"+roleSignature+"','EXECUTE') OR NOT has_function_privilege('authenticated','"+rpcSignature+"','EXECUTE') OR has_function_privilege('anon','"+roleSignature+"','EXECUTE') OR has_function_privilege('anon','"+rpcSignature+"','EXECUTE') OR has_function_privilege('service_role','"+roleSignature+"','EXECUTE') THEN RAISE EXCEPTION 'Role writer ACL drift'; END IF;";
  runSql('BEGIN;\n'+check(originalWriterCheck+aclCheck)+writer+'\n'+check(aclCheck)+'COMMIT;');
  try{
   await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:lifecycleRow[0].id,mutateB,mode:'protected-admin-role-writer',administrator,verifyRevokedRest:()=>blocked(b)});
   assert.deepEqual(await adapter.readRoles(b.id,b.token),['candidate']);
   assert.deepEqual(await request(b,own),lifecycleRow);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  }finally{
   // Restore the exact original reviewed baseline and verify the fingerprint
   // and ACL. Never leave even the disposable fixture on a changed writer.
   runSql('BEGIN;\n'+check(aclCheck)+roleReference.definition+';\n'+check(originalWriterCheck+aclCheck)+'COMMIT;');
   console.log('PASS disposable protected administrator role writer baseline restored');
  }
  phase='protected-administrator-provider-lifecycle';
  for(const mode of ['active-session','provider-revoked-first','administrator-only'])await verifyProtectedProviderLifecycle({env,container,guard,runSql,check,adapter,administrator,mode,
   verifyPeer:async()=>assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel),
   createAlert:async identity=>{
    const rows=await request(identity,path(),'POST',{id:randomUUID(),user_id:identity.id,...values,keyword:'Synthetic protected provider lifecycle'},'return=representation');
    assert.equal(rows.length,1);return rows[0];
   },
   verifyDenied:async(identity,alert)=>{
    const ownPath=path({id:'eq.'+alert.id,user_id:'eq.'+identity.id});
    for(const [method,body] of [['GET',undefined],['PATCH',{paused:false}],['DELETE',undefined]]){
     const r=await response(identity,ownPath,method,body,'return=representation');
     if(r.ok)assert.deepEqual(await r.json(),[]);
     else assert.ok([401,403].includes(r.status));
    }
    const inserted=await response(identity,path(),'POST',{id:randomUUID(),user_id:identity.id,...values},'return=representation');
    assert.ok([401,403].includes(inserted.status));
   },
   verifyFresh:async(identity,alert)=>assert.deepEqual(await request(identity,path({id:'eq.'+alert.id,user_id:'eq.'+identity.id})),[alert])
  });
  phase='strict-account-lifecycle';
  mutateB("INSERT INTO private.account_access_state(user_id,suspended) VALUES('"+b.id+"'::uuid,true);");
  accessStateCreated=true;
  await blocked(b);
  mutateB("UPDATE private.account_access_state SET suspended=false,sessions_valid_after=clock_timestamp() WHERE user_id='"+b.id+"'::uuid AND suspended; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic restore cutoff unavailable'; END IF;");
  await blocked(b);
  const oldB={id:b.id,token:b.token};
  // Remove only the exact synthetic test row before the existing empty-workspace journey.
  assert.match(lifecycleRow[0].id,uuid);
  mutateB("DELETE FROM public.candidate_job_alerts WHERE user_id='"+b.id+"'::uuid AND id='"+lifecycleRow[0].id+"'::uuid; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic lifecycle row missing'; END IF;");
  phase='real-browser-workspace';
  const browserEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
  await lifecycle.runCloudAlertBrowser(async identity=>{
   assert.equal(identity.id,b.id);
   await runAuthenticatedBrowser({env:browserEnv,identity,viewport:'1440,900',cloudAlerts:'create'});
   await runAuthenticatedBrowser({env:browserEnv,identity,viewport:'390,844',cloudAlerts:'verify'});
  });
  assert.notEqual(b.token,oldB.token);
  assert.deepEqual(await request(b,path({user_id:'eq.'+b.id})),[]);
  await blocked(oldB);
  phase='strict-session-expiry';
  const postRestore=await request(b,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Synthetic restored session alert'},'return=representation');
  assert.equal(postRestore.length,1);
  const restoredPath=path({user_id:'eq.'+b.id,id:'eq.'+postRestore[0].id});
  assert.deepEqual(await request(b,restoredPath),postRestore);
  const claims=JSON.parse(Buffer.from(b.token.split('.')[1],'base64url'));
  assert.equal(claims.sub,b.id);assert.match(claims.session_id,uuid);
  const match="id='"+claims.session_id+"'::uuid AND user_id='"+b.id+"'::uuid";
  const expired="'2000-01-01 00:00:00+00'::timestamptz";
  // Only the exact fresh disposable session is temporarily expired.
  mutateB("UPDATE auth.sessions SET not_after="+expired+" WHERE "+match+" AND not_after IS NULL; IF NOT FOUND THEN RAISE EXCEPTION 'Fresh synthetic alert session unavailable'; END IF;");
  try{
   assert.deepEqual(await request(b,restoredPath),[]);
   assert.deepEqual(await request(b,restoredPath,'PATCH',{paused:false},'return=representation'),[]);
   assert.deepEqual(await request(b,restoredPath,'DELETE',undefined,'return=representation'),[]);
   assert.equal((await response(b,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Expired session insert'},'return=representation')).status,403);
  }finally{
   mutateB("UPDATE auth.sessions SET not_after=NULL WHERE "+match+" AND not_after="+expired+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic expiry restoration unconfirmed'; END IF;");
  }
  assert.deepEqual(await request(b,restoredPath),postRestore);
  phase='concurrent-lifecycle';
  await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:postRestore[0].id,mutateB});
  assert.deepEqual(await request(b,restoredPath),postRestore);
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  phase='concurrent-session-deletion-first';
  const deleted={id:b.id,token:b.token};
  assert.equal(typeof lifecycle.rotateCloudAlertAfterDeletion,'function');
  await lifecycle.rotateCloudAlertAfterDeletion(async()=>{
   await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:postRestore[0].id,mutateB,mode:'deletion-first'});
   assert.deepEqual(await request(deleted,restoredPath),[]);
   assert.deepEqual(await request(deleted,restoredPath,'PATCH',{paused:false},'return=representation'),[]);
   assert.deepEqual(await request(deleted,restoredPath,'DELETE',undefined,'return=representation'),[]);
   assert.equal((await response(deleted,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Deleted session insert'},'return=representation')).status,403);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  });
  assert.notEqual(b.token,deleted.token);
  assert.deepEqual(await request(b,restoredPath),postRestore);
  assert.deepEqual(await request(deleted,restoredPath),[]);
  const freshClaims=JSON.parse(Buffer.from(b.token.split('.')[1],'base64url'));
  assert.equal(freshClaims.sub,b.id);assert.match(freshClaims.session_id,uuid);
  assert.notEqual(freshClaims.session_id,claims.session_id);
  const freshMatch="id='"+freshClaims.session_id+"'::uuid AND user_id='"+b.id+"'::uuid";
  phase='concurrent-provider-logout-alert-first';
  const revoked={id:b.id,token:b.token};
  assert.equal(typeof lifecycle.revokeCloudAlertSession,'function');
  await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:postRestore[0].id,mutateB,mode:'provider-alert-first',revokeProviderSession:()=>lifecycle.revokeCloudAlertSession()});
  mutateB("IF EXISTS (SELECT 1 FROM auth.sessions WHERE "+freshMatch+") THEN RAISE EXCEPTION 'Provider logout did not revoke alert session'; END IF;");
  await verifyRevokedCandidateConsent({env,container,revoked});
  assert.deepEqual(await request(revoked,restoredPath),[]);
  assert.deepEqual(await request(revoked,restoredPath,'PATCH',{paused:false},'return=representation'),[]);
  assert.deepEqual(await request(revoked,restoredPath,'DELETE',undefined,'return=representation'),[]);
  assert.equal((await response(revoked,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Revoked session insert'},'return=representation')).status,403);
  mutateB("IF NOT EXISTS (SELECT 1 FROM public.candidate_job_alerts WHERE user_id='"+b.id+"'::uuid AND id='"+postRestore[0].id+"'::uuid AND paused) THEN RAISE EXCEPTION 'Denied operation changed alert'; END IF;");
  console.log('PASS strict candidate cloud alert lifecycle: suspension, restoration cutoff, fresh browser session, explicit expiry and real provider logout deny owner CRUD; peer isolated');
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  await request(a,path({user_id:'eq.'+a.id}),'DELETE',undefined,'return=representation');
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),[]);
  console.log('PASS real candidate cloud workspace: independent desktop and mobile browser profiles, explicit confirmation, persistence, locale, owner isolation, deletion, close and logout cleanup');
 }catch{
  console.error('Candidate cloud alert runtime failed phase='+phase);
  throw Error('Disposable candidate cloud alert acceptance failed');
 }finally{
  if(accessStateCreated){
   mutateB("DELETE FROM private.account_access_state WHERE user_id='"+b.id+"'::uuid; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic alert access state cleanup unconfirmed'; END IF;");
  }
  if(installed){
   runSql('BEGIN;\n'+check("IF EXISTS (SELECT 1 FROM public.candidate_job_alerts WHERE user_id NOT IN ('"+a.id+"'::uuid,'"+b.id+"'::uuid)) THEN RAISE EXCEPTION 'Unexpected alert owner'; END IF;")+"DROP TABLE public.candidate_job_alerts;\nDROP FUNCTION public.assign_candidate_job_alert_slot();\nDROP FUNCTION IF EXISTS private.candidate_alert_lock_active_session();\nNOTIFY pgrst, 'reload schema';\n"+check("IF to_regclass('public.candidate_job_alerts') IS NOT NULL OR to_regprocedure('public.assign_candidate_job_alert_slot()') IS NOT NULL OR to_regprocedure('private.candidate_alert_lock_active_session()') IS NOT NULL THEN RAISE EXCEPTION 'Alert cleanup unconfirmed'; END IF;")+"COMMIT;");
   console.log('PASS disposable candidate cloud alert schema cleanup');
  }
 }
}
 AND NOT is_anonymous) THEN RAISE EXCEPTION 'Unexpected quota peer fixture'; END IF;");
     const countQuota=scope=>raceQuery("SELECT coalesce((SELECT request_count::text FROM "+rateTable+" WHERE "+scope+"),'0');");
     const peerQuota=()=>countQuota(peerScope),employerQuota=()=>countQuota(employerScope);
     const peerReservation=()=>raceQuery("SELECT count(*) FROM "+reservationTable+" WHERE "+peerScope+";");
     const verifyQuotaIsolation=async test=>{
      raceQuery(peerGuard);assert.equal(peerQuota(),'0');assert.equal(employerQuota(),'0');assert.equal(peerReservation(),'0');
      try{await test({peerQuota,employerQuota,peerReservation});}
      finally{
       // Exact row only, after marker and synthetic identity validation.
       runSql(raceBegin('pkaa-reservation-peer-quota-cleanup')+peerGuard+"DELETE FROM "+rateTable+" WHERE "+peerScope+"; COMMIT;");
       assert.equal(peerQuota(),'0');assert.equal(employerQuota(),'0');assert.equal(peerReservation(),'0');
      }
     };
     const verifyDeletedReservation=await verifyRealCandidateReservation({env,container,token,foreignToken:a.token,employerToken:employer.token,alertId:targetAlert,alternateAlertId:targetAlternateAlert,jobId:retainedId,revision:targetRevision,quotaSnapshot,seedQuota,verifyQuotaIsolation,snapshot:()=>raceQuery("SELECT count(*) FROM "+reservationTable+" WHERE "+targetScope+" AND job_id="+qid(retainedId)+";")});
     assert.equal(raceQuery("SELECT count(*) FROM "+reservationTable+" WHERE "+targetScope+" AND job_id="+qid(retainedId)+";"),'1');
     phase='reservation-account-signout';
     await adapter.signOut(token);
     phase='reservation-account-delete';
     await adapter.deleteUser(deletionTarget,deletionEmail);
     deletionTarget=null;
     phase='reservation-account-cascade';
     assert.equal(raceQuery("SELECT count(*) FROM auth.users WHERE id="+target+";"),'0');
     for(const table of [reservationTable,rateTable,'public.candidate_job_alerts','private.candidate_alert_notification_consent','private.candidate_alert_consent_revision']){
      assert.equal(raceQuery("SELECT count(*) FROM "+table+" WHERE "+targetScope+";"),'0');
     }
     phase='reservation-account-stale-replay';
     assert.ok(raceQuery(raceBegin('pkaa-reservation-deleted-replay')+targetContext+reserve(retainedId,targetRevision,targetAlert)+'COMMIT;').includes('RESERVED=not_reserved'));
     await verifyDeletedReservation();
     await verifyDeletedAdmission();
     assert.equal(reservationSnapshot(retainedId),retainedBefore);
     console.log('PASS real disposable provider account deletion cascades reservation, consent and alert; stale context denied and peer retained');
    }finally{
     if(deletionTarget)await adapter.deleteUser(deletionTarget,deletionEmail);
    }
    phase='reservation-retention-final';
    assert.equal(raceQuery("SELECT count(*) FROM "+reservationTable+";"),'4');
    assert.equal(raceQuery("SELECT count(*) FROM public.notifications WHERE "+raceScope+";"),noticeBaseline);
    console.log('PASS reservation lifecycle retention boundary and exact peer isolation; no purge or delivery');
   }finally{
    if(reservationInstalled){
     // Drop only the new review schema and remove exact synthetic fixture rows.
     runSql('BEGIN;\n'+reservationFixtureGuard+
      "DO $reservation_cleanup$ BEGIN IF EXISTS(SELECT 1 FROM "+reservationTable+" WHERE user_id<>"+raceActor+" OR job_id NOT IN ("+jobSet+")) OR EXISTS(SELECT 1 FROM public.jobs WHERE id IN ("+jobSet+") AND (company_id IS DISTINCT FROM "+qid(reservationCompany)+" OR created_by IS DISTINCT FROM "+qid(employer.id)+" OR description IS DISTINCT FROM 'Synthetic notification job')) OR EXISTS(SELECT 1 FROM public.companies WHERE id="+qid(reservationCompany)+" AND (owner_id IS DISTINCT FROM "+qid(employer.id)+" OR name IS DISTINCT FROM 'Synthetic reservation race company')) THEN RAISE EXCEPTION 'Unexpected reservation cleanup scope'; END IF; END $reservation_cleanup$;\n"+
      "DO $quota_cleanup$ BEGIN IF EXISTS(SELECT 1 FROM private.candidate_alert_review_rate_limits) THEN RAISE EXCEPTION 'Unexpected quota cleanup scope'; END IF; END $quota_cleanup$; DROP FUNCTION private.review_admit_candidate_alert(); DROP TABLE private.candidate_alert_review_rate_limits; DROP FUNCTION private.review_reserve_candidate_alert(uuid,uuid,uuid); DROP TABLE "+reservationTable+"; "+
      "DELETE FROM public.jobs WHERE id IN ("+jobSet+") AND company_id="+qid(reservationCompany)+" AND created_by="+qid(employer.id)+"; "+
      "DELETE FROM public.companies WHERE id="+qid(reservationCompany)+" AND owner_id="+qid(employer.id)+" AND name='Synthetic reservation race company'; "+
      "DELETE FROM public.candidate_job_alerts WHERE "+raceScope+" AND id IN ("+alertSet+"); "+
      "COMMIT;");
     assert.equal(raceQuery("SELECT (to_regclass('private.candidate_alert_review_rate_limits') IS NULL AND to_regprocedure('private.review_admit_candidate_alert()') IS NULL AND to_regclass('"+reservationTable+"') IS NULL AND to_regprocedure('private.review_reserve_candidate_alert(uuid,uuid,uuid)') IS NULL AND NOT EXISTS(SELECT 1 FROM public.jobs WHERE id IN ("+jobSet+")) AND NOT EXISTS(SELECT 1 FROM public.companies WHERE id="+qid(reservationCompany)+") AND NOT EXISTS(SELECT 1 FROM public.candidate_job_alerts WHERE "+raceScope+" AND id IN ("+alertSet+")))::text;"),'true');
     console.log('PASS durable reservation physical fixture exact schema and row cleanup');
    }
   }
  }finally{
   if(raceInstalled){
    // Restore only the designated synthetic preference and remove only
    // the review objects created by this phase. No CASCADE or global cleanup.
    const backupLiteral="'"+preferenceBackup.replaceAll("'","''")+"'";
    runSql('BEGIN;\n'+raceGuard+
     "DROP TRIGGER review_clear_candidate_alert_consent ON public.notification_preferences; "+
     "DROP FUNCTION private.review_clear_candidate_alert_consent(); "+
     "DROP FUNCTION private.review_candidate_alert_eligibility(uuid,uuid); "+
     "DROP FUNCTION private.review_set_candidate_alert_consent(boolean,text,boolean,uuid); "+
     "DROP FUNCTION private.review_candidate_alert_consent_revision(); "+
     "DROP TABLE private.candidate_alert_notification_consent; DROP TABLE private.candidate_alert_consent_revision; "+
     "DELETE FROM public.notification_preferences WHERE "+raceScope+"; "+
     (preferenceBackup==='null'?'':"INSERT INTO public.notification_preferences SELECT (json_populate_record(NULL::public.notification_preferences,"+backupLiteral+"::json)).*; ")+
     "COMMIT;");
    assert.equal(raceQuery("SELECT coalesce((SELECT row_to_json(n)::text FROM public.notification_preferences n WHERE "+raceScope+"),'null');"),preferenceBackup);
    assert.equal(raceQuery("SELECT (to_regclass('private.candidate_alert_notification_consent') IS NULL AND to_regclass('private.candidate_alert_consent_revision') IS NULL AND to_regprocedure('private.review_candidate_alert_consent_revision()') IS NULL AND to_regprocedure('private.review_set_candidate_alert_consent(boolean,text,boolean,uuid)') IS NULL AND to_regprocedure('private.review_candidate_alert_eligibility(uuid,uuid)') IS NULL AND to_regprocedure('private.review_clear_candidate_alert_consent()') IS NULL)::text;"),'true');
    console.log('PASS private consent race exact synthetic restoration and schema cleanup');
   }
  }
  phase='denial';
  const foreign=path({user_id:'eq.'+a.id,id:'eq.'+created.id});
  assert.deepEqual(await request(b,foreign),[]);
  assert.deepEqual(await request(b,foreign,'PATCH',{paused:true},'return=representation'),[]);
  assert.deepEqual(await request(b,foreign,'DELETE',undefined,'return=representation'),[]);
  assert.equal((await response(b,path(),'POST',{id:randomUUID(),user_id:a.id,...values},'return=representation')).status,403);
  assert.deepEqual(await request(employer,path()),[]);
  assert.equal((await response(employer,path(),'POST',{id:randomUUID(),user_id:employer.id,...values},'return=representation')).status,403);
  assert.ok([401,403].includes((await response(null,path())).status),'Anonymous access not denied');
  assert.deepEqual(await first.client.list(),[resumed]);
  assert.deepEqual(await other.client.list(),[unrelated]);
  phase='quota';
  for(let n=1;n<=29;n++){
   const result=await request(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Synthetic quota '+n},'return=representation');
   assert.equal(result.length,1);
  }
  assert.equal((await first.client.list()).length,30);
  await assert.rejects(()=>first.client.create({...values,keyword:'Overflow'}),/quota/);
  const overflow=await response(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Overflow'},'return=representation');
  assert.equal(overflow.status,400);assert.equal((await overflow.json()).code,'23514');
  phase='delete-and-client-logout';
  await first.client.remove(created.id,true);
  assert.equal((await second.client.list()).length,29);
  first.logout();
  await assert.rejects(()=>first.client.list(),/unavailable/);
  assert.deepEqual(await other.client.list(),[unrelated]);
  await request(a,path({user_id:'eq.'+a.id}),'DELETE',undefined,'return=representation');
  await request(b,path({user_id:'eq.'+b.id}),'DELETE',undefined,'return=representation');
  assert.deepEqual(await second.client.list(),[]);
  assert.deepEqual(await other.client.list(),[]);
  console.log('PASS candidate cloud alerts: real provider owner CRUD, independent client synchronization, stale writes, cross-account/role/anonymous denial, quota and local logout');
  phase='real-browser-workspace';
  assert.equal(env.PK_LOCAL_BROWSER_OPT_IN,'real-disposable-browser-only');
  assert.equal(typeof lifecycle?.runCloudAlertBrowser,'function');
  const sentinel=await request(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Synthetic foreign owner alert'},'return=representation');
  assert.equal(sentinel.length,1);
  phase='strict-account-lifecycle';
  const lifecycleRow=await request(b,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Synthetic lifecycle alert'},'return=representation');
  assert.equal(lifecycleRow.length,1);
  const own=path({user_id:'eq.'+b.id,id:'eq.'+lifecycleRow[0].id});
  const blocked=async identity=>{
   assert.deepEqual(await request(identity,path()),[]);
   assert.deepEqual(await request(identity,own,'PATCH',{paused:false},'return=representation'),[]);
   assert.deepEqual(await request(identity,own,'DELETE',undefined,'return=representation'),[]);
   assert.equal((await response(identity,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Denied lifecycle insert'},'return=representation')).status,403);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  };
  assert.deepEqual(await request(b,own),lifecycleRow);
  phase='protected-administrator-missing-state';
  const administrator=fixtures.admin;
  assert.match(administrator.id,uuid);
  assert.ok(![a.id,b.id,employer.id].includes(administrator.id));
  assert.deepEqual(await adapter.readRoles(administrator.id,administrator.token),['admin']);
  const verifiedAdmin=await adapter.getUser(administrator.token);
  assert.equal(verifiedAdmin.id,administrator.id);assert.equal(verifiedAdmin.is_anonymous,false);
  // Execute the exact reviewed private database transition in the disposable
  // stack. Extract only its event table and function, not hosted policies,
  // operation orchestration, grants, or other protected entrypoints.
  const gateProposal=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
  const gateStart=gateProposal.indexOf('create table private.account_access_events (');
  const gateEnd=gateProposal.indexOf('-- Durable journal proposal.',gateStart);
  assert.ok(gateStart>=0&&gateEnd>gateStart);
  const protectedFragment=gateProposal.slice(gateStart,gateEnd);
  assert.ok(protectedFragment.includes('create function private.change_account_access_state(')&&protectedFragment.includes('from public, anon, authenticated, service_role;'));
  const protectedSignature='private.change_account_access_state(uuid,uuid,bigint,boolean,text)';
  runSql('BEGIN;\n'+check("IF to_regclass('private.account_access_events') IS NOT NULL OR to_regprocedure('"+protectedSignature+"') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing protected lifecycle schema'; END IF;")+protectedFragment+"\n"+check("IF has_function_privilege('authenticated','"+protectedSignature+"','EXECUTE') OR has_function_privilege('anon','"+protectedSignature+"','EXECUTE') OR has_function_privilege('service_role','"+protectedSignature+"','EXECUTE') THEN RAISE EXCEPTION 'Unexpected protected lifecycle execution grant'; END IF;")+"COMMIT;");
  try{
   await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:lifecycleRow[0].id,mutateB,mode:'protected-admin-missing-state',administrator});
   assert.deepEqual(await request(b,own),lifecycleRow);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  }finally{
   runSql('BEGIN;\n'+check("IF EXISTS(SELECT 1 FROM private.account_access_events) OR EXISTS(SELECT 1 FROM private.account_access_state WHERE user_id='"+b.id+"'::uuid) THEN RAISE EXCEPTION 'Protected lifecycle cleanup not confirmed'; END IF;")+"DROP FUNCTION "+protectedSignature+"; DROP TABLE private.account_access_events;\n"+check("IF to_regclass('private.account_access_events') IS NOT NULL OR to_regprocedure('"+protectedSignature+"') IS NOT NULL THEN RAISE EXCEPTION 'Protected lifecycle schema remains'; END IF;")+"COMMIT;");
   console.log('PASS disposable protected administrator lifecycle schema cleanup');
  }
  phase='protected-administrator-role-writer';
  // Apply only the fingerprint-guarded reviewed role writer in the local
  // fixture; keep existing invoker RPC, ownership and ACL unchanged.
  const roleSignature='private.change_ordinary_account_role(uuid,text,boolean,boolean,text)';
  const rpcSignature='public.admin_change_ordinary_account_role(uuid,text,boolean,boolean,text)';
  const roleReference=JSON.parse(readFileSync(new URL('../database/reference/foundation-current-functions-private.json',import.meta.url),'utf8')).functions.find(f=>f.function_name==='change_ordinary_account_role');
  assert.equal(roleReference.fingerprint,'08b5ea10bd4bc93c051307d5936aa218');
  const writerStart=gateProposal.indexOf('CREATE OR REPLACE FUNCTION private.change_ordinary_account_role(');
  const writerEnd=gateProposal.indexOf('end $function$;',writerStart)+'end $function$;'.length;
  assert.ok(writerStart>=0&&writerEnd>writerStart);
  const writer=gateProposal.slice(writerStart,writerEnd);
  assert.ok(writer.includes('if not private.account_access_allowed()')&&!writer.includes('GRANT '));
  const originalWriterCheck="IF md5(pg_get_functiondef('"+roleSignature+"'::regprocedure))<>'"+roleReference.fingerprint+"' OR md5(pg_get_functiondef('"+rpcSignature+"'::regprocedure))<>'3e63bb032e7b4c482ccf4eb8bc867270' THEN RAISE EXCEPTION 'Role writer definition drift'; END IF;";
  const aclCheck="IF NOT has_function_privilege('authenticated','"+roleSignature+"','EXECUTE') OR NOT has_function_privilege('authenticated','"+rpcSignature+"','EXECUTE') OR has_function_privilege('anon','"+roleSignature+"','EXECUTE') OR has_function_privilege('anon','"+rpcSignature+"','EXECUTE') OR has_function_privilege('service_role','"+roleSignature+"','EXECUTE') THEN RAISE EXCEPTION 'Role writer ACL drift'; END IF;";
  runSql('BEGIN;\n'+check(originalWriterCheck+aclCheck)+writer+'\n'+check(aclCheck)+'COMMIT;');
  try{
   await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:lifecycleRow[0].id,mutateB,mode:'protected-admin-role-writer',administrator,verifyRevokedRest:()=>blocked(b)});
   assert.deepEqual(await adapter.readRoles(b.id,b.token),['candidate']);
   assert.deepEqual(await request(b,own),lifecycleRow);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  }finally{
   // Restore the exact original reviewed baseline and verify the fingerprint
   // and ACL. Never leave even the disposable fixture on a changed writer.
   runSql('BEGIN;\n'+check(aclCheck)+roleReference.definition+';\n'+check(originalWriterCheck+aclCheck)+'COMMIT;');
   console.log('PASS disposable protected administrator role writer baseline restored');
  }
  phase='protected-administrator-provider-lifecycle';
  for(const mode of ['active-session','provider-revoked-first','administrator-only'])await verifyProtectedProviderLifecycle({env,container,guard,runSql,check,adapter,administrator,mode,
   verifyPeer:async()=>assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel),
   createAlert:async identity=>{
    const rows=await request(identity,path(),'POST',{id:randomUUID(),user_id:identity.id,...values,keyword:'Synthetic protected provider lifecycle'},'return=representation');
    assert.equal(rows.length,1);return rows[0];
   },
   verifyDenied:async(identity,alert)=>{
    const ownPath=path({id:'eq.'+alert.id,user_id:'eq.'+identity.id});
    for(const [method,body] of [['GET',undefined],['PATCH',{paused:false}],['DELETE',undefined]]){
     const r=await response(identity,ownPath,method,body,'return=representation');
     if(r.ok)assert.deepEqual(await r.json(),[]);
     else assert.ok([401,403].includes(r.status));
    }
    const inserted=await response(identity,path(),'POST',{id:randomUUID(),user_id:identity.id,...values},'return=representation');
    assert.ok([401,403].includes(inserted.status));
   },
   verifyFresh:async(identity,alert)=>assert.deepEqual(await request(identity,path({id:'eq.'+alert.id,user_id:'eq.'+identity.id})),[alert])
  });
  phase='strict-account-lifecycle';
  mutateB("INSERT INTO private.account_access_state(user_id,suspended) VALUES('"+b.id+"'::uuid,true);");
  accessStateCreated=true;
  await blocked(b);
  mutateB("UPDATE private.account_access_state SET suspended=false,sessions_valid_after=clock_timestamp() WHERE user_id='"+b.id+"'::uuid AND suspended; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic restore cutoff unavailable'; END IF;");
  await blocked(b);
  const oldB={id:b.id,token:b.token};
  // Remove only the exact synthetic test row before the existing empty-workspace journey.
  assert.match(lifecycleRow[0].id,uuid);
  mutateB("DELETE FROM public.candidate_job_alerts WHERE user_id='"+b.id+"'::uuid AND id='"+lifecycleRow[0].id+"'::uuid; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic lifecycle row missing'; END IF;");
  phase='real-browser-workspace';
  const browserEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
  await lifecycle.runCloudAlertBrowser(async identity=>{
   assert.equal(identity.id,b.id);
   await runAuthenticatedBrowser({env:browserEnv,identity,viewport:'1440,900',cloudAlerts:'create'});
   await runAuthenticatedBrowser({env:browserEnv,identity,viewport:'390,844',cloudAlerts:'verify'});
  });
  assert.notEqual(b.token,oldB.token);
  assert.deepEqual(await request(b,path({user_id:'eq.'+b.id})),[]);
  await blocked(oldB);
  phase='strict-session-expiry';
  const postRestore=await request(b,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Synthetic restored session alert'},'return=representation');
  assert.equal(postRestore.length,1);
  const restoredPath=path({user_id:'eq.'+b.id,id:'eq.'+postRestore[0].id});
  assert.deepEqual(await request(b,restoredPath),postRestore);
  const claims=JSON.parse(Buffer.from(b.token.split('.')[1],'base64url'));
  assert.equal(claims.sub,b.id);assert.match(claims.session_id,uuid);
  const match="id='"+claims.session_id+"'::uuid AND user_id='"+b.id+"'::uuid";
  const expired="'2000-01-01 00:00:00+00'::timestamptz";
  // Only the exact fresh disposable session is temporarily expired.
  mutateB("UPDATE auth.sessions SET not_after="+expired+" WHERE "+match+" AND not_after IS NULL; IF NOT FOUND THEN RAISE EXCEPTION 'Fresh synthetic alert session unavailable'; END IF;");
  try{
   assert.deepEqual(await request(b,restoredPath),[]);
   assert.deepEqual(await request(b,restoredPath,'PATCH',{paused:false},'return=representation'),[]);
   assert.deepEqual(await request(b,restoredPath,'DELETE',undefined,'return=representation'),[]);
   assert.equal((await response(b,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Expired session insert'},'return=representation')).status,403);
  }finally{
   mutateB("UPDATE auth.sessions SET not_after=NULL WHERE "+match+" AND not_after="+expired+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic expiry restoration unconfirmed'; END IF;");
  }
  assert.deepEqual(await request(b,restoredPath),postRestore);
  phase='concurrent-lifecycle';
  await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:postRestore[0].id,mutateB});
  assert.deepEqual(await request(b,restoredPath),postRestore);
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  phase='concurrent-session-deletion-first';
  const deleted={id:b.id,token:b.token};
  assert.equal(typeof lifecycle.rotateCloudAlertAfterDeletion,'function');
  await lifecycle.rotateCloudAlertAfterDeletion(async()=>{
   await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:postRestore[0].id,mutateB,mode:'deletion-first'});
   assert.deepEqual(await request(deleted,restoredPath),[]);
   assert.deepEqual(await request(deleted,restoredPath,'PATCH',{paused:false},'return=representation'),[]);
   assert.deepEqual(await request(deleted,restoredPath,'DELETE',undefined,'return=representation'),[]);
   assert.equal((await response(deleted,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Deleted session insert'},'return=representation')).status,403);
   assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  });
  assert.notEqual(b.token,deleted.token);
  assert.deepEqual(await request(b,restoredPath),postRestore);
  assert.deepEqual(await request(deleted,restoredPath),[]);
  const freshClaims=JSON.parse(Buffer.from(b.token.split('.')[1],'base64url'));
  assert.equal(freshClaims.sub,b.id);assert.match(freshClaims.session_id,uuid);
  assert.notEqual(freshClaims.session_id,claims.session_id);
  const freshMatch="id='"+freshClaims.session_id+"'::uuid AND user_id='"+b.id+"'::uuid";
  phase='concurrent-provider-logout-alert-first';
  const revoked={id:b.id,token:b.token};
  assert.equal(typeof lifecycle.revokeCloudAlertSession,'function');
  await verifyCandidateAlertLifecycleRaces({env,container,guard,identity:b,rowId:postRestore[0].id,mutateB,mode:'provider-alert-first',revokeProviderSession:()=>lifecycle.revokeCloudAlertSession()});
  mutateB("IF EXISTS (SELECT 1 FROM auth.sessions WHERE "+freshMatch+") THEN RAISE EXCEPTION 'Provider logout did not revoke alert session'; END IF;");
  await verifyRevokedCandidateConsent({env,container,revoked});
  assert.deepEqual(await request(revoked,restoredPath),[]);
  assert.deepEqual(await request(revoked,restoredPath,'PATCH',{paused:false},'return=representation'),[]);
  assert.deepEqual(await request(revoked,restoredPath,'DELETE',undefined,'return=representation'),[]);
  assert.equal((await response(revoked,path(),'POST',{id:randomUUID(),user_id:b.id,...values,keyword:'Revoked session insert'},'return=representation')).status,403);
  mutateB("IF NOT EXISTS (SELECT 1 FROM public.candidate_job_alerts WHERE user_id='"+b.id+"'::uuid AND id='"+postRestore[0].id+"'::uuid AND paused) THEN RAISE EXCEPTION 'Denied operation changed alert'; END IF;");
  console.log('PASS strict candidate cloud alert lifecycle: suspension, restoration cutoff, fresh browser session, explicit expiry and real provider logout deny owner CRUD; peer isolated');
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  await request(a,path({user_id:'eq.'+a.id}),'DELETE',undefined,'return=representation');
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),[]);
  console.log('PASS real candidate cloud workspace: independent desktop and mobile browser profiles, explicit confirmation, persistence, locale, owner isolation, deletion, close and logout cleanup');
 }catch{
  console.error('Candidate cloud alert runtime failed phase='+phase);
  throw Error('Disposable candidate cloud alert acceptance failed');
 }finally{
  if(accessStateCreated){
   mutateB("DELETE FROM private.account_access_state WHERE user_id='"+b.id+"'::uuid; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic alert access state cleanup unconfirmed'; END IF;");
  }
  if(installed){
   runSql('BEGIN;\n'+check("IF EXISTS (SELECT 1 FROM public.candidate_job_alerts WHERE user_id NOT IN ('"+a.id+"'::uuid,'"+b.id+"'::uuid)) THEN RAISE EXCEPTION 'Unexpected alert owner'; END IF;")+"DROP TABLE public.candidate_job_alerts;\nDROP FUNCTION public.assign_candidate_job_alert_slot();\nDROP FUNCTION IF EXISTS private.candidate_alert_lock_active_session();\nNOTIFY pgrst, 'reload schema';\n"+check("IF to_regclass('public.candidate_job_alerts') IS NOT NULL OR to_regprocedure('public.assign_candidate_job_alert_slot()') IS NOT NULL OR to_regprocedure('private.candidate_alert_lock_active_session()') IS NOT NULL THEN RAISE EXCEPTION 'Alert cleanup unconfirmed'; END IF;")+"COMMIT;");
   console.log('PASS disposable candidate cloud alert schema cleanup');
  }
 }
}
