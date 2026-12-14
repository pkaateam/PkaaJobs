// B01-D01-C review only. No HTTP route, grants, scheduler or delivery.
// Reuse the project-pinned provider verifier; never decode unverified JWTs.
// connect must return a dedicated PostgreSQL client with release(destroy).
import {createSupabaseCredentialVerifier} from './supabase-credential-verifier.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const denied=()=>Error('Candidate consent authorization unavailable');
// Snapshot only ordinary own enumerable data properties. Never execute an
// accessor or spread a caller object after validating a different value.
function snapshotRequest(input){
 try{
  if(input===null||typeof input!=='object')throw denied();
  const proto=Object.getPrototypeOf(input);
  if(proto!==Object.prototype&&proto!==null)throw denied();
  const descriptors=Object.getOwnPropertyDescriptors(input),snapshot=Object.create(null);
  for(const key of Reflect.ownKeys(descriptors)){
   const d=descriptors[key];
   if(typeof key!=='string'||!d.enumerable||!Object.hasOwn(d,'value'))throw denied();
   snapshot[key]=d.value;
  }
  return Object.freeze(snapshot);
 }catch{throw denied();}
}
const single=r=>{if(!Array.isArray(r?.rows)||r.rows.length!==1)throw denied();return r.rows[0];};
export function createVerifiedCandidateConsent({enabled=false,connect,auth,issuer,now=Date.now}={}){
 return createCandidateConsentTransaction({enabled,connect,verifyCredential:createSupabaseCredentialVerifier({auth,issuer,now}),now});
}
// Trusted server dependency only. The hosted factory retains the pinned issuer
// policy. The disposable runtime composes this same transaction with local Auth.
export function createCandidateConsentTransaction(options={}){
 return createCandidateReviewTransaction(options,false);
}
// B03-D: separate reservation-only API; existing consent API cannot reserve.
export function createVerifiedCandidateReservation({enabled=false,connect,auth,issuer,now=Date.now}={}){
 return createCandidateReservationTransaction({enabled,connect,verifyCredential:createSupabaseCredentialVerifier({auth,issuer,now}),now});
}
export function createCandidateReservationTransaction(options={}){
 return createCandidateReviewTransaction(options,true);
}
// B03-G: separate credential-only admission API. No caller quota/identity.
export function createVerifiedCandidateAdmission({enabled=false,connect,auth,issuer,now=Date.now}={}){
 return createCandidateAdmissionTransaction({enabled,connect,verifyCredential:createSupabaseCredentialVerifier({auth,issuer,now}),now});
}
export function createCandidateAdmissionTransaction(options={}){
 const tx=createCandidateReviewTransaction(options,'admission');
 return Object.freeze({admit:credential=>tx.execute(credential,{action:'admit'})});
}
function createCandidateReviewTransaction({enabled=false,connect,verifyCredential:verify,now=Date.now}={},reservationOnly){
 if([connect,verify,now].some(f=>typeof f!=='function'))throw denied();
 // Bound each candidate-only verification, including precommit verification
 // while a physical transaction is open. Late provider results cannot resume
 // database work. This is not cancellation of the underlying provider call.
 async function verifyBounded(credential){
  const deadline=performance.now()+5000;
  let timer;
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(denied()),5000);});
   const claims=await Promise.race([Promise.resolve().then(()=>verify(credential)),timeout]);
   if(performance.now()>=deadline)throw denied();
   return claims;
  }finally{clearTimeout(timer);}
 }
 // B03-R: bound acquisition before SQL. A late connection belongs only
 // to the discard path; never resume a timed-out transaction or retry.
 async function checkoutBounded(){
  const deadline=performance.now()+5000;
  let expired=false,timer;
  const acquisition=Promise.resolve().then(()=>connect()).then(candidate=>{
   if(expired||performance.now()>=deadline){
    // Observe rejection, even if the trusted connector's disposal fails.
    // A late acquisition is never returned to execute or queried.
    void Promise.resolve().then(()=>candidate?.release(true)).catch(()=>{});
    throw denied();
   }
   return candidate;
  });
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(denied());},5000);});
   return await Promise.race([acquisition,timeout]);
  }finally{clearTimeout(timer);}
 }
 // B03-S: bound waiting for the single, final release invocation.
 // Do not issue a second release or SQL after the connector owns disposal.
 async function releaseBounded(client,discard){
  const deadline=performance.now()+5000;
  let timer;
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(denied()),5000);});
   await Promise.race([Promise.resolve().then(()=>client.release(discard)),timeout]);
   if(performance.now()>=deadline)throw denied();
  }finally{clearTimeout(timer);}
 }
 // B03-W03: bound transaction control, timeout setup and pool readback acknowledgements.
 // Readback is used only before BEGIN or after confirmed COMMIT.
 // A failed BEGIN or COMMIT never permits follow-up SQL.
 async function controlBounded(client,statement,deadlineError=denied(),params=undefined){
  const deadline=performance.now()+5000;
  let timer;
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(deadlineError),5000);});
   const result=await Promise.race([Promise.resolve().then(()=>client.query(statement,params)),timeout]);
   if(performance.now()>=deadline)throw deadlineError;
   return result;
  }finally{clearTimeout(timer);}
 }
 async function execute(credential,request){
  if(enabled!==true)throw denied();
  // No caller-controlled identity, session, SQL or generic callback.
  request=snapshotRequest(request);
  let operation;
  if(reservationOnly==='admission'){
   if(!exact(request,['action'])||request.action!=='admit')throw denied();
   operation=Object.freeze({action:'admit'});
  }else if(reservationOnly){
   if(!exact(request,['action','alertId','jobId','revision'])||request.action!=='reserve'||![request.alertId,request.jobId,request.revision].every(uuid))throw denied();
   operation=Object.freeze({...request});
  }else if(exact(request,['action'])&&request.action==='revision')operation=Object.freeze({action:'revision'});
  else if(exact(request,['action','granted','locale','confirmed','revision'])&&request.action==='confirm'&&typeof request.granted==='boolean'&&['en','km','zh'].includes(request.locale)&&request.confirmed===true&&uuid(request.revision))operation=Object.freeze({...request});
  else throw denied();
  let client,started=false,committed=false;
  try{
   const claims=await verifyBounded(credential);
   const actor=claims.sub,session=claims.session_id,expiry=claims.exp;
   const active=()=>uuid(actor)&&uuid(session)&&claims.role==='authenticated'&&claims.is_anonymous===false&&Number.isSafeInteger(expiry)&&expiry>now()/1000;
   if(!active())throw denied();
   client=await checkoutBounded();
   if(typeof client?.query!=='function'||typeof client?.release!=='function')throw denied();
   // B03-N: the dedicated connection must start without any residual claims.
   // Preserve its original timeout settings and verify restoration after COMMIT.
   const readPoolState=async()=>{
    const state=single(await controlBounded(client,"select (nullif(current_setting('request.jwt.claims',true),'') is null and nullif(current_setting('request.jwt.claim',true),'') is null and nullif(current_setting('request.jwt.claim.sub',true),'') is null and nullif(current_setting('request.jwt.claim.role',true),'') is null and auth.uid() is null and auth.jwt() is null) as pool_clean,current_setting('statement_timeout') as pool_statement,current_setting('lock_timeout') as pool_lock,current_setting('idle_in_transaction_session_timeout') as pool_idle"));
    if(state.pool_clean!==true||![state.pool_statement,state.pool_lock,state.pool_idle].every(v=>typeof v==='string'&&v.length>0))throw denied();
    return [state.pool_statement,state.pool_lock,state.pool_idle];
   };
   const poolBaseline=await readPoolState();
   const begin=await controlBounded(client,'begin isolation level read committed read write');
   if(begin?.command!=='BEGIN')throw denied();
   started=true;
   // B03-I: fixed transaction-local bounds, never caller configurable.
   // Set before any claims or lifecycle locks. Fail closed if the client
   // cannot confirm the actual settings; timeout is not quota exhaustion.
   const setupDeadline=denied();
   const querySetup=async (statement,params)=>{
    try{
     return await controlBounded(client,statement,setupDeadline,params);
    }catch(error){
     // An unacknowledged command makes this connection unsafe for further SQL.
     if(error===setupDeadline)started=false;
     throw error;
    }
   };
   await querySetup("select set_config('statement_timeout','5s',true),set_config('lock_timeout','3s',true),set_config('idle_in_transaction_session_timeout','20s',true)");
   const verifyBounds=async()=>{
    const bounds=single(await querySetup("select current_setting('statement_timeout') as statement_limit,current_setting('lock_timeout') as lock_limit,current_setting('idle_in_transaction_session_timeout') as idle_limit"));
    if(bounds.statement_limit!=='5s'||bounds.lock_limit!=='3s'||bounds.idle_limit!=='20s')throw denied();
   };
   await verifyBounds();
   // Checkout and timeout setup can consume the remaining credential lifetime.
   // Never install a context already expired while obtaining the connection.
   if(!active())throw denied();
   const context=JSON.stringify({sub:actor,session_id:session,role:'authenticated',is_anonymous:false});
   await querySetup("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[context,actor,'authenticated']);
   // B03-O: reject even an equivalent legacy claims setting introduced
   // during a transaction; only the explicitly installed context is valid.
   // Confirm installed and effective minimal claims before work and commit.
   const gate=async()=>{
    const binding=single(await client.query("select (auth.jwt()::jsonb=$1::jsonb and nullif(current_setting('request.jwt.claim',true),'') is null and current_setting('request.jwt.claims',true)::jsonb=$1::jsonb and current_setting('request.jwt.claim.sub',true)=$2 and current_setting('request.jwt.claim.role',true)='authenticated') as context_ok",[context,actor]));
    if(binding.context_ok!==true||!active())throw denied();
    // Existing strict gate locks user, candidate role, session and account state
    // in reviewed order; then reject ambiguous/privileged multi-role identities.
    const row=single(await client.query('select auth.uid() as actor, private.candidate_alert_lock_active_session() as active'));
    if(!active()||row.actor!==actor||row.active!==true)throw denied();
    const roles=await client.query('select role from public.user_roles where user_id=$1::uuid for share',[actor]);
    if(roles?.rows?.length!==1||roles.rows[0].role!=='candidate')throw denied();
   };
   await gate();
   let result;
   if(operation.action==='admit'){
    const row=single(await client.query('select private.review_admit_candidate_alert() as allowed'));
    if(typeof row.allowed!=='boolean')throw denied();
    result=row.allowed;
   }else if(operation.action==='reserve'){
    const row=single(await client.query('select private.review_reserve_candidate_alert($1::uuid,$2::uuid,$3::uuid) as result',[operation.alertId,operation.jobId,operation.revision]));
    if(!exact(row.result,['status','deliveryAuthorized'])||!['reserved_for_review','not_reserved'].includes(row.result.status)||row.result.deliveryAuthorized!==false)throw denied();
    result={status:row.result.status,deliveryAuthorized:false};
   }else if(operation.action==='revision'){
    const row=single(await client.query('select private.review_candidate_alert_consent_revision() as revision'));
    if(row.revision!==null&&!uuid(row.revision))throw denied();
    result=row.revision===null?{status:'unavailable',deliveryAuthorized:false}:{status:'confirmation_required',revision:row.revision,deliveryAuthorized:false};
   }else{
    const row=single(await client.query('select private.review_set_candidate_alert_consent($1::boolean,$2::text,$3::boolean,$4::uuid) as accepted',[operation.granted,operation.locale,true,operation.revision]));
    if(typeof row.accepted!=='boolean')throw denied();
    result={status:row.accepted?'confirmed':'not_confirmed',deliveryAuthorized:false};
   }
   const fresh=await verifyBounded(credential);
   if(fresh.sub!==actor||fresh.session_id!==session||fresh.exp!==expiry||fresh.role!=='authenticated'||fresh.is_anonymous!==false||!active())throw denied();
   await gate();
   // B03-M: do not commit if the actual transaction-local bounds drifted.
   // Read back, never silently repair an unexpected setting after work.
   await verifyBounds();
   if(!active())throw denied();
   // B03-T: once COMMIT is dispatched its outcome may be unknown even
   // when the connector throws. Never send a follow-up ROLLBACK or other
   // SQL on that uncertain connection; destructive release is required.
   // A returned ROLLBACK tag is already a terminal transaction outcome.
   started=false;
   const commit=await controlBounded(client,'commit');
   if(commit?.command!=='COMMIT')throw denied();
   // The database has committed. A failed postcommit readback is not a
   // rollback, and must never trigger a retry or refund of committed quota.
   const restored=await readPoolState();
   if(restored.some((v,i)=>v!==poolBaseline[i]))throw denied();
   committed=true;
   return typeof result==='boolean'?result:Object.freeze(result);
  }catch{
   if(started){try{await controlBounded(client,'rollback');}catch{}}
   throw denied();
  }finally{
   // Even a confirmed rollback is discarded; no failed or uncertain
   // transaction can return its connection to a reusable pool.
   if(client){try{await releaseBounded(client,!committed);}catch{throw denied();}}
  }
 }
 return Object.freeze({execute});
}
