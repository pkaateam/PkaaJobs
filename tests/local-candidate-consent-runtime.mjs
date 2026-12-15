// Disposable CI only: authenticate the exact bearer with real Auth before decoding.
// No hosted fallback, service-role key, public endpoint or credential logging.
import assert from 'node:assert/strict';
import {createCandidateReservationReviewHandler,createDurableCandidateReservationReviewTransaction} from '../server/proposals/candidate-reservation-review-http.mjs';
import {acceptanceOrigin,acceptanceURL,assertPublishableKey} from './acceptance-origin.mjs';
import {connectOwner} from './protected-provider-lifecycle-runtime.mjs';
import {createCandidateConsentTransaction,createVerifiedCandidateConsent,createCandidateReservationTransaction,createCandidateAdmissionTransaction} from '../server/proposals/verified-candidate-consent.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fixtureEmail=/^pkaajobs-(?:admin-test-(?:candidate|employer|admin)|storage-test-storage-(?:owner|other))-[0-9a-f-]{36}@example\.invalid$/;
function localVerifier(env){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.ok(['refs/heads/develop/build-006-authentication','refs/heads/review/pk-jobs-dev-122-d14'].includes(process.env.GITHUB_REF),'Local credential verifier branch is not explicitly authorized');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.match(env.PK_LOCAL_DB_MARKER,uuid);
 assert.equal(env.PK_LOCAL_DB_MARKER,process.env.PK_LOCAL_DB_MARKER);
 assertPublishableKey(env.PK_TEST_PUBLISHABLE_KEY);
 return async token=>{
  try{
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error();
   const target=acceptanceURL(origin,'/auth/v1/user');
   const response=await fetch(target,{headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,Authorization:'Bearer '+token},redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
   if(response.status!==200||response.redirected||response.url!==target){await response.body?.cancel();throw Error();}
   const user=await response.json(),c=JSON.parse(Buffer.from(token.split('.')[1],'base64url')),time=Date.now()/1000;
   if(!['http://127.0.0.1:54321/auth/v1','http://localhost:54321/auth/v1'].includes(c.iss)||!(c.aud==='authenticated'||Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]==='authenticated')||!uuid.test(c.sub)||!uuid.test(c.session_id)||c.role!=='authenticated'||c.is_anonymous!==false||!Number.isSafeInteger(c.iat)||!Number.isSafeInteger(c.exp)||c.iat>time+30||c.iat>=c.exp||c.exp<=time||user.id!==c.sub||user.role!=='authenticated'||user.is_anonymous!==false||!fixtureEmail.test(user.email||'')||(user.banned_until!=null&&(!Number.isFinite(Date.parse(user.banned_until))||Date.parse(user.banned_until)>Date.now())))throw Error();
   return Object.freeze({sub:c.sub,session_id:c.session_id,role:c.role,is_anonymous:false,exp:c.exp});
  }catch{throw Error('Disposable provider verification denied');}
 };
}
function localCandidateOptions({env,container,failPrecommit=false,failVerification=0,contextFault='',contextKind='role',boundsFault='',poolFault='',observe=()=>{}}){
 const verify=localVerifier(env);let verifications=0;
 const connect=async()=>{
  const client=await connectOwner(container,env.PK_LOCAL_DB_MARKER);
  observe('connection');
  // Actual synthetic session contamination, not a provider or global mutation.
  if(poolFault==='checkout')await client.query("select set_config('request.jwt.claim.role','anon',false)");
  return {async query(sql,params){
   const result=await client.query(sql,params);
   if(sql.includes('review_admit_candidate_alert()'))observe('admission',result.rows[0]?.allowed);
   // Synthetic connection only: mutate actual local claims, never provider data.
   if((contextFault==='before'&&sql.startsWith("select set_config('request.jwt.claims'"))||(contextFault==='after'&&sql.includes('review_admit_candidate_alert()'))){
    const drift={
     role:"select set_config('request.jwt.claim.role','anon',true)",
     subject:"select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true)",
     session:"select set_config('request.jwt.claims',jsonb_set(current_setting('request.jwt.claims')::jsonb,'{session_id}',to_jsonb('00000000-0000-0000-0000-000000000000'::text))::text,true)",
     anonymous:"select set_config('request.jwt.claims',jsonb_set(current_setting('request.jwt.claims')::jsonb,'{is_anonymous}','true'::jsonb)::text,true)",
     extra:"select set_config('request.jwt.claims',jsonb_set(current_setting('request.jwt.claims')::jsonb,'{synthetic_extra}','true'::jsonb)::text,true)",
     legacy:"select set_config('request.jwt.claim',current_setting('request.jwt.claims'),true)"
    }[contextKind];
    assert.ok(drift);await client.query(drift);
    observe('context-fault');
   }
   // Synthetic only: mutate one actual transaction-local timeout after debit.
   if(boundsFault&&sql.includes('review_admit_candidate_alert()')){
    const drift={statement:"select set_config('statement_timeout','6s',true)",lock:"select set_config('lock_timeout','4s',true)",idle:"select set_config('idle_in_transaction_session_timeout','21s',true)"}[boundsFault];
    assert.ok(drift);await client.query(drift);observe('bounds-fault');
   }
   if(sql.startsWith("select current_setting('statement_timeout'")){
    const b=result.rows[0];observe('bounds',b?.statement_limit==='5s'&&b?.lock_limit==='3s'&&b?.idle_limit==='20s');
   }
   if(sql.startsWith('select (auth.jwt()::jsonb='))observe('context',result.rows[0]?.context_ok);
   if(sql.includes('review_reserve_candidate_alert('))observe('reservation',result.rows[0]?.result?.status);
   if(sql.includes('review_set_candidate_alert_consent('))observe('consent',result.rows[0]?.accepted);
   if(sql.includes('candidate_alert_lock_active_session()'))observe('gate',result.rows[0]?.active);
   if(sql==='rollback')observe('rollback',result.command==='ROLLBACK');
   if(sql==='commit'){
    observe('commit',result.command==='COMMIT');
    if(poolFault==='claims')await client.query("select set_config('request.jwt.claim.role','anon',false)");
    if(poolFault==='timeout')await client.query("select set_config('statement_timeout',case when current_setting('statement_timeout')='7s' then '8s' else '7s' end,false)");
   }
   if(sql.includes(' as pool_clean,'))observe('pool-clean',result.rows[0]?.pool_clean);
   return result;
  },async release(discard){
   const cancellation=await client.release(discard);
   if(cancellation)observe('cancel',cancellation);
   observe('release',discard);
  }};
 };
 return {enabled:true,connect,verifyCredential:async token=>{
  const claims=await verify(token);
  if(++verifications===(failVerification||(failPrecommit?2:0)))throw Error('Synthetic precommit failure');
  return claims;
 }};
}
function localCandidateConsent(options){
 return (options.admission?createCandidateAdmissionTransaction:options.reservation?createCandidateReservationTransaction:createCandidateConsentTransaction)(localCandidateOptions(options));
}
// The transaction owns the connection only after connect returns.
async function identifyBackend(client){
 try{
  const {rows}=await client.query('select pg_backend_pid() as pid');
  assert.equal(rows.length,1);
  const {pid}=rows[0];
  assert.ok(Number.isSafeInteger(pid)&&pid>0);
  return pid;
 }catch(error){
  await client.release(true);
  throw error;
 }
}

