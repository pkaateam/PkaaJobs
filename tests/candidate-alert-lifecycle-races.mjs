// CAN-R07-C06: physical disposable connections, real synthetic JWT claims,
// no hosted target or authority mutation outside the designated fixture.
// Use SET LOCAL ROLE authenticated to exercise the same RLS as PostgREST.
// No raw tokens, identities, SQL or database responses are logged.
import assert from 'node:assert/strict';
import {isCanR07IntegratedRuntime} from './can-r07-runtime-context.mjs';
import {execFileSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function verifyCandidateAlertLifecycleRaces({env,container,guard,identity,rowId,mutateB,mode='lifecycle',revokeProviderSession,administrator,verifyRevokedRest}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.ok(['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)||isCanR07IntegratedRuntime(process.env.GITHUB_REF),'Unapproved disposable CI branch');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.match(container,/^[a-f0-9]{12}$/);assert.match(env.PK_LOCAL_DB_MARKER,uuid);
 assert.match(identity.id,uuid);assert.match(rowId,uuid);
 const claims=JSON.parse(Buffer.from(identity.token.split('.')[1],'base64url'));
 assert.equal(claims.sub,identity.id);assert.match(claims.session_id,uuid);
 assert.equal(claims.role,'authenticated');assert.equal(claims.is_anonymous,false);
 const actor="'"+identity.id+"'::uuid",session="'"+claims.session_id+"'::uuid",row="'"+rowId+"'::uuid";
 const target='user_id='+actor+' and id='+row;
 const sessionMatch='user_id='+actor+' and id='+session;
 const dockerEnv={PATH:process.env.PATH,HOME:process.env.HOME};
 const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
 const check="DO $race$ BEGIN "+guard+" IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id="+actor+" AND email ~ '^pkaajobs-storage-test-storage-other-[0-9a-f-]{36}@example[.]invalid$' AND NOT is_anonymous) THEN RAISE EXCEPTION 'Synthetic race actor unavailable'; END IF; END $race$; ";
 const sql=source=>{try{return execFileSync('docker',args,{input:source,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:6000}).trim();}catch{throw Error('Alert race database check failed');}};
 const begin=(tag,iso='READ COMMITTED')=>"BEGIN ISOLATION LEVEL "+iso+"; SET LOCAL lock_timeout='12s'; SET LOCAL statement_timeout='15s'; SET LOCAL application_name='"+tag+"'; "+check;
 const ctx="SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','"+JSON.stringify({sub:claims.sub,session_id:claims.session_id,role:'authenticated',is_anonymous:false})+"',true); ";
 const read="SELECT 'VISIBLE='||count(*) FROM public.candidate_job_alerts WHERE "+target+"; ";
 const update="WITH changed AS (UPDATE public.candidate_job_alerts SET paused=false WHERE "+target+" RETURNING id) SELECT 'CHANGED='||count(*) FROM changed; ";
 const committed=()=>assert.equal(sql(check+"SELECT paused FROM public.candidate_job_alerts WHERE "+target+";"),'t');
 const reset=()=>mutateB("UPDATE public.candidate_job_alerts SET paused=true WHERE "+target+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic race row missing'; END IF;");
 function connect(){
  const child=spawn('docker',args,{env:dockerEnv,stdio:['pipe','pipe','pipe']});
  let out='',err='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);child.stdin.on('error',()=>{});
  const done=new Promise(resolve=>{child.once('error',()=>resolve({code:-1,out:'',state:'unknown'}));child.once('close',code=>resolve({code,out,state:err.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1]??'unknown'}));});
  return {child,done,out:()=>out,send:s=>child.stdin.write(s+'\n'),end:s=>child.stdin.end(s+'\n')};
 }
 async function until(fn,label){for(let n=0;n<90;n++){if(fn())return;await delay(80);}throw Error(label);}
 const suspend="SELECT 1 FROM auth.users WHERE id="+actor+" FOR UPDATE; UPDATE private.account_access_state SET suspended=true WHERE user_id="+actor+"; ";
 const unsuspend=()=>mutateB("UPDATE private.account_access_state SET suspended=false WHERE user_id="+actor+" AND suspended; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic suspension reset missing'; END IF;");
 const expire="UPDATE auth.sessions SET not_after='2000-01-01T00:00:00Z' WHERE "+sessionMatch+" AND not_after IS NULL; ";
 const unexpire=()=>mutateB("UPDATE auth.sessions SET not_after=NULL WHERE "+sessionMatch+" AND not_after='2000-01-01T00:00:00Z'; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic expiry reset missing'; END IF;");
 if(mode==='protected-admin-role-writer'){
  assert.match(administrator.id,uuid);assert.notEqual(administrator.id,identity.id);
  assert.equal(typeof verifyRevokedRest,'function');
  const ac=JSON.parse(Buffer.from(administrator.token.split('.')[1],'base64url'));
  assert.equal(ac.sub,administrator.id);assert.match(ac.session_id,uuid);
  assert.equal(ac.role,'authenticated');assert.equal(ac.is_anonymous,false);
  const admin="'"+administrator.id+"'::uuid";
  const adminCheck="DO $admin$ BEGIN IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id="+admin+" AND email ~ '^pkaajobs-admin-test-admin-[0-9a-f-]{36}@example[.]invalid$' AND NOT is_anonymous) THEN RAISE EXCEPTION 'Synthetic administrator unavailable'; END IF; END $admin$; ";
  const adminCtx=sessionId=>"SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','"+JSON.stringify({sub:ac.sub,session_id:sessionId,role:'authenticated',is_anonymous:false})+"',true); ";
  const prefix='Synthetic C08B '+randomUUID();
  const reason="'"+prefix+"'";
  const eventScope="target_user_id="+actor+" AND actor_id="+admin+" AND reason="+reason;
  const roleMatch=role=>"user_id="+actor+" AND role='"+role+"'";
  const roleCount=role=>sql(check+"SELECT count(*) FROM public.user_roles WHERE "+roleMatch(role)+";");
  const invoke=(role,present,grant)=>"SELECT 'EVENT='||public.admin_change_ordinary_account_role("+actor+",'"+role+"',"+present+","+grant+","+reason+"); ";
  const adminCall=(role,present,grant)=>sql(begin('pkaa-alert-role-admin')+adminCheck+adminCtx(ac.session_id)+invoke(role,present,grant)+'COMMIT;');
  const auditCount=()=>sql(check+"SELECT count(*) FROM public.account_role_events WHERE "+eventScope+";");
  const verifyAudit=(count)=>{
   assert.equal(auditCount(),String(count));
   assert.equal(sql(check+"SELECT count(*) FROM public.account_role_events e JOIN public.audit_evidence_register r ON r.source='account_role' AND r.event_id=e.id AND r.action=e.action AND r.event_at=e.created_at WHERE e.target_user_id="+actor+" AND e.actor_id="+admin+" AND e.reason="+reason+";"),String(count));
  };
  const deny=async(context,statement,state)=>{
   const c=connect();c.end(begin('pkaa-alert-role-denial')+adminCheck+context+statement+'COMMIT;');
   const result=await c.done;assert.notEqual(result.code,0);assert.equal(result.state,state);
  };
  assert.equal(roleCount('candidate'),'1');assert.equal(roleCount('employer'),'0');
  assert.equal(sql(check+"SELECT count(*) FROM public.user_roles WHERE user_id="+actor+";"),'1');
  assert.equal(sql(check+"SELECT count(*) FROM public.applications WHERE applicant_id="+actor+";"),'0');
  assert.equal(sql(check+"SELECT count(*) FROM public.companies WHERE owner_id="+actor+";"),'0');
  committed();verifyAudit(0);
  try{
   // Exercise the existing invoker RPC, not a new privileged grant or
   // direct SQL imitation of the writer. Real candidate and invalid admin
   // session claims cannot mutate; the last ordinary role cannot be removed.
   await deny(ctx,invoke('employer',false,true),'42501');
   await deny(adminCtx(randomUUID()),invoke('employer',false,true),'42501');
   await deny(adminCtx(ac.session_id),invoke('candidate',true,false),'22023');
   assert.equal(roleCount('candidate'),'1');assert.equal(roleCount('employer'),'0');verifyAudit(0);
   assert.match(adminCall('employer',false,true),/EVENT=[0-9a-f-]{36}/);
   assert.equal(roleCount('employer'),'1');verifyAudit(1);
   await deny(adminCtx(ac.session_id),invoke('employer',false,true),'40001');
   verifyAudit(1);
   console.log('PASS protected administrator role writer authorization, invalid session, last-role and stale request denial');
   let expected=1;
   for(const order of ['transition-first','alert-first']){
    const tag='pkaa-alert-role-'+randomUUID(),first=connect(),second=connect();
    const transition=adminCheck+adminCtx(ac.session_id)+invoke('candidate',true,false);
    try{
     const transitionFirst=order==='transition-first';
     first.send(begin(tag+'-a')+(transitionFirst?transition:ctx+update)+"SELECT 'FIRST_HELD';");
     await until(()=>first.out().includes('FIRST_HELD'),'Protected role writer first barrier unavailable');
     assert.ok(first.out().includes(transitionFirst?'EVENT=':'CHANGED=1'));
     second.end(begin(tag+'-b')+(transitionFirst?ctx+update:transition)+'COMMIT;');
     await until(()=>sql(check+"SELECT count(*) FROM pg_stat_activity w WHERE w.application_name='"+tag+"-b' AND w.wait_event_type='Lock' AND EXISTS(SELECT 1 FROM pg_stat_activity h WHERE h.application_name='"+tag+"-a' AND h.pid=ANY(pg_blocking_pids(w.pid)));")==='1','Protected role writer physical contention unavailable');
     first.end('COMMIT;');
     const a=await first.done,b=await second.done;
     if(a.code!==0||b.code!==0){console.error('Protected role writer race failed sqlstate='+a.state+','+b.state);throw Error('Protected role writer transaction failed');}
     assert.ok(b.out.includes(transitionFirst?'CHANGED=0':'EVENT='));
     assert.equal(roleCount('candidate'),'0');assert.equal(roleCount('employer'),'1');
     assert.equal(sql(check+"SELECT paused FROM public.candidate_job_alerts WHERE "+target+";"),transitionFirst?'t':'f');
     verifyAudit(++expected);
     const denied=sql(begin(tag+'-check')+ctx+read+update+'ROLLBACK;');
     assert.ok(denied.includes('VISIBLE=0')&&denied.includes('CHANGED=0'));
     await verifyRevokedRest();
     await deny(adminCtx(ac.session_id),invoke('candidate',true,false),'40001');
     verifyAudit(expected);
     console.log('PASS protected administrator role writer physical contention: '+order);
    }finally{
     first.child.kill();second.child.kill();await Promise.allSettled([first.done,second.done]);
     if(roleCount('candidate')==='0'){assert.match(adminCall('candidate',false,true),/EVENT=[0-9a-f-]{36}/);expected++;}
     reset();
    }
    assert.equal(roleCount('candidate'),'1');committed();verifyAudit(expected);
   }
   assert.match(adminCall('employer',true,false),/EVENT=[0-9a-f-]{36}/);verifyAudit(++expected);
   assert.equal(roleCount('employer'),'0');
   assert.equal(sql(check+"SELECT count(*) FROM public.account_role_events WHERE "+eventScope+" AND role='candidate' AND action='revoked';"),'2');
   assert.equal(sql(check+"SELECT count(*) FROM public.account_role_events WHERE "+eventScope+" AND role='candidate' AND action='granted';"),'2');
   console.log('PASS protected administrator role writer audited restoration and evidence integrity');
  }finally{
   // Failure-path role restoration only via the actual reviewed writer.
   if(roleCount('candidate')==='0')adminCall('candidate',false,true);
   if(roleCount('employer')==='1')adminCall('employer',true,false);
   // Delete only audit/evidence generated by this exact synthetic test.
   // No global audit removal, no disabling triggers or RLS.
   mutateB("DELETE FROM public.audit_evidence_register WHERE source='account_role' AND event_id IN (SELECT id FROM public.account_role_events WHERE "+eventScope+"); DELETE FROM public.account_role_events WHERE "+eventScope+";");
   reset();
  }
  assert.equal(roleCount('candidate'),'1');assert.equal(roleCount('employer'),'0');verifyAudit(0);committed();
  console.log('PASS protected administrator role writer exact synthetic cleanup');
  return;
 }
 if(mode==='protected-admin-missing-state'){
  // The real reviewed private transition routine is installed separately,
  // without grants. Use only an independently verified synthetic admin JWT
  // context in the marker-guarded trusted database harness.
  assert.match(administrator.id,uuid);assert.notEqual(administrator.id,identity.id);
  const ac=JSON.parse(Buffer.from(administrator.token.split('.')[1],'base64url'));
  assert.equal(ac.sub,administrator.id);assert.match(ac.session_id,uuid);
  assert.equal(ac.role,'authenticated');assert.equal(ac.is_anonymous,false);
  const admin="'"+administrator.id+"'::uuid";
  const adminCheck="DO $admin$ BEGIN IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id="+admin+" AND email ~ '^pkaajobs-admin-test-admin-[0-9a-f-]{36}@example[.]invalid$' AND NOT is_anonymous) THEN RAISE EXCEPTION 'Synthetic administrator unavailable'; END IF; END $admin$; ";
  const adminCtx="SELECT set_config('request.jwt.claims','"+JSON.stringify({sub:ac.sub,session_id:ac.session_id,role:'authenticated',is_anonymous:false})+"',true); ";
  const candidateCtx=ctx.replace('SET LOCAL ROLE authenticated; ','');
  const stateMatch="user_id="+actor;
  const stateAbsent=()=>assert.equal(sql(check+"SELECT count(*) FROM private.account_access_state WHERE "+stateMatch+";"),'0');
  const reason="'Synthetic C08 protected lifecycle'";
  const invoke=id=>"SELECT 'REVISION='||private.change_account_access_state('"+id+"'::uuid,"+actor+",0,true,"+reason+"); ";
  stateAbsent();committed();
  // Neither a trusted call with a non-admin JWT nor an authenticated DB
  // role (even with an admin JWT) may call this protected mutation.
  for(const deniedCtx of [candidateCtx,adminCtx+"SET LOCAL ROLE authenticated; "]){
   const denied=connect();
   denied.end(begin('pkaa-alert-admin-denial')+adminCheck+deniedCtx+invoke(randomUUID())+'COMMIT;');
   const result=await denied.done;
   assert.notEqual(result.code,0);assert.equal(result.state,'42501');stateAbsent();committed();
  }
  console.log('PASS protected administrator lifecycle non-admin and direct authenticated execution denial');
  for(const order of ['transition-first','alert-first']){
   const requestId=randomUUID(),tag='pkaa-alert-admin-'+randomUUID(),first=connect(),second=connect();
   const eventMatch="request_id='"+requestId+"'::uuid AND target_user_id="+actor+" AND actor_id="+admin;
   const transition=adminCheck+adminCtx+invoke(requestId);
   try{
    const transitionFirst=order==='transition-first';
    first.send(begin(tag+'-a')+(transitionFirst?transition:ctx+update)+"SELECT 'FIRST_HELD';");
    await until(()=>first.out().includes('FIRST_HELD'),'Protected administrator race barrier unavailable');
    assert.ok(first.out().includes(transitionFirst?'REVISION=1':'CHANGED=1'));
    second.end(begin(tag+'-b')+(transitionFirst?ctx+update:transition)+'COMMIT;');
    await until(()=>sql(check+"SELECT count(*) FROM pg_stat_activity w WHERE w.application_name='"+tag+"-b' AND w.wait_event_type='Lock' AND EXISTS(SELECT 1 FROM pg_stat_activity h WHERE h.application_name='"+tag+"-a' AND h.pid=ANY(pg_blocking_pids(w.pid)));")==='1','Protected administrator physical contention unavailable');
    first.end('COMMIT;');
    const a=await first.done,b=await second.done;
    if(a.code!==0||b.code!==0){console.error('Protected administrator race failed sqlstate='+a.state+','+b.state);throw Error('Protected administrator transaction failed');}
    assert.ok(b.out.includes(transitionFirst?'CHANGED=0':'REVISION=1'));
    assert.equal(sql(check+"SELECT paused FROM public.candidate_job_alerts WHERE "+target+";"),transitionFirst?'t':'f');
    assert.equal(sql(check+"SELECT count(*) FROM private.account_access_state WHERE "+stateMatch+" AND suspended AND revision=1 AND sessions_valid_after>'-infinity'::timestamptz;"),'1');
    assert.equal(sql(check+"SELECT count(*) FROM private.account_access_events WHERE "+eventMatch+" AND action='suspended' AND old_revision=0 AND new_revision=1 AND reason="+reason+";"),'1');
    const denied=sql(begin(tag+'-check')+ctx+read+update+'ROLLBACK;');
    assert.ok(denied.includes('VISIBLE=0')&&denied.includes('CHANGED=0'));
    // Exact request replay must be idempotent, without another audit row.
    assert.ok(sql(begin(tag+'-replay')+transition+'COMMIT;').includes('REVISION=1'));
    assert.equal(sql(check+"SELECT count(*) FROM private.account_access_events WHERE target_user_id="+actor+";"),'1');
    console.log('PASS protected administrator missing-state physical contention: '+order);
   }finally{
    first.child.kill();second.child.kill();await Promise.allSettled([first.done,second.done]);
    // Disposable fixture rollback only. Never simulate production restoration
    // by bypassing provider orchestration; remove only this exact test event.
    mutateB("IF EXISTS(SELECT 1 FROM private.account_access_events WHERE "+eventMatch+") THEN DELETE FROM private.account_access_events WHERE "+eventMatch+"; DELETE FROM private.account_access_state WHERE "+stateMatch+" AND suspended AND revision=1; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic protected transition state missing'; END IF; END IF;");
    reset();
   }
   stateAbsent();committed();
   assert.equal(sql(check+"SELECT count(*) FROM private.account_access_events WHERE target_user_id="+actor+";"),'0');
  }
  console.log('PASS protected administrator missing-state exact audit and synthetic restoration');
  return;
 }
 assert.equal(sql(check+"SELECT count(*) FROM private.account_access_state WHERE user_id="+actor+" AND NOT suspended;"),'1');
 assert.ok(['lifecycle','deletion-first','provider-alert-first'].includes(mode));
 if(mode!=='lifecycle'){
  assert.equal(sql(check+"SELECT count(*) FROM auth.sessions WHERE "+sessionMatch+" AND not_after IS NULL;"),'1');
  committed();
  const tag='pkaa-alert-delete-'+randomUUID(),first=connect();
  let second=null,provider=null;
  try{
   if(mode==='deletion-first'){
    // Actual committed deletion of the exact provider-issued disposable
    // session; never reinsert deleted provider rows or refresh credentials.
    first.send(begin(tag+'-a')+"WITH gone AS (DELETE FROM auth.sessions WHERE "+sessionMatch+" RETURNING id) SELECT 'DELETED='||count(*) FROM gone; SELECT 'FIRST_HELD';");
    await until(()=>first.out().includes('FIRST_HELD'),'Session deletion first barrier unavailable');
    assert.ok(first.out().includes('DELETED=1'));
    second=connect();second.end(begin(tag+'-b')+ctx+update+'COMMIT;');
    await until(()=>sql(check+"SELECT count(*) FROM pg_stat_activity WHERE application_name='"+tag+"-b' AND wait_event_type='Lock';")==='1','Session deletion physical contention unavailable');
    first.end('COMMIT;');
    const a=await first.done,b=await second.done;
    if(a.code!==0||b.code!==0){console.error('Alert session deletion connection failed sqlstate='+a.state+','+b.state);throw Error('Session deletion race failed');}
    assert.ok(b.out.includes('CHANGED=0'));committed();
   }else{
    assert.equal(typeof revokeProviderSession,'function');
    first.send(begin(tag+'-a')+ctx+update+"SELECT 'FIRST_HELD';");
    await until(()=>first.out().includes('FIRST_HELD'),'Provider logout first barrier unavailable');
    assert.ok(first.out().includes('CHANGED=1'));
    // Real provider global logout must wait on the alert transaction. No
    // synthetic SQL substitutes for the provider request in this order.
    provider=Promise.resolve().then(revokeProviderSession).then(()=>true,()=>false);
    await until(()=>sql(check+"SELECT count(*) FROM pg_stat_activity w WHERE w.wait_event_type='Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity h WHERE h.application_name='"+tag+"-a' AND h.pid=ANY(pg_blocking_pids(w.pid)));")!=='0','Provider logout physical contention unavailable');
    first.end('COMMIT;');
    const a=await first.done;assert.equal(a.code,0);assert.equal(await provider,true);
    assert.equal(sql(check+"SELECT paused FROM public.candidate_job_alerts WHERE "+target+";"),'f');
   }
   assert.equal(sql(check+"SELECT count(*) FROM auth.sessions WHERE "+sessionMatch+";"),'0');
   assert.ok(sql(begin(tag+'-check')+ctx+read+update+'ROLLBACK;').includes('VISIBLE=0'));
   const denied=sql(begin(tag+'-write-check')+ctx+update+'ROLLBACK;');assert.ok(denied.includes('CHANGED=0'));
   console.log('PASS candidate alert session deletion physical contention: '+mode);
  }finally{
   first.child.kill();if(second)second.child.kill();
   await Promise.allSettled([first.done,...(second?[second.done]:[]),...(provider?[provider]:[])]);
   reset();
  }
  committed();
  return;
 }
 assert.equal(sql(check+"SELECT count(*) FROM auth.sessions WHERE "+sessionMatch+" AND not_after IS NULL;"),'1');
 // Match the reviewed role-writer actor lock order. Temporarily add a
 // second ordinary role so revocation never removes the last ordinary role.
 const roleMatch="user_id="+actor+" and role='candidate'";
 const employerMatch="user_id="+actor+" and role='employer'";
 const revokeRole="SELECT 1 FROM auth.users WHERE id="+actor+" FOR UPDATE; DELETE FROM public.user_roles WHERE "+roleMatch+"; ";
 const restoreRole=()=>mutateB("INSERT INTO public.user_roles(user_id,role) VALUES("+actor+",'candidate');");
 assert.equal(sql(check+"SELECT count(*) FROM public.user_roles WHERE user_id="+actor+";"),'1');
 assert.equal(sql(check+"SELECT count(*) FROM public.user_roles WHERE "+roleMatch+";"),'1');
 mutateB("INSERT INTO public.user_roles(user_id,role) VALUES("+actor+",'employer');");
 try{
 for(const [label,transition,restore] of [['suspension',suspend,unsuspend],['expiry',expire,unexpire],['role-revocation',revokeRole,restoreRole]]){
  for(const order of ['transition-first','alert-first']){
   console.log('Candidate alert lifecycle race='+label+' order='+order);
   const tag='pkaa-alert-'+randomUUID(),first=connect(),second=connect();
   let transitionCommitted=false;
   try{
    const firstIsTransition=order==='transition-first';
    first.send(begin(tag+'-a')+(firstIsTransition?transition:ctx+update)+"SELECT 'FIRST_HELD';");
    await until(()=>first.out().includes('FIRST_HELD'),'Alert race first barrier unavailable');
    if(!firstIsTransition)assert.ok(first.out().includes('CHANGED=1'));
    second.end(begin(tag+'-b')+(firstIsTransition?ctx+update:transition)+'COMMIT;');
    await until(()=>sql(check+"SELECT count(*) FROM pg_stat_activity WHERE application_name='"+tag+"-b' AND wait_event_type='Lock';")==='1','Alert race did not reach physical lock contention');
    first.end('COMMIT;');
    const a=await first.done,b=await second.done;
    if(a.code!==0||b.code!==0){console.error('Alert race connection failed sqlstate='+a.state+','+b.state);throw Error('Alert race transaction failed');}
    transitionCommitted=true;
    if(firstIsTransition){
     assert.ok(b.out.includes('CHANGED=0'),'Post-transition stale write succeeded');
     committed();
    }else{
     assert.equal(sql(check+"SELECT paused FROM public.candidate_job_alerts WHERE "+target+";"),'f');
    }
    // A fresh statement must also deny visibility following either order.
    const denied=sql(begin(tag+'-check')+ctx+read+'ROLLBACK;');
    assert.ok(denied.includes('VISIBLE=0'));
    console.log('PASS candidate alert lifecycle physical contention: '+label+' '+order);
   }finally{
    first.child.kill();second.child.kill();await Promise.allSettled([first.done,second.done]);
    // Check actual synthetic state before resetting, including failure paths.
    const changed=label==='suspension'?
     sql(check+"SELECT suspended FROM private.account_access_state WHERE user_id="+actor+";")==='t':
     label==='expiry'?
     sql(check+"SELECT count(*) FROM auth.sessions WHERE "+sessionMatch+" AND not_after='2000-01-01T00:00:00Z';")==='1':
     sql(check+"SELECT count(*) FROM public.user_roles WHERE "+roleMatch+";")==='0';
    if(changed)restore();
    if(transitionCommitted||changed)reset();
   }
   committed();
  }
 }
 }finally{
  if(sql(check+"SELECT count(*) FROM public.user_roles WHERE "+roleMatch+";")==='0')restoreRole();
  mutateB("DELETE FROM public.user_roles WHERE "+employerMatch+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic secondary role missing'; END IF;");
 }
 assert.equal(sql(check+"SELECT count(*) FROM public.user_roles WHERE user_id="+actor+";"),'1');
 // Explicit read-only transaction must read the existing eligible row.
 const readOnlyBegin=tag=>begin(tag).replace('BEGIN ISOLATION LEVEL READ COMMITTED;','BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY;');
 const readOnly=sql(readOnlyBegin('pkaa-alert-read-only')+ctx+read+'ROLLBACK;');
 assert.ok(readOnly.includes('VISIBLE=1'));
 // PostgreSQL itself must reject a mutation in the read-only branch.
 const forbidden=connect();
 forbidden.end(readOnlyBegin('pkaa-alert-read-only-write')+ctx+update+'COMMIT;');
 const deniedWrite=await forbidden.done;
 assert.notEqual(deniedWrite.code,0);assert.equal(deniedWrite.state,'25006');
 committed();
 mutateB("UPDATE private.account_access_state SET suspended=true WHERE user_id="+actor+"; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic read-only suspension missing'; END IF;");
 try{
  const deniedRead=sql(readOnlyBegin('pkaa-alert-read-only-denial')+ctx+read+'ROLLBACK;');
  assert.ok(deniedRead.includes('VISIBLE=0'));
 }finally{unsuspend();}
 console.log('PASS explicit read-only owner visibility, mutation rejection and suspended account denial');
 const staleSnapshot=sql(begin('pkaa-alert-repeatable','REPEATABLE READ')+ctx+read+update+'ROLLBACK;');
 assert.ok(staleSnapshot.includes('VISIBLE=0')&&staleSnapshot.includes('CHANGED=0'));
 committed();
 console.log('PASS candidate alert lifecycle non-read-committed snapshot denial and exact synthetic state restoration');
}
