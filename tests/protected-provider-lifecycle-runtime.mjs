// CAN-R07-C08-C01: actual inactive account service, real disposable DB journal
// and real loopback Auth provider. No production route or credential.
// Only a newly created, exact synthetic target is ever mutated.
import assert from 'node:assert/strict';
import {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {acceptanceOrigin,acceptanceURL} from './acceptance-origin.mjs';
import {createAccountAccessService} from '../server/proposals/account-access-service.mjs';
import {createReconciliationService} from '../server/proposals/account-access-reconciliation-service.mjs';
import {createAccountAccessRecoveryHandlers} from '../server/proposals/account-access-recovery-handlers.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const literal=v=>{
 if(v===null)return 'NULL';
 if(Number.isSafeInteger(v))return String(v);
 if(typeof v==='boolean')return v?'TRUE':'FALSE';
 if(typeof v==='string'&&!/[\u0000\r\n]/.test(v))return "'"+v.replaceAll("'","''")+"'";
 throw Error('Invalid fixture parameter');
};
// The existing service requires a trusted dedicated session-mode connection.
// This test-only owner connection uses a local marker and a physical psql
// process; it is never a production connection adapter or a public executor.
export async function connectOwner(container,marker,signal=undefined){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.ok((['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)||isUxR20DisposablePush(process.env)),'Unapproved disposable CI branch');
 assert.equal(process.env.PK_LOCAL_DB_MARKER,marker);
 assert.match(container,/^[a-f0-9]{12}$/);assert.match(marker,uuid);
 const child=spawn('docker',['exec','-i',container,'psql','-X','-At','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{env:{PATH:process.env.PATH,HOME:process.env.HOME},stdio:['pipe','pipe','pipe'],signal});
 let pending=null,buffer='',closed=false,diagnostic='',sqlState;
 const done=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
 const fail=()=>{closed=true;if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Local account fixture SQL unconfirmed'));}};
 child.once('error',fail);child.once('close',fail);child.stdin.on('error',()=>{});
 child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{
  diagnostic+=chunk;let i;
  while((i=diagnostic.indexOf('\n'))>=0){
   const line=diagnostic.slice(0,i);diagnostic=diagnostic.slice(i+1);
   const m=line.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/);
   if(m){
    sqlState=m[1];
    console.error('Local account fixture SQLSTATE='+sqlState);
   }
  }
  if(diagnostic.length>4096)diagnostic='';
 });
 child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
  buffer+=chunk;let i;
  while((i=buffer.indexOf('\n'))>=0){
   const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);
   if(!pending)continue;
   if(line===pending.marker){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}
   else pending.lines.push(line);
  }
 });
 function run(statement){
  if(closed||pending)throw Error('Fixture connection unavailable');
  return new Promise((resolve,reject)=>{
   const marker='DONE_'+randomUUID().replaceAll('-','');
   const timer=setTimeout(()=>{fail();child.kill();},12000);
   pending={marker,lines:[],resolve,reject,timer};
   child.stdin.write(statement+';\n\\echo '+marker+'\n');
  });
 }
 let backend;
 try{
  const observed=await run("select count(*) from private.pkaajobs_local_acceptance_marker where singleton and marker="+literal(marker)+"::uuid and current_database()='postgres' and current_user='postgres'");
  assert.deepEqual(observed,['1']);await run("set standard_conforming_strings=on");
  const identity=await run("select json_build_object('pid',pid,'started',backend_start) from pg_stat_activity where pid=pg_backend_pid()");
  assert.equal(identity.length,1);
  backend=JSON.parse(identity[0]);
  assert.ok(Number.isSafeInteger(backend.pid)&&backend.pid>0&&typeof backend.started==='string');
 }catch{child.kill();await done;throw Error('Local account fixture checkout unavailable');}
 // Stopping the Docker CLI alone can leave psql waiting on an active statement.
 // An independent marker-checked connection may cancel only this checkout.
 async function cancelPending(inFlight){
  const inspector=await connectOwner(container,marker,AbortSignal.timeout(2200));
  let inspected=false;
  try{
   if(pending!==inFlight)return;
   const {rows}=await inspector.query(
    'select pid,wait_event,pg_cancel_backend(pid) as sent from pg_stat_activity '+
    'where pid=$1::integer and backend_start=$2::timestamptz and pid<>pg_backend_pid() '+
    "and datname=current_database() and usename=current_user and backend_type='client backend' and state='active'",
    [backend.pid,backend.started]
   );
   inspected=true;
   if(!rows.length)return;
   assert.equal(rows.length,1);
   assert.equal(rows[0].sent,true);
   // Sending a signal alone does not establish that psql saw the cancellation.
   const exit=await Promise.race([done,delay(1000,undefined,{ref:false})]);
   if(!exit||sqlState!=='57014')throw Error('Local account fixture cancellation unconfirmed');
   return {...rows[0],sqlState};
  }finally{await inspector.release(!inspected);}
 }
 let releasePromise,discardPromise;
 async function discardConnection(){
  try{
   if(pending)return await cancelPending(pending);
  }finally{
   child.kill();
   await done;
  }
 }
 async function finishNormally(){
  child.stdin.end();
  const result=await done;
  // Cancellation can close psql before the inspector reports its outcome.
  if(discardPromise)return discardPromise;
  if(result.code!==0||result.signal!==null)throw Error('Local account fixture release unconfirmed');
 }
 return {
  async query(source,params=[]){
   assert.ok(typeof source==='string'&&!/[;\r\n]/.test(source));
   assert.ok(/^select |^(begin|begin isolation level read committed read write|commit|rollback)$/i.test(source));
   const sql=source.replace(/\$(\d+)/g,(_,n)=>{assert.ok(Number(n)<=params.length);return literal(params[Number(n)-1]);});
   if(/^select /i.test(sql)){
    const lines=await run("select coalesce(json_agg(row_to_json(q)),'[]'::json) from ("+sql+") q");
    assert.equal(lines.length,1);return {rows:JSON.parse(lines[0])};
   }
   const lines=await run(sql);assert.equal(lines.length,1);return {rows:[],command:lines[0]};
  },
  release(discard){
   closed=true;
   // A discard may interrupt a graceful close while the query is pending.
   // All callers keep the first promise, including on cancellation failure.
   if(discard&&(!releasePromise||pending)){
    discardPromise??=discardConnection();
   }
   if(!releasePromise)releasePromise=discardPromise??finishNormally();
   return releasePromise;
  }
 };
}
export async function verifyProtectedProviderLifecycle({env,container,guard,runSql,check,adapter,administrator,verifyPeer,createAlert,verifyDenied,verifyFresh,mode='active-session'}){
 assert.ok(['active-session','provider-revoked-first','administrator-only'].includes(mode));
 const origin=acceptanceOrigin(env);assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.match(env.PK_LOCAL_DB_MARKER,uuid);
 assert.match(administrator.id,uuid);
 assert.deepEqual(await adapter.readRoles(administrator.id,administrator.token),['admin']);
 const secret=env.PK_LOCAL_SERVICE_ROLE_KEY;
 assert.equal(JSON.parse(Buffer.from(secret.split('.')[1],'base64url')).role,'service_role');
 assert.notEqual(secret,env.PK_TEST_PUBLISHABLE_KEY);
 const connect=()=>connectOwner(container,env.PK_LOCAL_DB_MARKER);
 const inspect=async(q,params=[])=>{
  const client=await connect();let discard=true;
  try{const r=await client.query(q,params);discard=false;return r.rows;}
  finally{await client.release(discard);}
 };
 const gate=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
 const start=gate.indexOf('create table private.account_access_events (');
 const end=gate.indexOf('-- Privileged entrypoint coverage.',start);
 assert.ok(start>=0&&end>start);
 const provenance=readFileSync(new URL('../database/proposals/account-access-ban-provenance.sql',import.meta.url),'utf8');
 const ps=provenance.indexOf('create table private.account_access_ban_provenance('),pe=provenance.lastIndexOf('*/');
 assert.ok(ps>=0&&pe>ps);
 const reconciliation=readFileSync(new URL('../database/proposals/account-access-reconciliation.sql',import.meta.url),'utf8');
 const rs=reconciliation.indexOf('create function private.account_access_reconciliation_status('),re=reconciliation.lastIndexOf('*/');
 assert.ok(rs>=0&&re>rs);
 const rateLimit=readFileSync(new URL('../database/proposals/account-access-rate-limit.sql',import.meta.url),'utf8');
 const ls=rateLimit.indexOf('create table private.account_access_rate_limits('),le=rateLimit.lastIndexOf('*/');
 assert.ok(ls>=0&&le>ls);
 const fragment=gate.slice(start,end)+'\n'+provenance.slice(ps,pe)+'\n'+reconciliation.slice(rs,re)+'\n'+rateLimit.slice(ls,le);
 const signatures=['private.change_account_access_state(uuid,uuid,bigint,boolean,text)','private.assert_account_operation_target(uuid)','private.begin_account_access_operation(uuid,uuid,text,bigint,text)','private.advance_account_access_operation(uuid,text,text)','private.account_access_owns_ban(uuid,uuid)','private.advance_account_ban_provenance(uuid,uuid,text,timestamptz)','private.account_access_reconciliation_status(uuid)','private.consume_account_access_rate_limit()'];
 const tables=['private.account_access_events','private.account_access_operations','private.account_access_ban_provenance','private.account_access_rate_limits'];
 const absent=tables.map(t=>"to_regclass('"+t+"') IS NOT NULL").concat(signatures.map(f=>"to_regprocedure('"+f+"') IS NOT NULL")).join(' OR ');
 const noAcl=signatures.flatMap(f=>['anon','authenticated','service_role'].map(r=>"has_function_privilege('"+r+"','"+f+"','EXECUTE')")).join(' OR ');
 const email='pkaajobs-storage-test-storage-other-'+randomUUID()+'@example.invalid';
 const password=randomBytes(32).toString('base64url')+'Aa1!';
 let target=null,installed=false,phase='schema',writes=0,revokeAttempts=0,logoutAccepted=false,oldToken=null;
 const suspendId=randomUUID(),restoreId=randomUUID();
 try{
  runSql('BEGIN;\n'+check("IF "+absent+" THEN RAISE EXCEPTION 'Existing provider lifecycle schema'; END IF;")+fragment+'\n'+check("IF "+noAcl+" THEN RAISE EXCEPTION 'Unexpected provider lifecycle execution grant'; END IF;")+'COMMIT;');
  installed=true;
  phase='synthetic-target';
  const user=await adapter.createUser({email,password,email_confirm:true});
  assert.match(user.id,uuid);target=user.id;assert.notEqual(target,administrator.id);
  await adapter.assignRole(target,'candidate',email);
  oldToken=(await adapter.signIn({email,password})).access_token;
  assert.deepEqual(await adapter.readRoles(target,oldToken),['candidate']);
  const old={id:target,token:oldToken};
  const alert=await createAlert(old);
  await verifyPeer();
  const provider=async(id,method,body)=>{
   assert.equal(id,target);
   const scoped=await inspect('select count(*)::int as count from auth.users where id=$1::uuid and email=$2 and not is_anonymous',[target,email]);
   assert.equal(scoped[0].count,1);
   const response=await fetch(acceptanceURL(origin,'/auth/v1/admin/users/'+target),{method,headers:{apikey:secret,Authorization:'Bearer '+secret,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!response.ok){console.error('Local account provider status='+response.status);throw Error('Local provider operation unconfirmed');}
   const raw=await response.json(),u=raw.user??raw;
   assert.ok(u.id===target&&u.email===email&&u.is_anonymous===false);
   return {data:{user:u},error:null};
  };
  const inventory=async()=> (await inspect("select s.suspended,s.revision::int as revision,u.banned_until>clock_timestamp() as banned,(select count(*)::int from auth.sessions where user_id=u.id) as sessions from auth.users u join private.account_access_state s on s.user_id=u.id where u.id=$1::uuid",[target]))[0];
  const journal=async()=>await inspect("select request_id,action,phase from private.account_access_operations where target_user_id=$1::uuid order by created_at",[target]);
  const audit=async()=>await inspect("select request_id,actor_id,action,old_revision::int as old_revision,new_revision::int as new_revision,reason from private.account_access_events where target_user_id=$1::uuid order by new_revision",[target]);
  const prov=async()=>await inspect("select state,suspend_request_id,restore_request_id from private.account_access_ban_provenance where target_user_id=$1::uuid",[target]);
  const verifyCredential=async credential=>{
   const verified=await adapter.getUser(credential);
   const claims=JSON.parse(Buffer.from(credential.split('.')[1],'base64url'));
   assert.ok(verified.id===claims.sub&&verified.is_anonymous===false&&claims.role==='authenticated');
   return claims;
  };
  const reconcile=createReconciliationService({connect,verifyCredential});
  const dependencies={connect,verifyCredential,
   admin:{
    getUserById:id=>provider(id,'GET'),
    updateUserById:async(id,attributes)=>{
     assert.equal(id,target);assert.ok(Object.keys(attributes).length===1&&['876000h','none'].includes(attributes.ban_duration));
     const state=await inventory();assert.ok(state.suspended&&state.revision===1);
     writes++;return provider(id,'PUT',attributes);
    }
   },
   // Exclusive synthetic authority only: no production ownership inference.
   authorizeBanOwnership:async op=>op.targetId===target&&op.actorId===administrator.id&&[suspendId,restoreId].includes(op.requestId),
   ...(mode==='active-session'?{revokeSessions:async id=>{
    assert.equal(id,target);revokeAttempts++;
    const state=await inventory();assert.ok(state.suspended&&state.revision===1);
    // Supported user-scoped global logout, using only this newly issued
    // synthetic target session. No service role impersonation/SQL deletion.
    if(logoutAccepted)throw Error('Provider revocation remains unconfirmed');
    await adapter.signOut(oldToken);logoutAccepted=true;
   }}:{})
  };
  const execute=createAccountAccessService(dependencies);
  const httpOrigin='https://pkaajobs-runtime.example.invalid';
  const recovery=createAccountAccessRecoveryHandlers({...dependencies,origin:httpOrigin,enabled:true});
  const disabled=createAccountAccessRecoveryHandlers({...dependencies,origin:httpOrigin});
  const request=(body,token=administrator.token,origin=httpOrigin)=>new Request(httpOrigin+'/admin/account-access',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)});
  const invoke=async(handler,body,expected,token=administrator.token,origin=httpOrigin)=>{
   const response=await handler(request(body,token,origin));assert.equal(response.status,expected);
   assert.equal(response.headers.get('cache-control'),'no-store');
   assert.equal(response.headers.get('x-content-type-options'),'nosniff');
   return response.json();
  };
  const suspension={requestId:suspendId,targetId:target,action:'suspend',expectedRevision:0,reason:'Synthetic C08C provider suspension'};
  const restoration={requestId:restoreId,targetId:target,action:'restore',expectedRevision:1,reason:'Synthetic C08C provider restoration'};
  phase='authorization';
  await assert.rejects(()=>execute(oldToken,suspension));
  await assert.rejects(()=>reconcile(oldToken,suspendId));
  assert.deepEqual(await reconcile(administrator.token,suspendId),{status:'not_found'});
  assert.deepEqual(await journal(),[]);assert.equal(writes,0);
  assert.deepEqual(await invoke(disabled.mutation,suspension,503),{status:'unavailable'});
  assert.deepEqual(await invoke(disabled.reconciliation,{requestId:suspendId},503),{status:'unavailable'});
  assert.deepEqual(await invoke(recovery.reconciliation,{requestId:suspendId},403,oldToken),{status:'denied'});
  assert.deepEqual(await invoke(recovery.mutation,suspension,403,oldToken),{status:'denied'});
  assert.deepEqual(await invoke(recovery.reconciliation,{requestId:suspendId},403,administrator.token,'https://foreign.invalid'),{status:'denied'});
  assert.deepEqual(await inspect('select count(*)::int as n from private.account_access_rate_limits'),[{n:0}]);
  assert.deepEqual(await invoke(recovery.reconciliation,{requestId:suspendId},404),{status:'not_found'});
  if(mode==='provider-revoked-first'){
   phase='supported-provider-global-logout';
   // Independent supported user logout before any ban. This is not an
   // administrator-by-UUID revocation mechanism. No target token is stored
   // in the service or supplied by the administrator.
   await adapter.signOut(oldToken);logoutAccepted=true;
   const sessions=await inspect('select count(*)::int as remaining from auth.sessions where user_id=$1::uuid',[target]);
   assert.deepEqual(sessions,[{remaining:0}]);
   await verifyDenied(old,alert);await verifyPeer();
   console.log('PASS supported real provider global logout before protected lifecycle, exact session absence and stale CRUD denial');
  }
  phase='actual-provider-suspension';
  const result=mode==='provider-revoked-first'?await invoke(recovery.mutation,suspension,200):mode==='administrator-only'?await invoke(recovery.mutation,suspension,409):await execute(administrator.token,suspension);
  if(mode==='provider-revoked-first'){assert.equal(result.status,'complete','Already revoked provider lifecycle must complete');assert.equal(revokeAttempts,0,'No revocation call for confirmed empty session inventory');}
  if(mode==='administrator-only'){assert.equal(result.status,'unconfirmed');assert.equal(revokeAttempts,0);}
  const closed=await inventory();
  assert.ok(closed?.suspended&&closed.revision===1&&closed.banned===true);
  assert.equal(writes,1);
  assert.deepEqual(await prov(),[{state:'confirmed',suspend_request_id:suspendId,restore_request_id:null}]);
  assert.deepEqual(await audit(),[{request_id:suspendId,actor_id:administrator.id,action:'suspended',old_revision:0,new_revision:1,reason:suspension.reason}]);
  await verifyDenied(old,alert);await verifyPeer();
  console.log('PASS actual protected administrator service closed gate, real Auth ban, exact durable journal and ban provenance, stale alert CRUD denial');
  if(result.status==='complete'){
   assert.equal(closed.sessions,0);
   assert.deepEqual(await journal(),[{request_id:suspendId,action:'suspend',phase:'complete'}]);
   assert.equal((await execute(administrator.token,suspension)).status,'complete');assert.equal(writes,1);
   phase='actual-provider-restoration';
   assert.equal((await invoke(recovery.mutation,restoration,200)).status,'complete');
   const open=await inventory();assert.ok(!open.suspended&&open.revision===2&&open.banned!==true&&open.sessions===0);
   assert.equal(writes,2);
   assert.deepEqual(await prov(),[{state:'released',suspend_request_id:suspendId,restore_request_id:restoreId}]);
   assert.deepEqual(await journal(),[{request_id:suspendId,action:'suspend',phase:'complete'},{request_id:restoreId,action:'restore',phase:'complete'}]);
   assert.equal((await audit()).length,2);
   assert.deepEqual((await audit())[1],{request_id:restoreId,actor_id:administrator.id,action:'restored',old_revision:1,new_revision:2,reason:restoration.reason});
   assert.equal((await invoke(recovery.mutation,restoration,200)).status,'complete');assert.equal(writes,2);
   const historical=await invoke(recovery.reconciliation,{requestId:suspendId},200);
   assert.equal(historical.status,'historical_complete');assert.equal(historical.gateClosed,false);
   assert.equal(historical.phase,'complete');assert.equal(historical.revision,2);
   const restored=await invoke(recovery.reconciliation,{requestId:restoreId},200);
   assert.equal(restored.status,'historical_complete');assert.equal(restored.action,'restore');
   assert.equal(restored.provenanceState,'released');assert.equal(restored.remainingSessions,0);
   assert.equal((await audit()).length,2);assert.equal(writes,2);
   console.log('PASS real administrator recovery HTTP composition: explicit restoration, historical reconciliation, replay and audit');
   await verifyDenied(old,alert);
   await delay(1100);
   const fresh={id:target,token:(await adapter.signIn({email,password})).access_token};
   assert.notEqual(fresh.token,oldToken);
   const oldClaims=JSON.parse(Buffer.from(oldToken.split('.')[1],'base64url'));
   const freshClaims=JSON.parse(Buffer.from(fresh.token.split('.')[1],'base64url'));
   assert.equal(oldClaims.sub,target);assert.equal(freshClaims.sub,target);
   assert.match(oldClaims.session_id,uuid);assert.match(freshClaims.session_id,uuid);
   assert.notEqual(oldClaims.session_id,freshClaims.session_id);
   const freshInventory=await inspect('select count(*)::int as active from auth.sessions s join private.account_access_state a on a.user_id=s.user_id where s.user_id=$1::uuid and s.id=$2::uuid and s.created_at>a.sessions_valid_after and not a.suspended',[target,freshClaims.session_id]);
   assert.deepEqual(freshInventory,[{active:1}]);
   await verifyFresh(fresh,alert);await verifyDenied(old,alert);await verifyPeer();
   await adapter.signOut(fresh.token);
   console.log(mode==='provider-revoked-first'?'PASS mandatory already-revoked provider lifecycle: actual audited suspension and restoration, exact replay, stale denial and fresh-session access':'PASS actual protected administrator provider session revocation, audited restoration, exact replay and fresh-session alert access');
  }else{
   // The pinned provider may refuse logout of a banned user. Do not label
   // that outcome a completed lifecycle, bypass the provider, or reopen gate.
   assert.equal(result.status,'unconfirmed');assert.ok(closed.sessions>0);
   assert.ok(mode==='administrator-only'?revokeAttempts===0:revokeAttempts>0);
   assert.deepEqual(await journal(),[{request_id:suspendId,action:'suspend',phase:'auth_banned'}]);
   await assert.rejects(()=>execute(administrator.token,restoration));
   assert.equal(writes,1);assert.equal((await inventory()).suspended,true);
   // Retry the original request without changing authority or adopting a new
   // ban. Provider failure must not duplicate audit or reopen the gate.
   assert.equal((await execute(administrator.token,suspension)).status,'unconfirmed');
   assert.deepEqual(await journal(),[{request_id:suspendId,action:'suspend',phase:'auth_banned'}]);
   assert.equal(writes,1);assert.equal((await audit()).length,1);
   assert.equal((await inventory()).suspended,true);
   await verifyDenied(old,alert);await verifyPeer();
   const snapshot=await invoke(recovery.reconciliation,{requestId:suspendId},200);
   assert.deepEqual(Object.keys(snapshot).sort(),['requestId','action','phase','status','gateClosed','revision','provenanceState','providerBanActive','remainingSessions','observedAt'].sort());
   assert.equal(snapshot.requestId,suspendId);assert.equal(snapshot.action,'suspend');
   assert.equal(snapshot.status,'sessions_remaining');assert.equal(snapshot.phase,'auth_banned');
   assert.equal(snapshot.gateClosed,true);assert.equal(snapshot.revision,1);
   assert.equal(snapshot.provenanceState,'confirmed');assert.equal(snapshot.providerBanActive,true);
   assert.equal(snapshot.remainingSessions,(await inventory()).sessions);assert.ok(snapshot.remainingSessions>0);
   assert.ok(Number.isFinite(Date.parse(snapshot.observedAt)));
   assert.deepEqual(await invoke(recovery.reconciliation,{requestId:restoreId},404),{status:'not_found'});
   assert.deepEqual(await invoke(recovery.mutation,suspension,409),{requestId:suspendId,status:'unconfirmed'});
   assert.deepEqual(await invoke(recovery.mutation,restoration,409),{requestId:restoreId,status:'unconfirmed'});
   assert.equal((await audit()).length,1);assert.equal(writes,1);
   assert.deepEqual(await journal(),[{request_id:suspendId,action:'suspend',phase:'auth_banned'}]);
   await verifyDenied(old,alert);await verifyPeer();
   console.log(mode==='administrator-only'?'PASS administrator-only no target credential revocation boundary: real ban, closed gate, sanitized sessions_remaining reconciliation, no mutation or restoration':'PASS fail-closed protected administrator provider revocation boundary; complete supported revocation/restoration remains unaccepted');
  }
  phase='shared-http-admission';
  let throttled=false;
  for(let i=0;i<22;i++){
   const response=await recovery.reconciliation(request({requestId:randomUUID()}));
   if(response.status===429){assert.deepEqual(await response.json(),{status:'rate_limited'});throttled=true;break;}
   assert.equal(response.status,404);assert.deepEqual(await response.json(),{status:'not_found'});
  }
  assert.ok(throttled,'Shared administrator admission limit not reached');
  const bucket=await inspect('select request_count from private.account_access_rate_limits where actor_id=$1::uuid',[administrator.id]);
  assert.deepEqual(bucket,[{request_count:10}]);
  // Replay only: a fixed-window rollover must not create another mutation.
  const denied=await recovery.mutation(request(result.status==='complete'?restoration:suspension));
  if(denied.status===429)assert.deepEqual(await denied.json(),{status:'rate_limited'});
  else{
   assert.equal(denied.status,result.status==='complete'?200:409);
   const after=await inspect('select request_count from private.account_access_rate_limits where actor_id=$1::uuid',[administrator.id]);
   assert.deepEqual(after,[{request_count:1}]);
  }
  assert.equal(writes,result.status==='complete'?2:1);
  assert.equal((await audit()).length,result.status==='complete'?2:1);
  await verifyPeer();
  console.log('PASS real shared administrator HTTP admission, cross-handler quota, no extra provider writes or audit');
  if(mode==='administrator-only'){
   phase='administrator-recovery-session-loss';
   // A separate synthetic administrator is used solely to prove authorization
   // loss between the actual admission and reconciliation stages. Never alter
   // the shared runtime administrator or its session.
   const reviewerEmail='pkaajobs-admin-test-admin-'+randomUUID()+'@example.invalid';
   const reviewerPassword=randomBytes(32).toString('base64url')+'Aa1!';
   let reviewer=null;
   try{
    const created=await adapter.createUser({email:reviewerEmail,password:reviewerPassword,email_confirm:true});
    assert.match(created.id,uuid);reviewer=created.id;
    assert.notEqual(reviewer,administrator.id);assert.notEqual(reviewer,target);
    await adapter.assignRole(reviewer,'admin',reviewerEmail);
    const reviewerToken=(await adapter.signIn({email:reviewerEmail,password:reviewerPassword})).access_token;
    assert.deepEqual(await adapter.readRoles(reviewer,reviewerToken),['admin']);
    let connections=0;
    const interrupted=createAccountAccessRecoveryHandlers({...dependencies,origin:httpOrigin,enabled:true,connect:async()=>{
     connections++;
     if(connections===2)await adapter.signOut(reviewerToken);
     return connect();
    }});
    assert.deepEqual(await invoke(interrupted.reconciliation,{requestId:suspendId},503,reviewerToken),{status:'unavailable'});
    assert.equal(connections,2);
    assert.deepEqual(await inspect('select count(*)::int as n from auth.sessions where user_id=$1::uuid',[reviewer]),[{n:0}]);
    assert.deepEqual(await inspect('select request_count from private.account_access_rate_limits where actor_id=$1::uuid',[reviewer]),[{request_count:1}]);
    assert.deepEqual(await invoke(recovery.reconciliation,{requestId:suspendId},403,reviewerToken),{status:'denied'});
    assert.deepEqual(await invoke(recovery.mutation,restoration,403,reviewerToken),{status:'denied'});
    assert.deepEqual(await inspect('select request_count from private.account_access_rate_limits where actor_id=$1::uuid',[reviewer]),[{request_count:1}]);
    assert.equal(writes,1);assert.equal((await audit()).length,1);
    assert.deepEqual(await journal(),[{request_id:suspendId,action:'suspend',phase:'auth_banned'}]);
    await verifyDenied(old,alert);await verifyPeer();
    console.log('PASS real recovery administrator session loss between admission and reconciliation: no snapshot, replay or mutation');
   }finally{
    if(reviewer){
     await adapter.deleteUser(reviewer,reviewerEmail);
     assert.deepEqual(await inspect('select (select count(*)::int from auth.users where id=$1::uuid) as users,(select count(*)::int from auth.sessions where user_id=$1::uuid) as sessions,(select count(*)::int from private.account_access_rate_limits where actor_id=$1::uuid) as debits',[reviewer]),[{users:0,sessions:0,debits:0}]);
    }
   }
  }
 }catch{
  console.error('Protected provider lifecycle fixture failed phase='+phase);
  throw Error('Protected provider lifecycle fixture unconfirmed');
 }finally{
  if(target){
   const where="target_user_id='"+target+"'::uuid";
   // Only the exact newly created synthetic target can be removed. Do not
   // unban or reopen a pending account merely to make the fixture pass.
   runSql('BEGIN;\n'+check("IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id='"+target+"'::uuid AND email="+literal(email)+" AND NOT is_anonymous) THEN RAISE EXCEPTION 'Unexpected provider fixture target'; END IF;")+"DELETE FROM private.account_access_ban_provenance WHERE "+where+"; DELETE FROM private.account_access_operations WHERE "+where+"; DELETE FROM private.account_access_events WHERE "+where+"; DELETE FROM private.account_access_state WHERE user_id='"+target+"'::uuid; COMMIT;");
   await adapter.deleteUser(target,email);
   const left=await inspect('select (select count(*)::int from auth.users where id=$1::uuid) as users,(select count(*)::int from auth.sessions where user_id=$1::uuid) as sessions,(select count(*)::int from public.candidate_job_alerts where user_id=$1::uuid) as alerts',[target]);
   assert.deepEqual(left,[{users:0,sessions:0,alerts:0}]);
  }
  if(installed){
   runSql('BEGIN;\n'+check("IF EXISTS(SELECT 1 FROM private.account_access_rate_limits WHERE actor_id<>'"+administrator.id+"'::uuid) THEN RAISE EXCEPTION 'Unexpected rate fixture actor'; END IF;")+"DELETE FROM private.account_access_rate_limits WHERE actor_id='"+administrator.id+"'::uuid; COMMIT;");
   runSql('BEGIN;\n'+check(tables.map(t=>"IF EXISTS(SELECT 1 FROM "+t+") THEN RAISE EXCEPTION 'Unexpected provider lifecycle rows'; END IF;").join(' '))+signatures.slice().reverse().map(f=>'DROP FUNCTION '+f+';').join('\n')+'\n'+tables.slice().reverse().map(t=>'DROP TABLE '+t+';').join('\n')+'\n'+check("IF "+absent+" THEN RAISE EXCEPTION 'Provider lifecycle schema remains'; END IF;")+'COMMIT;');
   console.log('PASS protected administrator provider lifecycle exact synthetic account and schema cleanup');
  }
 }
}