async function assertBackendGone(env,container,backendPid){
 assert.ok(Number.isSafeInteger(backendPid));
 const backendCount=async()=>{
  const inspector=await connectOwner(container,env.PK_LOCAL_DB_MARKER);let inspected=false;
  try{
   const result=await inspector.query('select count(*)::text as count from pg_stat_activity where pid=$1::integer',[backendPid]);
   assert.equal(result.rows.length,1);inspected=true;return result.rows[0].count;
  }finally{await inspector.release(!inspected);}
 };
 let backendGone=false;
 for(let i=0;i<40;i++){
  if(await backendCount()==='0'){backendGone=true;break;}
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 assert.equal(backendGone,true,'Timed-out physical PostgreSQL backend remained active after destructive release');
}

// Race two cleanup callers directly on a separate disposable checkout.
// The transaction tests below still require a single release invocation.
async function verifyConcurrentDiscard(env,container,firstDiscard,secondDiscard){
 const client=await connectOwner(container,env.PK_LOCAL_DB_MARKER);
 const pid=await identifyBackend(client);
 const work=client.query('select 1 from pg_sleep(15)').then(()=>false,()=>true);
 let first;
 try{
  const observer=await connectOwner(container,env.PK_LOCAL_DB_MARKER);
  let inspected=false;
  try{
   for(let attempt=0;attempt<40;attempt++){
    const {rows}=await observer.query(
     "select wait_event from pg_stat_activity where pid=$1::integer and state='active'",[pid]
    );
    if(rows[0]?.wait_event==='PgSleep'){
     inspected=true;
     break;
    }
    await new Promise(resolve=>setTimeout(resolve,25));
   }
   assert.ok(inspected,'Expected a running statement before concurrent release');
  }finally{await observer.release(!inspected);}
  first=client.release(firstDiscard);
  if(!firstDiscard)await new Promise(resolve=>setImmediate(resolve));
  const second=client.release(secondDiscard);
  const [result,repeated,interrupted]=await Promise.all([first,second,work]);
  assert.equal(first,second);
  assert.equal(result,repeated);
  assert.deepEqual(result,{pid,wait_event:'PgSleep',sent:true,sqlState:'57014'});
  assert.equal(interrupted,true);
  assert.equal(client.release(true),first);
  await assert.rejects(client.query('select 1'),{message:'Fixture connection unavailable'});
 }finally{
  if(!first)await client.release(true);
 }
 await assertBackendGone(env,container,pid);
}

async function verifyConcurrentRelease(env,container){
 for(const [first,second] of [[true,true],[true,false],[false,true]]){
  await verifyConcurrentDiscard(env,container,first,second);
 }
 // A graceful close on its own must let the pending result reach its caller.
 const client=await connectOwner(container,env.PK_LOCAL_DB_MARKER);
 const pid=await identifyBackend(client);
 const work=client.query('select 1 as completed from pg_sleep(0.1)');
 const first=client.release(false);
 const second=client.release(false);
 const [result,cleanup]=await Promise.all([work,first,second]);
 assert.equal(first,second);
 assert.equal(cleanup,undefined);
 assert.deepEqual(result.rows,[{completed:1}]);
 assert.equal(client.release(true),first);
 await assert.rejects(client.query('select 1'),{message:'Fixture connection unavailable'});
 await assertBackendGone(env,container,pid);
 console.log('PASS concurrent disposable release shares one confirmed cancellation, rejects reuse and removes the active backend');
 console.log('PASS mixed release orders cancel pending work, graceful releases finish the query and late discard reuses the settled outcome');
}

// Give the application deadline a head start over PostgreSQL's five-second
// statement timeout. The second read must still be running when discarded.
async function verifyActiveCancellation({env,container,token,snapshot,postcommit}){
 const baseline=Number(snapshot());
 const seen=[],releases=[];
 const options=localCandidateOptions({env,container,observe:(...event)=>seen.push(event)});
 const target=postcommit?' as pool_clean,':' as context_ok';
 let backendPid,startedAt,dispatchedAt,releasedAt,rejectedAt;
 let reads=0,queries=0,atDispatch=0,checkouts=0;
 const transaction=createCandidateAdmissionTransaction({...options,connect:async()=>{
  checkouts++;
  const client=await options.connect();
  backendPid=await identifyBackend(client);
  return {
   async query(sql,params){
    queries++;
    if(!sql.includes(target))return client.query(sql,params);
    reads++;
    if(reads!==2)return client.query(sql,params);
    startedAt=performance.now();
    await new Promise(resolve=>setTimeout(resolve,2500));
    if(releases.length)throw Error('Fixture connection already discarded');
    atDispatch=queries;
    dispatchedAt=performance.now();
    try{
     return await client.query(sql+' from pg_sleep(15)',params);
    }catch(error){
     rejectedAt=performance.now();
     throw error;
    }
   },
   async release(discard){
    releases.push(discard);
    releasedAt=performance.now();
    await client.release(discard);
   }
  };
 }});
 await assert.rejects(()=>transaction.admit(token),{message:'Candidate consent authorization unavailable'});
 assert.equal(reads,2);
 assert.ok(releasedAt-startedAt>=4900,'Application deadline did not elapse');
 assert.ok(rejectedAt>=releasedAt&&rejectedAt-dispatchedAt<5000,'Expected cancellation before the statement timeout');
 assert.deepEqual(seen.filter(([name])=>name==='cancel'),[
  ['cancel',{pid:backendPid,wait_event:'PgSleep',sent:true,sqlState:'57014'}]
 ]);
 await assertBackendGone(env,container,backendPid);
 assert.deepEqual(releases,[true]);
 assert.deepEqual(seen.filter(([name])=>name==='release'),[['release',true]]);
 assert.deepEqual(seen.filter(([name])=>name==='admission'),[['admission',true]]);
 assert.deepEqual(seen.filter(([name])=>name==='commit'),postcommit?[['commit',true]]:[]);
 assert.ok(!seen.some(([name])=>name==='rollback'||name==='reservation'));
 assert.equal(checkouts,1);
 assert.equal(queries,atDispatch);
 assert.equal(snapshot(),String(baseline+(postcommit?1:0)));
}

// Stall only the acknowledgement, after the real statement has completed.
// Probe through an independent connection after the transaction is discarded.
async function verifyQueryDeadline({env,container,snapshot,statement,occurrence=1,run,lateSuccess=false}){
 const baseline=snapshot();
 const seen=[],queries=[],releases=[];
 const options=localCandidateOptions({env,container,observe:(...event)=>seen.push(event)});
 let checkouts=0,matches=0;
 let backendPid,atStall,startedAt,heldResult,finish,watchdog;
 async function connect(){
  checkouts++;
  const client=await options.connect();
  backendPid=await identifyBackend(client);
  return {
   async query(sql,params){
    queries.push(sql);
    const started=performance.now();
    const result=await client.query(sql,params);
    if(!sql.includes(statement))return result;
    matches++;
    if(matches!==occurrence)return result;
    atStall=queries.length;
    startedAt=started;
    heldResult=result;
    return new Promise((resolve,reject)=>{
     finish=()=>lateSuccess?resolve(result):reject(Error('Synthetic late query acknowledgement'));
    });
   },
   async release(discard){
    releases.push(discard);
    await client.release(discard);
   }
  };
 }
 function assertDisposed(){
  assert.equal(checkouts,1);
  assert.equal(queries.length,atStall);
  assert.ok(!queries.includes('commit')&&!queries.includes('rollback'));
  assert.deepEqual(releases,[true]);
  assert.deepEqual(seen.filter(([name])=>name==='release'),[['release',true]]);
  assert.ok(snapshot()===baseline,'Timed-out transaction changed persistent state');
 }
 const deadline=new Promise((_,reject)=>{
  watchdog=setTimeout(()=>reject(Error('Query acknowledgement did not fail closed')),10000);
 });
 try{
  await assert.rejects(()=>Promise.race([run({...options,connect}),deadline]),{message:'Candidate consent authorization unavailable'});
  assert.equal(typeof finish,'function');
  assert.ok(performance.now()-startedAt>=4900,'Statement failed before its acknowledgement deadline');
  assertDisposed();
 }finally{
  clearTimeout(watchdog);
  finish?.();
 }
 await new Promise(resolve=>setImmediate(resolve));
 await assertBackendGone(env,container,backendPid);
 assertDisposed();
 return {seen,queries,rows:heldResult.rows};
}

export async function verifyRealCandidateConsent({env,container,a,b,employer,enablePreference,disablePreference,snapshot}){
 const events=[],api=localCandidateConsent({env,container,observe:(...x)=>events.push(x)});
 assert.throws(()=>createVerifiedCandidateConsent({enabled:true,connect:async()=>{},auth:{getClaims:async()=>{},getUser:async()=>{}},issuer:'http://127.0.0.1:54321/auth/v1'}));
 const denied=fn=>assert.rejects(fn,{message:'Candidate consent authorization unavailable'});
 const revisionRequest={action:'revision'};
 const confirmation=(revision,granted=true)=>({action:'confirm',revision,granted,locale:'en',confirmed:true});
 console.log('CONSENT CHECKPOINT setup-start');
 disablePreference();enablePreference();
 console.log('CONSENT CHECKPOINT preferences-ready');
 const ready=await api.execute(b.token,revisionRequest);
 console.log('CONSENT CHECKPOINT revision-request-complete status='+String(ready?.status));
 assert.equal(ready.status,'confirmation_required');assert.equal(ready.deliveryAuthorized,false);assert.match(ready.revision,uuid);
 const baseline=snapshot();
 console.log('CONSENT CHECKPOINT revision-deadline-start');
 const revisionStall=await verifyQueryDeadline({
  env,container,snapshot,statement:'review_candidate_alert_consent_revision()',lateSuccess:true,
  run:options=>createCandidateConsentTransaction(options).execute(b.token,revisionRequest)
 });
 assert.ok(revisionStall.rows[0].revision===ready.revision);
 console.log('CONSENT CHECKPOINT revision-deadline-complete');
 console.log('CONSENT CHECKPOINT confirmation-deadline-start');
 const confirmationStall=await verifyQueryDeadline({
  env,container,snapshot,statement:'review_set_candidate_alert_consent(',
  run:options=>createCandidateConsentTransaction(options).execute(b.token,confirmation(ready.revision))
 });
 assert.equal(confirmationStall.rows[0].accepted,true);
 console.log('CONSENT CHECKPOINT confirmation-deadline-complete');
 assert.ok(snapshot()===baseline,'Consent changed after acknowledgement timeout');
 console.log('PASS consent revision and confirmation deadlines, exact state preserved and both backends terminated');
 console.log('CONSENT CHECKPOINT foreign-revision-start');
 assert.deepEqual(await api.execute(a.token,confirmation(ready.revision)),{status:'not_confirmed',deliveryAuthorized:false});
 console.log('CONSENT CHECKPOINT foreign-revision-complete');
 assert.ok(snapshot()===baseline,'Foreign revision changed state');
 const before=events.length,parts=b.token.split('.');
 const forged=[parts[0],parts[1],(parts[2][0]==='A'?'B':'A')+parts[2].slice(1)].join('.');
 console.log('CONSENT CHECKPOINT forged-token-start');
 await denied(()=>api.execute(forged,revisionRequest));
 console.log('CONSENT CHECKPOINT forged-token-complete');
 await denied(()=>api.execute(b.token,{...confirmation(ready.revision),ownerId:a.id}));
 assert.equal(events.length,before,'Unverified request opened database connection');
 console.log('CONSENT CHECKPOINT employer-denial-start');
 await denied(()=>api.execute(employer.token,revisionRequest));
 console.log('CONSENT CHECKPOINT employer-denial-complete');
 assert.ok(snapshot()===baseline,'Denied requests changed state');
 console.log('CONSENT CHECKPOINT confirm-start');
 assert.deepEqual(await api.execute(b.token,confirmation(ready.revision)),{status:'confirmed',deliveryAuthorized:false});
 console.log('CONSENT CHECKPOINT confirm-complete');
 const next=await api.execute(b.token,revisionRequest);
 console.log('CONSENT CHECKPOINT next-revision-complete status='+String(next?.status));
 assert.equal(next.status,'confirmation_required');assert.notEqual(next.revision,ready.revision);
 const confirmed=snapshot();
 assert.deepEqual(await api.execute(b.token,confirmation(ready.revision)),{status:'not_confirmed',deliveryAuthorized:false});
 assert.ok(snapshot()===confirmed,'Stale confirmation changed state');
 const rollbackEvents=[],failing=localCandidateConsent({env,container,failPrecommit:true,observe:(...x)=>rollbackEvents.push(x)});
 await denied(()=>failing.execute(b.token,confirmation(next.revision,false)));
 assert.ok(rollbackEvents.some(([k,v])=>k==='consent'&&v===true),'Real mutation did not execute');
 assert.ok(rollbackEvents.some(([k,v])=>k==='rollback'&&v===true),'Real rollback not confirmed');
 assert.ok(rollbackEvents.some(([k,v])=>k==='release'&&v===true),'Failed connection not discarded');
 assert.ok(snapshot()===confirmed,'Rollback failed to restore exact state');
 assert.deepEqual(await api.execute(b.token,confirmation(next.revision,false)),{status:'confirmed',deliveryAuthorized:false});
 disablePreference();
 assert.deepEqual(await api.execute(b.token,revisionRequest),{status:'unavailable',deliveryAuthorized:false});
 console.log('PASS actual candidate consent adapter: real provider signature verification, hosted issuer boundary, foreign revision, owner injection, employer denial, real PostgreSQL mutation, stale denial, precommit rollback and disposal');
}
export async function verifyRevokedCandidateConsent({env,container,revoked}){
 const events=[],api=localCandidateConsent({env,container,observe:(...x)=>events.push(x)});
 await assert.rejects(()=>api.execute(revoked.token,{action:'revision'}),{message:'Candidate consent authorization unavailable'});
 // The review schema has already been cleaned; denial must precede any
 // attempted private consent operation, not rely on a missing SQL routine.
 assert.ok(events.length===0||events.some(([k,v])=>k==='gate'&&v===false),'Revoked credential did not fail at authorization boundary');
 assert.ok(!events.some(([k])=>k==='commit'),'Revoked credential committed');
 console.log('PASS actual candidate consent adapter authorization after real provider logout');
}

export async function verifyRealCandidateReservation({env,container,token,foreignToken,employerToken,alertId,alternateAlertId,jobId,revision,snapshot,quotaSnapshot,seedQuota,verifyQuotaIsolation,freshJobId,freshSnapshot,readbackJobId,readbackSnapshot}){
 const events=[],api=localCandidateConsent({env,container,reservation:true,observe:(...x)=>events.push(x)});
 const request={action:'reserve',alertId,jobId,revision};
 const denied=fn=>assert.rejects(fn,{message:'Candidate consent authorization unavailable'});
 const baseline=snapshot();assert.equal(baseline,'0');
 const parts=token.split('.'),forged=[parts[0],parts[1],(parts[2][0]==='A'?'B':'A')+parts[2].slice(1)].join('.');
 await denied(()=>api.execute(forged,request));await denied(()=>api.execute(token,{...request,ownerId:alertId}));assert.equal(events.length,0);
 await denied(()=>api.execute(employerToken,request));
 assert.deepEqual(await api.execute(foreignToken,request),{status:'not_reserved',deliveryAuthorized:false});assert.equal(snapshot(),baseline);
 const failed=[],failing=localCandidateConsent({env,container,reservation:true,failPrecommit:true,observe:(...x)=>failed.push(x)});
 await denied(()=>failing.execute(token,request));assert.ok(failed.some(([k,v])=>k==='reservation'&&v==='reserved_for_review'));assert.ok(failed.some(([k,v])=>k==='rollback'&&v===true));assert.ok(failed.some(([k,v])=>k==='release'&&v===true));assert.equal(snapshot(),baseline);
 const reservationStall=await verifyQueryDeadline({
  env,container,snapshot,statement:'review_reserve_candidate_alert(',
  run:options=>createCandidateReservationTransaction(options).execute(token,request)
 });
 assert.deepEqual(reservationStall.rows[0].result,{status:'reserved_for_review',deliveryAuthorized:false});
 assert.equal(snapshot(),baseline);
 console.log('PASS reservation insert acknowledgement deadline, backend terminated and no reservation persisted');
 // Competing actual server adapter transactions use independent connections
 // and distinct matching alerts for the same candidate/vacancy boundary.
 assert.match(alternateAlertId,uuid);assert.notEqual(alternateAlertId,alertId);
 const competing={...request,alertId:alternateAlertId};
 // The HTTP boundary is invoked in-process, never registered on a listener.
 const origin='https://review.example.invalid',url=origin+'/review/candidate-alert-reservation';
 const httpInput=(credential,operation)=>new Request(url,{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+credential},body:JSON.stringify({alertId:operation.alertId,jobId:operation.jobId,revision:operation.revision})});
 // Local fixture admission authenticates the exact bearer. It is not a
 // durable quota implementation and does not authorize the transaction.
 const admit=async credential=>{await localVerifier(env)(credential);return true;};
 const http=createCandidateReservationReviewHandler({enabled:true,origin,admit,execute:api.execute});
 const foreign=await http(httpInput(foreignToken,request));assert.equal(foreign.status,200);assert.deepEqual(await foreign.json(),{status:'not_reserved',deliveryAuthorized:false});assert.equal(snapshot(),baseline);
 const forbidden=await http(httpInput(employerToken,request));assert.equal(forbidden.status,503);assert.deepEqual(await forbidden.json(),{status:'outcome_unconfirmed',deliveryAuthorized:false});assert.equal(snapshot(),baseline);
 const durableEvents=[],durable=createDurableCandidateReservationReviewTransaction({...localCandidateOptions({env,container,observe:(...x)=>durableEvents.push(x)}),origin});
 assert.equal(quotaSnapshot(),'1');
 // Exercise the durable factory, not the provider-only admission fixture.
 await verifyQuotaIsolation(async({peerQuota,employerQuota,peerReservation})=>{
  assert.equal(peerQuota(),'0');assert.equal(employerQuota(),'0');assert.equal(peerReservation(),'0');
  const malformed=await durable(new Request(url,{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({alertId,jobId,revision,ownerId:alertId})}));
  assert.equal(malformed.status,400);assert.deepEqual(await malformed.json(),{status:'invalid_request',deliveryAuthorized:false});assert.equal(durableEvents.length,0);
  const wrongRole=await durable(httpInput(employerToken,request));assert.equal(wrongRole.status,503);assert.deepEqual(await wrongRole.json(),{status:'unavailable',deliveryAuthorized:false});
  assert.equal(employerQuota(),'0');assert.equal(quotaSnapshot(),'1');assert.ok(!durableEvents.some(([k])=>k==='admission'||k==='reservation'||k==='commit'));
  durableEvents.length=0;
  // Foreign candidate can spend only its own quota, without accessing the
  // target's alert. Two concurrent attempts must debit that peer exactly twice.
  const foreignResponses=await Promise.all([durable(httpInput(foreignToken,request)),durable(httpInput(foreignToken,competing))]);
  for(const response of foreignResponses){assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store, private');assert.deepEqual(await response.json(),{status:'not_reserved',deliveryAuthorized:false});}
  assert.equal(peerQuota(),'2');assert.equal(employerQuota(),'0');assert.equal(quotaSnapshot(),'1');assert.equal(snapshot(),baseline);assert.equal(peerReservation(),'0');
  assert.equal(durableEvents.filter(([k,v])=>k==='admission'&&v===true).length,2);assert.equal(durableEvents.filter(([k,v])=>k==='reservation'&&v==='not_reserved').length,2);assert.equal(durableEvents.filter(([k,v])=>k==='commit'&&v===true).length,4);
  durableEvents.length=0;
 });
 console.log('PASS durable HTTP cross-account quota isolation: malformed no debit, employer denied, foreign candidate own quota only, concurrent foreign alert denial, exact peer cleanup');
 // Hold only the target's existing rate counter from a distinct disposable
 // connection. The real HTTP admission must hit its database lock timeout,
 // not misreport a confirmed quota exhaustion or start reservation work.
 const actor=(await localVerifier(env)(token)).sub;
 const holder=await connectOwner(container,env.PK_LOCAL_DB_MARKER);
 let holderCommitted=false;
 try{
  assert.equal((await holder.query('begin isolation level read committed read write')).command,'BEGIN');
  const locked=await holder.query('select user_id from private.candidate_alert_review_rate_limits where user_id=$1::uuid for update',[actor]);
  assert.deepEqual(locked.rows,[{user_id:actor}]);
  const beforeTimeout=durableEvents.length;
  const response=await durable(httpInput(token,request));assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable',deliveryAuthorized:false});
  const observed=durableEvents.slice(beforeTimeout);
  assert.equal(observed.filter(([k])=>k==='connection').length,1);
  assert.ok(observed.some(([k,v])=>k==='release'&&v===true));assert.ok(!observed.some(([k])=>k==='commit'||k==='reservation'||k==='admission'));
  assert.equal((await holder.query('rollback')).command,'ROLLBACK');holderCommitted=true;
 }finally{await holder.release(!holderCommitted);}
 assert.equal(quotaSnapshot(),'1');assert.equal(snapshot(),baseline);
 // Do not mix the expected failed connection with the later race evidence.
 durableEvents.length=0;
 console.log('PASS durable HTTP quota lock timeout: actual independent counter lock, fail closed, failed connection disposal, unchanged quota and no reservation');
 // Cancel at the confirmed physical admission COMMIT, before a second checkout.
 const admissionAbort=new AbortController(),cancelEvents=[];
 const cancelled=createDurableCandidateReservationReviewTransaction({...localCandidateOptions({env,container,observe:(...x)=>{cancelEvents.push(x);if(x[0]==='commit'&&x[1]===true)admissionAbort.abort();}}),origin});
 const cancelledResponse=await cancelled(new Request(httpInput(token,request),{signal:admissionAbort.signal}));
 assert.equal(cancelledResponse.status,503);assert.equal(cancelledResponse.headers.get('cache-control'),'no-store, private');assert.deepEqual(await cancelledResponse.json(),{status:'unavailable',deliveryAuthorized:false});
 assert.equal(cancelEvents.filter(([k])=>k==='connection').length,1);assert.equal(cancelEvents.filter(([k,v])=>k==='commit'&&v===true).length,1);
 assert.ok(cancelEvents.some(([k,v])=>k==='admission'&&v===true));assert.ok(cancelEvents.some(([k,v])=>k==='release'&&v===false));assert.ok(!cancelEvents.some(([k])=>k==='reservation'||k==='rollback'));
 assert.equal(quotaSnapshot(),'2');assert.equal(snapshot(),baseline);
 console.log('PASS actual admission cancellation after committed debit: no second checkout or reservation, exact retained quota, no retry or rollback');
 // Admission must still commit when only the owned alert row is locked.
 // The reservation's eligibility locks then encounter a real lock timeout.
 const reservationHolder=await connectOwner(container,env.PK_LOCAL_DB_MARKER);
 let reservationHolderRolledBack=false;
 try{
  assert.equal((await reservationHolder.query('begin isolation level read committed read write')).command,'BEGIN');
  const locked=await reservationHolder.query('select id from public.candidate_job_alerts where user_id=$1::uuid and id=$2::uuid for update',[actor,alertId]);
  assert.deepEqual(locked.rows,[{id:alertId}]);
  const response=await durable(httpInput(token,request));assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'outcome_unconfirmed',deliveryAuthorized:false});assert.equal(response.headers.get('cache-control'),'no-store, private');
  assert.equal(durableEvents.filter(([k])=>k==='connection').length,2);
  assert.equal(durableEvents.filter(([k,v])=>k==='commit'&&v===true).length,1);
  assert.ok(durableEvents.some(([k,v])=>k==='admission'&&v===true));
  assert.ok(durableEvents.some(([k,v])=>k==='release'&&v===true));assert.ok(!durableEvents.some(([k])=>k==='reservation'));
  assert.equal((await reservationHolder.query('rollback')).command,'ROLLBACK');reservationHolderRolledBack=true;
 }finally{await reservationHolder.release(!reservationHolderRolledBack);}
 assert.equal(quotaSnapshot(),'3');assert.equal(snapshot(),baseline);
 durableEvents.length=0;
 console.log('PASS durable HTTP reservation lock timeout: committed debit retained, actual owned alert lock, unconfirmed outcome, failed connection disposal and no new reservation');
 const failedHttpEvents=[],failedHttp=createDurableCandidateReservationReviewTransaction({...localCandidateOptions({env,container,failVerification:4,observe:(...x)=>failedHttpEvents.push(x)}),origin});
 const unconfirmed=await failedHttp(httpInput(token,request));assert.equal(unconfirmed.status,503);assert.deepEqual(await unconfirmed.json(),{status:'outcome_unconfirmed',deliveryAuthorized:false});assert.equal(quotaSnapshot(),'4');assert.equal(snapshot(),baseline);
 assert.ok(failedHttpEvents.some(([k,v])=>k==='reservation'&&v==='reserved_for_review'));assert.ok(failedHttpEvents.some(([k,v])=>k==='rollback'&&v===true));assert.equal(failedHttpEvents.filter(([k,v])=>k==='commit'&&v===true).length,1);
 const beforeRace=events.length;
 const results=await Promise.all([api.execute(token,request),(async()=>{const response=await durable(httpInput(token,competing));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store, private');return response.json();})()]);
 assert.deepEqual(results.map(r=>r.status).sort(),['not_reserved','reserved_for_review']);
 assert.ok(results.every(r=>r.deliveryAuthorized===false&&Object.keys(r).length===2));
 assert.equal(events.slice(beforeRace).filter(([k])=>k==='connection').length,1);
 assert.equal(events.slice(beforeRace).filter(([k,v])=>k==='commit'&&v===true).length,1);
 assert.equal(durableEvents.filter(([k])=>k==='connection').length,2);assert.equal(durableEvents.filter(([k,v])=>k==='commit'&&v===true).length,2);
 assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'5');
 assert.deepEqual(await api.execute(token,request),{status:'not_reserved',deliveryAuthorized:false});
 assert.deepEqual(await api.execute(token,competing),{status:'not_reserved',deliveryAuthorized:false});assert.equal(snapshot(),'1');
 const replay=await durable(httpInput(token,competing));assert.equal(replay.status,200);assert.deepEqual(await replay.json(),{status:'not_reserved',deliveryAuthorized:false});assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'6');
 // Exercise uncertain acknowledgement of a real committed duplicate
 // reservation attempt. Preserve the existing concurrent mutation test.
 {
  const seen=[],queries=[],options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  let checkouts=0;
  const uncertain=createDurableCandidateReservationReviewTransaction({...options,origin,connect:async()=>{
   const actual=await options.connect(),n=++checkouts;
   return {...actual,async query(sql,params){
    queries.push([n,sql]);const result=await actual.query(sql,params);
    if(n===2&&sql==='commit'){assert.equal(result.command,'COMMIT');throw Error('Synthetic lost reservation commit acknowledgement');}
    return result;
   }};
  }});
  const response=await uncertain(httpInput(token,competing));
  assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'outcome_unconfirmed',deliveryAuthorized:false});
  assert.equal(response.headers.get('cache-control'),'no-store, private');
  assert.equal(checkouts,2);assert.deepEqual(queries.at(-1),[2,'commit']);
  assert.deepEqual(seen.filter(([k])=>k==='commit'),[['commit',true],['commit',true]]);
  assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',false],['release',true]]);
  assert.deepEqual(seen.filter(([k])=>k==='reservation'),[['reservation','not_reserved']]);
  assert.ok(!seen.some(([k])=>k==='rollback'));
  assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'7');
 }
 console.log('PASS actual candidate duplicate reservation lost COMMIT acknowledgement: exact committed debit and existing reservation preserved, no subsequent SQL or retry');
 // W06: preserve existing reservation and independently committed debit
 // when reservation-stage postcommit readback acknowledgement stalls.
 {
  const seen=[],queries=[],options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  let checkouts=0,finish,terminalSql,reads=0;
  const stalled=createDurableCandidateReservationReviewTransaction({...options,origin,connect:async()=>{
   const actual=await options.connect(),n=++checkouts;
   return {...actual,async query(sql,params){
    queries.push([n,sql]);const result=await actual.query(sql,params);
    if(n===2&&sql.includes(' as pool_clean,')&&++reads===2){
     terminalSql=sql;
     return new Promise((_,reject)=>{finish=()=>reject(Error('Synthetic late reservation readback'));});
    }
    return result;
   }};
  }});
  try{
   const response=await stalled(httpInput(token,competing));
   assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'outcome_unconfirmed',deliveryAuthorized:false});
   assert.equal(response.headers.get('cache-control'),'no-store, private');
   assert.equal(typeof finish,'function');assert.equal(checkouts,2);
   assert.deepEqual(queries.at(-1),[2,terminalSql]);
   assert.deepEqual(seen.filter(([k])=>k==='commit'),[['commit',true],['commit',true]]);
   assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',false],['release',true]]);
   assert.deepEqual(seen.filter(([k])=>k==='reservation'),[['reservation','not_reserved']]);
   assert.ok(!seen.some(([k])=>k==='rollback'));
   assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'8');
  }finally{if(finish)finish();}
  const count=queries.length;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queries.length,count);assert.equal(checkouts,2);
  assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',false],['release',true]]);
  assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'8');
 }
 console.log('PASS actual reservation postcommit readback deadline: existing reservation and exact debit preserved, late rejection isolated, no subsequent SQL or retry');
 seedQuota(9,false);const beforeQuotaRace=durableEvents.length;
 const quotaResponses=await Promise.all([durable(httpInput(token,request)),durable(httpInput(token,competing))]);assert.deepEqual(quotaResponses.map(r=>r.status).sort((a,b)=>a-b),[200,429]);
 for(const response of quotaResponses)assert.deepEqual(await response.json(),{status:response.status===429?'rate_limited':'not_reserved',deliveryAuthorized:false});
 assert.equal(quotaSnapshot(),'10');assert.equal(snapshot(),'1');assert.equal(durableEvents.slice(beforeQuotaRace).filter(([k])=>k==='reservation').length,1);
 const limited=await durable(httpInput(token,request));assert.equal(limited.status,429);assert.deepEqual(await limited.json(),{status:'rate_limited',deliveryAuthorized:false});assert.equal(quotaSnapshot(),'10');
 seedQuota(10,true);const renewed=await durable(httpInput(token,request));assert.equal(renewed.status,200);assert.deepEqual(await renewed.json(),{status:'not_reserved',deliveryAuthorized:false});assert.equal(quotaSnapshot(),'1');
 // B03-U: lose the acknowledgement of a genuinely new reservation,
 // independently of the existing duplicate and concurrency regressions.
 {
  assert.match(freshJobId,uuid);assert.notEqual(freshJobId,jobId);
  assert.equal(freshSnapshot(),'0');
  const fresh={...request,jobId:freshJobId},seen=[],queries=[];
  const options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  let checkouts=0;
  const uncertain=createDurableCandidateReservationReviewTransaction({...options,origin,connect:async()=>{
   const actual=await options.connect(),n=++checkouts;
   return {...actual,async query(sql,params){
    queries.push([n,sql]);const result=await actual.query(sql,params);
    if(n===2&&sql==='commit'){assert.equal(result.command,'COMMIT');throw Error('Synthetic lost new reservation acknowledgement');}
    return result;
   }};
  }});
  const response=await uncertain(httpInput(token,fresh));
  assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store, private');
  assert.deepEqual(await response.json(),{status:'outcome_unconfirmed',deliveryAuthorized:false});
  assert.equal(checkouts,2);assert.deepEqual(queries.at(-1),[2,'commit']);
  assert.deepEqual(seen.filter(([k])=>k==='commit'),[['commit',true],['commit',true]]);
  assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',false],['release',true]]);
  assert.deepEqual(seen.filter(([k])=>k==='reservation'),[['reservation','reserved_for_review']]);
  assert.ok(!seen.some(([k])=>k==='rollback'));
  assert.equal(freshSnapshot(),'1');assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'2');
  const replay=await durable(httpInput(token,{...fresh,alertId:alternateAlertId}));
  assert.equal(replay.status,200);assert.deepEqual(await replay.json(),{status:'not_reserved',deliveryAuthorized:false});
  assert.equal(freshSnapshot(),'1');assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'3');
 }
 console.log('PASS actual newly inserted reservation lost COMMIT acknowledgement: exact physical reservation and debit retained, no late SQL, destructive disposal and duplicate replay');
 // W07: a newly inserted reservation must remain durable when COMMIT is
 // acknowledged but the subsequent physical pool readback times out.
 {
  assert.match(readbackJobId,uuid);assert.notEqual(readbackJobId,freshJobId);
  assert.equal(readbackSnapshot(),'0');
  const newlyReserved={...request,jobId:readbackJobId},seen=[],queries=[],options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  // A failed probe must discard exactly once before propagating the error.
  const probeError=Error('Synthetic backend identification failure'),discards=[];
  await assert.rejects(identifyBackend({
   async query(){throw probeError;},
   async release(discard){discards.push(discard);}
  }),error=>error===probeError);
  assert.deepEqual(discards,[true]);
  let checkouts=0,finish,terminalSql,reads=0,backendPid;
  const stalled=createDurableCandidateReservationReviewTransaction({...options,origin,connect:async()=>{
   const actual=await options.connect(),n=++checkouts;
   if(n===2)backendPid=await identifyBackend(actual);
   return {...actual,async query(sql,params){
    queries.push([n,sql]);const result=await actual.query(sql,params);
    if(n===2&&sql.includes(' as pool_clean,')&&++reads===2){
     terminalSql=sql;
     return new Promise((_,reject)=>{finish=()=>reject(Error('Synthetic late new-reservation readback'));});
    }
    return result;
   }};
  }});
  try{
   const response=await stalled(httpInput(token,newlyReserved));
   assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'outcome_unconfirmed',deliveryAuthorized:false});
   assert.equal(response.headers.get('cache-control'),'no-store, private');
   assert.equal(typeof finish,'function');assert.equal(checkouts,2);
   assert.deepEqual(queries.at(-1),[2,terminalSql]);
   assert.deepEqual(seen.filter(([k])=>k==='commit'),[['commit',true],['commit',true]]);
   assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',false],['release',true]]);
   assert.deepEqual(seen.filter(([k])=>k==='reservation'),[['reservation','reserved_for_review']]);
   assert.ok(!seen.some(([k])=>k==='rollback'));
   assert.equal(readbackSnapshot(),'1');assert.equal(snapshot(),'1');assert.equal(quotaSnapshot(),'4');
  }finally{if(finish)finish();}
  const count=queries.length;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queries.length,count);assert.equal(checkouts,2);
  assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',false],['release',true]]);
  assert.equal(readbackSnapshot(),'1');assert.equal(quotaSnapshot(),'4');
  await assertBackendGone(env,container,backendPid);
  console.log('PASS discarded reservation backend: independent PostgreSQL probe confirms process termination after readback timeout; identity probe failure discards exactly once');
  const replay=await durable(httpInput(token,{...newlyReserved,alertId:alternateAlertId}));
  assert.equal(replay.status,200);assert.deepEqual(await replay.json(),{status:'not_reserved',deliveryAuthorized:false});
  assert.equal(readbackSnapshot(),'1');assert.equal(quotaSnapshot(),'5');
 }
 console.log('PASS actual newly inserted reservation postcommit readback timeout: confirmed row and debit retained, no late SQL, destructive disposal and duplicate replay');
 console.log('PASS durable reservation HTTP integration: committed quota before reservation, retained debit after rollback, concurrent final slot, confirmed 429, renewal and one durable reservation');
 console.log('PASS inactive reservation HTTP composition: actual provider admission fixture, foreign and employer denial, concurrent direct and HTTP transactions, minimal response and duplicate replay');
 console.log('PASS concurrent credential-bound reservation adapters across distinct alerts: independent commits, one durable admission, duplicate replay denial');
 console.log('PASS actual credential-bound reservation adapter: provider verification, foreign and employer denial, committed admission, duplicate denial, precommit rollback and disposal');
 return async()=>{await denied(()=>api.execute(token,request));const response=await http(httpInput(token,request));assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable',deliveryAuthorized:false});const durableDeleted=await durable(httpInput(token,request));assert.equal(durableDeleted.status,503);assert.deepEqual(await durableDeleted.json(),{status:'unavailable',deliveryAuthorized:false});assert.equal(quotaSnapshot(),'0');console.log('PASS actual reservation adapter rejects deleted provider credential');console.log('PASS inactive reservation HTTP review rejects deleted credential at admission');console.log('PASS durable reservation HTTP rejects deleted credential without recreating quota');};
}

