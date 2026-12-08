// CAN-R07-C06: physical disposable connections, real synthetic JWT claims,
// no hosted target or authority mutation outside the designated fixture.
// Use SET LOCAL ROLE authenticated to exercise the same RLS as PostgREST.
// No raw tokens, identities, SQL or database responses are logged.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function verifyCandidateAlertLifecycleRaces({env,container,guard,identity,rowId,mutateB}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/develop/build-006-authentication');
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
 assert.equal(sql(check+"SELECT count(*) FROM private.account_access_state WHERE user_id="+actor+" AND NOT suspended;"),'1');
 assert.equal(sql(check+"SELECT count(*) FROM auth.sessions WHERE "+sessionMatch+" AND not_after IS NULL;"),'1');
 for(const [label,transition,restore] of [['suspension',suspend,unsuspend],['expiry',expire,unexpire]]){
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
     sql(check+"SELECT count(*) FROM auth.sessions WHERE "+sessionMatch+" AND not_after='2000-01-01T00:00:00Z';")==='1';
    if(changed)restore();
    if(transitionCommitted||changed)reset();
   }
   committed();
  }
 }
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