export async function verifyRealCandidateAdmission({env,container,token,employerToken,snapshot,seed}){
 const events=[],api=localCandidateConsent({env,container,admission:true,observe:(...x)=>events.push(x)});
 const denied=fn=>assert.rejects(fn,{message:'Candidate consent authorization unavailable'});
 assert.equal(snapshot(),'0');
 await verifyConcurrentRelease(env,container);
 for(const fault of ['before','after']){
  const seen=[],faulted=localCandidateConsent({env,container,admission:true,contextFault:fault,observe:(...x)=>seen.push(x)});
  await denied(()=>faulted.admit(token));
  assert.ok(seen.some(([k])=>k==='context-fault'));assert.ok(seen.some(([k,v])=>k==='context'&&v===false));
  assert.equal(seen.some(([k])=>k==='admission'),fault==='after');
  assert.ok(seen.some(([k,v])=>k==='rollback'&&v===true));assert.ok(seen.some(([k,v])=>k==='release'&&v===true));
  assert.ok(!seen.some(([k])=>k==='commit'||k==='reservation'));assert.equal(snapshot(),'0');
 }
 console.log('PASS actual candidate database context readback: synthetic scalar drift before work and after quota mutation, rollback and unchanged quota');
 for(const kind of ['subject','session','anonymous','extra','legacy']){
  for(const phase of ['before','after']){
   const seen=[],faulted=localCandidateConsent({env,container,admission:true,contextFault:phase,contextKind:kind,observe:(...x)=>seen.push(x)});
   await denied(()=>faulted.admit(token));
   assert.ok(seen.some(([k])=>k==='context-fault'));
   assert.deepEqual(seen.filter(([k])=>k==='context').map(([,v])=>v),phase==='before'?[false]:[true,false]);
   assert.equal(seen.some(([k,v])=>k==='admission'&&v===true),phase==='after');
   assert.ok(seen.some(([k,v])=>k==='rollback'&&v===true));assert.ok(seen.some(([k,v])=>k==='release'&&v===true));
   assert.ok(!seen.some(([k])=>k==='commit'||k==='reservation'));assert.equal(snapshot(),'0');
  }
 }
 console.log('PASS actual candidate extended context integrity: scalar subject, JSON session, anonymity, extra claims and equivalent legacy JWT rejected before work and after debit, exact rollback and disposal');
 for(const fault of ['statement','lock','idle']){
  const seen=[],faulted=localCandidateConsent({env,container,admission:true,boundsFault:fault,observe:(...x)=>seen.push(x)});
  await denied(()=>faulted.admit(token));
  assert.deepEqual(seen.filter(([k])=>k==='bounds').map(([,v])=>v),[true,false]);
  assert.ok(seen.some(([k])=>k==='bounds-fault'));assert.ok(seen.some(([k,v])=>k==='admission'&&v===true));
  assert.ok(seen.some(([k,v])=>k==='rollback'&&v===true));assert.ok(seen.some(([k,v])=>k==='release'&&v===true));
  assert.ok(!seen.some(([k])=>k==='commit'||k==='reservation'));assert.equal(snapshot(),'0');
 }
 console.log('PASS actual precommit timeout integrity: statement, lock and idle setting drift after quota mutation, fail-closed rollback, exact unchanged quota and connection disposal');
 const admission={env,container,snapshot,run:options=>createCandidateAdmissionTransaction(options).admit(token)};
 const boundsReadback="select current_setting('statement_timeout'";
 const installClaims="select set_config('request.jwt.claims'";
 for(const test of [
  {statement:"select set_config('statement_timeout'",reads:0},
  {statement:boundsReadback,reads:1},
  {statement:installClaims,reads:1,claims:true},
  {statement:boundsReadback,occurrence:2,reads:2,claims:true,afterDebit:true}
 ]){
  const {queries,seen}=await verifyQueryDeadline({...admission,statement:test.statement,occurrence:test.occurrence});
  assert.equal(queries.filter(sql=>sql.startsWith(boundsReadback)).length,test.reads);
  assert.equal(queries.some(sql=>sql.startsWith(installClaims)),!!test.claims);
  assert.equal(queries.some(sql=>sql.includes(' as context_ok')),!!test.afterDebit);
  assert.equal(seen.some(([k,v])=>k==='admission'&&v===true),!!test.afterDebit);
  assert.equal(snapshot(),'0');
 }
 console.log('PASS actual transaction setup acknowledgement deadlines (timeout setup, pre-claims readback, claims installation, precommit readback): no follow-up SQL or retry, single destructive release, late rejection isolated and quota unchanged');
 for(const occurrence of [1,2]){
  const afterDebit=occurrence===2;
  for(const [statement,field,expected] of [
   [' as context_ok','context_ok',true],
   ['candidate_alert_lock_active_session()','active',true],
   ['select role from public.user_roles','role','candidate']
  ]){
   const {seen,rows}=await verifyQueryDeadline({...admission,statement,occurrence,lateSuccess:afterDebit});
   assert.equal(rows.length,1);
   assert.equal(rows[0][field],expected);
   assert.deepEqual(seen.filter(([name])=>name==='admission'),afterDebit?[['admission',true]]:[]);
   assert.equal(snapshot(),'0');
  }
 }
 const debitStall=await verifyQueryDeadline({...admission,statement:'review_admit_candidate_alert()'});
 assert.equal(debitStall.rows[0].allowed,true);
 assert.equal(snapshot(),'0');
 console.log('PASS context, session and role deadlines before and after debit, admission deadline, exact quota preserved, single discard, backend termination and no late SQL after resolution or rejection');
 // Real loopback Auth plus physical PostgreSQL; only the synthetic verifier
 // return is stalled after the provider has authenticated the same credential.
 for(const stallAt of [1,2]){
  const seen=[],options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  let invocations=0,finish;
  const stalled=createCandidateAdmissionTransaction({...options,verifyCredential:async credential=>{
   const claims=await options.verifyCredential(credential);
   if(++invocations===stallAt)return new Promise(resolve=>{finish=()=>resolve(claims);});
   return claims;
  }});
  await denied(()=>stalled.admit(token));
  assert.equal(invocations,stallAt);assert.equal(typeof finish,'function');
  assert.equal(seen.filter(([k])=>k==='connection').length,stallAt-1);
  assert.ok(!seen.some(([k])=>k==='commit'||k==='reservation'));
  if(stallAt===1)assert.equal(seen.length,0);
  else{assert.ok(seen.some(([k,v])=>k==='admission'&&v===true));assert.ok(seen.some(([k,v])=>k==='rollback'&&v===true));assert.ok(seen.some(([k,v])=>k==='release'&&v===true));}
  assert.equal(snapshot(),'0');const completed=seen.length;finish();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(seen.length,completed);assert.equal(invocations,stallAt);assert.equal(snapshot(),'0');
 }
 console.log('PASS actual candidate credential verification timeout: real provider initial denial before checkout, precommit stall rolls back physical quota, late results ignored and exact unchanged quota');
 // Hold the actual disposable client at the connector return boundary,
 // then hand it over only after the caller has timed out.
 {
  const seen=[],options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  let attempts=0,finish,lateQueries=0,releaseResult;
  const released=new Promise(resolve=>{releaseResult=resolve;});
  const stalled=createCandidateAdmissionTransaction({...options,connect:async()=>{
   attempts++;
   const actual=await options.connect();
   return new Promise(resolve=>{finish=()=>resolve({
    async query(...args){lateQueries++;return actual.query(...args);},
    async release(discard){try{await actual.release(discard);releaseResult({discard});}catch{releaseResult({failed:true});throw Error('Synthetic disposal failure');}}
   });});
  }});
  try{
   await denied(()=>stalled.admit(token));
   assert.equal(attempts,1);assert.equal(typeof finish,'function');assert.deepEqual(seen,[['connection']]);assert.equal(snapshot(),'0');
  }finally{if(finish){finish();assert.deepEqual(await released,{discard:true});}}
  assert.equal(lateQueries,0);assert.deepEqual(seen,[['connection'],['release',true]]);assert.equal(snapshot(),'0');
 }
 console.log('PASS actual candidate checkout deadline: late physical connection discarded without SQL, unchanged quota, no retry');
 await denied(()=>api.admit(employerToken));assert.equal(snapshot(),'0');
 const failed=[],failing=localCandidateConsent({env,container,admission:true,failPrecommit:true,observe:(...x)=>failed.push(x)});
 await denied(()=>failing.admit(token));assert.ok(failed.some(([k,v])=>k==='admission'&&v===true));assert.ok(failed.some(([k,v])=>k==='rollback'&&v===true));assert.ok(failed.some(([k,v])=>k==='release'&&v===true));assert.equal(snapshot(),'0');
 assert.equal(await api.admit(token),true);assert.equal(snapshot(),'1');
 const dirty=[],dirtyCheckout=localCandidateConsent({env,container,admission:true,poolFault:'checkout',observe:(...x)=>dirty.push(x)});
 await denied(()=>dirtyCheckout.admit(token));assert.deepEqual(dirty.filter(([k])=>k==='pool-clean').map(([,v])=>v),[false]);assert.ok(dirty.some(([k,v])=>k==='release'&&v===true));assert.ok(!dirty.some(([k])=>k==='admission'||k==='commit'));assert.equal(snapshot(),'1');
 let persisted=1;
 for(const fault of ['claims','timeout']){
  const seen=[],faulted=localCandidateConsent({env,container,admission:true,poolFault:fault,observe:(...x)=>seen.push(x)});
  await denied(()=>faulted.admit(token));assert.equal(snapshot(),String(++persisted));
  assert.ok(seen.some(([k,v])=>k==='commit'&&v===true));assert.ok(seen.some(([k,v])=>k==='release'&&v===true));assert.ok(!seen.some(([k])=>k==='rollback'||k==='reservation'));
  assert.deepEqual(seen.filter(([k])=>k==='pool-clean').map(([,v])=>v),fault==='claims'?[true,false]:[true,true]);
 }
 console.log('PASS actual candidate connection hygiene: dirty checkout denied, postcommit claim and timeout contamination discarded, exact committed debit preserved');
 await verifyActiveCancellation({env,container,token,snapshot,postcommit:false});
 assert.equal(snapshot(),String(persisted));
 await verifyActiveCancellation({env,container,token,snapshot,postcommit:true});
 assert.equal(snapshot(),String(++persisted));
 console.log('PASS active PostgreSQL query cancellation before and after commit, PgSleep and SQLSTATE 57014 confirmed, exact backend exit, single discard, exact quota and no further SQL or retry');
 // Complete actual physical disposal first, then stall only its trusted
 // acknowledgement. Prove the committed/rolled-back row count independently.
 for(const failPrecommit of [true,false]){
  const seen=[],options=localCandidateOptions({env,container,failPrecommit,observe:(...x)=>seen.push(x)});
  let releaseCalls=0,finish;
  const stalled=createCandidateAdmissionTransaction({...options,connect:async()=>{
   const actual=await options.connect();
   return {...actual,async release(discard){
    releaseCalls++;await actual.release(discard);
    return new Promise(resolve=>{finish=resolve;});
   }};
  }});
  try{
   await denied(()=>stalled.admit(token));
   assert.equal(releaseCalls,1);assert.equal(typeof finish,'function');
   assert.equal(seen.filter(([k])=>k==='connection').length,1);
   assert.ok(seen.some(([k,v])=>k==='admission'&&v===true));
   assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',failPrecommit]]);
   assert.equal(seen.filter(([k,v])=>k==='commit'&&v===true).length,failPrecommit?0:1);
   assert.equal(seen.filter(([k,v])=>k==='rollback'&&v===true).length,failPrecommit?1:0);
   assert.ok(!seen.some(([k])=>k==='reservation'));
   assert.equal(snapshot(),String(failPrecommit?persisted:++persisted));
  }finally{if(finish)finish();}
  const completed=seen.length;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(seen.length,completed);assert.equal(releaseCalls,1);assert.equal(snapshot(),String(persisted));
 }
 console.log('PASS actual candidate release acknowledgement deadline: physical commit or rollback preserved, exact quota, single release, no retry or late SQL');
 // Suppress the actual successful commit acknowledgement after physical
 // persistence; the adapter must not issue ROLLBACK or readback SQL.
 {
  const seen=[],queries=[],options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  const uncertain=createCandidateAdmissionTransaction({...options,connect:async()=>{
   const actual=await options.connect();
   return {...actual,async query(sql,params){
    queries.push(sql);
    const result=await actual.query(sql,params);
    if(sql==='commit'){assert.equal(result.command,'COMMIT');throw Error('Synthetic lost commit acknowledgement');}
    return result;
   }};
  }});
  await denied(()=>uncertain.admit(token));
  assert.equal(queries.at(-1),'commit');
  assert.equal(seen.filter(([k])=>k==='connection').length,1);
  assert.deepEqual(seen.filter(([k])=>k==='commit'),[['commit',true]]);
  assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',true]]);
  assert.ok(!seen.some(([k])=>k==='rollback'||k==='reservation'));
  assert.equal(snapshot(),String(++persisted));
 }
 console.log('PASS actual candidate admission lost COMMIT acknowledgement: physical debit preserved, no subsequent SQL, destructive release and no retry');
 // Suppress acknowledgement after actual physical commit until the
 // application deadline expires; late rejection cannot resume work.
 {
  const seen=[],queries=[],options=localCandidateOptions({env,container,observe:(...x)=>seen.push(x)});
  let finish;
  const stalled=createCandidateAdmissionTransaction({...options,connect:async()=>{
   const actual=await options.connect();
   return {...actual,async query(sql,params){
    queries.push(sql);const result=await actual.query(sql,params);
    if(sql==='commit'){
     assert.equal(result.command,'COMMIT');
     return new Promise((_,reject)=>{finish=()=>reject(Error('Synthetic late COMMIT acknowledgement'));});
    }
    return result;
   }};
  }});
  await denied(()=>stalled.admit(token));
  assert.equal(queries.at(-1),'commit');
  assert.deepEqual(seen.filter(([k])=>k==='commit'),[['commit',true]]);
  assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',true]]);
  assert.ok(!seen.some(([k])=>k==='rollback'||k==='reservation'));
  assert.equal(snapshot(),String(++persisted));
  const count=queries.length;assert.equal(typeof finish,'function');finish();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queries.length,count);assert.equal(snapshot(),String(persisted));
 }
 console.log('PASS actual bounded COMMIT acknowledgement: committed debit retained, late rejection isolated, destructive disposal, no further SQL');
 // W05: stall only acknowledgements after actual physical SQL completes.
 for(const boundary of ['initial','begin','rollback','postcommit']){
  const seen=[],queries=[],options=localCandidateOptions({env,container,failPrecommit:boundary==='rollback',observe:(...x)=>seen.push(x)});
  let finish,terminalSql,reads=0;
  const stalled=createCandidateAdmissionTransaction({...options,connect:async()=>{
   const actual=await options.connect();
   return {...actual,async query(sql,params){
    queries.push(sql);const result=await actual.query(sql,params);
    const pool=sql.includes(' as pool_clean,');if(pool)reads++;
    const match=boundary==='initial'?pool&&reads===1:boundary==='postcommit'?pool&&reads===2:boundary==='begin'?sql.startsWith('begin'):sql==='rollback';
    if(!match)return result;
    terminalSql=sql;
    return new Promise((resolve,reject)=>{finish=boundary==='begin'||boundary==='postcommit'?()=>reject(Error('Synthetic late control acknowledgement')):()=>resolve(result);});
   }};
  }});
  try{
   await denied(()=>stalled.admit(token));
   assert.equal(typeof finish,'function');assert.equal(queries.at(-1),terminalSql);
   assert.equal(seen.filter(([k])=>k==='connection').length,1);
   assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',true]]);
   assert.equal(queries.filter(q=>q==='commit').length,boundary==='postcommit'?1:0);
   assert.equal(queries.filter(q=>q==='rollback').length,boundary==='rollback'?1:0);
   assert.equal(snapshot(),String(boundary==='postcommit'?++persisted:persisted));
  }finally{if(finish)finish();}
  const count=queries.length;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queries.length,count);assert.deepEqual(seen.filter(([k])=>k==='release'),[['release',true]]);
  assert.equal(snapshot(),String(persisted));
 }
 console.log('PASS actual bounded transaction control: initial readback, BEGIN, ROLLBACK and postcommit readback, exact physical quota, single destructive release and no late SQL');
 seed(9,false);const before=events.length;
 const results=await Promise.all([api.admit(token),api.admit(token)]);assert.deepEqual(results.sort(),[false,true]);assert.equal(snapshot(),'10');
 assert.equal(events.slice(before).filter(([k])=>k==='connection').length,2);assert.equal(events.slice(before).filter(([k,v])=>k==='commit'&&v===true).length,2);
 assert.equal(await api.admit(token),false);assert.equal(snapshot(),'10');
 seed(10,true);assert.equal(await api.admit(token),true);assert.equal(snapshot(),'1');
 console.log('PASS durable candidate admission: actual provider authorization, precommit rollback, concurrent final slot, committed exhaustion and window renewal');
 return async()=>{await denied(()=>api.admit(token));assert.equal(snapshot(),'0');console.log('PASS candidate admission deleted credential and counter cascade');};
}
