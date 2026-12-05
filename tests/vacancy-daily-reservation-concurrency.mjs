// Disposable CI PostgreSQL concurrency acceptance. Never use a hosted database.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
const container=process.env.FIXTURE_CONTAINER||'';
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.match(container,/^[a-f0-9]{64}$/);
const db='pkaa_daily_slot_fixture',args=['psql','-X','-qAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'];
const sql=input=>execFileSync('docker',['exec','-i',container,...args],{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:15000}).trim();
execFileSync('docker',['exec',container,'createdb','-U','postgres',db],{timeout:15000});
const id=n=>'95000000-0000-4000-8000-'+String(n).padStart(12,'0');
const a=id(1),b=id(2),revision=id(3),firstId=id(4),secondId=id(5),thirdId=id(6);
const date='2026-12-04',stamp=date+'T10:05:00Z';
sql("do $$begin if current_database()<>'pkaa_daily_slot_fixture' or to_regnamespace('private') is not null then raise exception 'Not fresh fixture';end if;end$$;create schema auth;create schema private;create table auth.users(id uuid primary key);"+[a,b].map(v=>"insert into auth.users values('"+v+"');").join('')+readFileSync(new URL('../database/review/vacancy-import-review.sql',import.meta.url),'utf8'));
sql("insert into private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,import_allowed,recorded_by) values('fixture','https://jobs.example','synthetic','2026-12-31',true,'"+a+"');insert into private.vacancy_import_feed_configs(source_id,feed_url,retrieval_allowed) values('fixture','https://jobs.example/feed.json',true);insert into private.vacancy_sync_schedules(source_id,revision,enabled,utc_minute) values('fixture','"+revision+"',false,600);insert into private.vacancy_sync_schedule_events(event_id,source_id,actor_id,next_enabled,next_utc_minute) values('"+revision+"','fixture','"+a+"',false,600);");
const insertAttempt=(batch,actor)=>"insert into private.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) values('"+batch+"','fixture','"+actor+"','"+stamp+"');";
const insertSlot=batch=>"insert into private.vacancy_sync_daily_slots(source_id,slot_date,batch_id,schedule_revision,attempt_started_at) values('fixture','"+date+"','"+batch+"','"+revision+"','"+stamp+"');";
const begin="begin;set local lock_timeout='12s';set local statement_timeout='15s';";
function connection(name){
 const child=spawn('docker',['exec','-i','-e','PGAPPNAME='+name,container,...args],{stdio:['pipe','pipe','pipe']});
 let out='',err='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);child.stdin.on('error',()=>{});
 const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve({code,out,err}));});
 return {child,done,output:()=>out,send:s=>child.stdin.write(s+'\n'),end:()=>child.stdin.end()};
}
async function until(check,label){for(let i=0;i<100;i++){if(check())return;await delay(80);}throw Error(label);}
async function race(firstSql,secondSql,finish,secondSucceeds){
 const first=connection('pkaa_daily_first'),second=connection('pkaa_daily_second');
 try{
  first.send(begin+firstSql+"select 'FIRST_HELD';");
  await until(()=>first.output().includes('FIRST_HELD'),'First transaction barrier unavailable');
  second.send(begin+secondSql+'commit;');second.end();
  await until(()=>sql("select count(*) from pg_stat_activity where datname='"+db+"' and application_name='pkaa_daily_second' and wait_event_type='Lock';")==='1','Second transaction did not wait');
  first.send(finish+';');first.end();
  const x=await first.done,y=await second.done;assert.equal(x.code,0,'First transaction failed');
  if(secondSucceeds)assert.equal(y.code,0,'Second transaction failed');
  else{assert.notEqual(y.code,0,'Conflicting reservation accepted');assert.match(y.err,/duplicate key value violates unique constraint/);}
 }finally{first.child.kill();second.child.kill();}
}
// A rollback of the first contender must release both pending inserts.
await race(insertAttempt(firstId,a)+insertSlot(firstId),insertAttempt(secondId,b)+insertSlot(secondId),'rollback',true);
assert.equal(sql("select count(*) from private.vacancy_sync_attempts where batch_id='"+firstId+"';"),'0');
assert.equal(sql("select count(*) from private.vacancy_sync_daily_slots where batch_id='"+secondId+"';"),'1');
console.log('PASS concurrent rollback: no orphan attempt or slot; second actor commits exact pair');
// Once committed, a different actor cannot acquire the unresolved source.
await race("select batch_id from private.vacancy_sync_attempts where batch_id='"+secondId+"' for update;","update private.vacancy_sync_attempts set state='empty',finished_at=greatest(now(),started_at) where batch_id='"+secondId+"';"+insertAttempt(thirdId,a)+insertSlot(thirdId),'commit',false);
assert.equal(sql("select state from private.vacancy_sync_attempts where batch_id='"+secondId+"';"),'reserved');
assert.equal(sql("select count(*) from private.vacancy_sync_attempts where batch_id='"+thirdId+"';"),'0');
sql("update private.vacancy_sync_attempts set state='empty',finished_at=greatest(now(),started_at) where batch_id='"+secondId+"';");
// Terminal state does not free a daily slot; failed pair insert rolls back.
assert.throws(()=>sql(begin+insertAttempt(thirdId,a)+insertSlot(thirdId)+'commit;'));
assert.equal(sql('select count(*) from private.vacancy_sync_attempts;'),'1');
assert.equal(sql('select count(*) from private.vacancy_sync_daily_slots;'),'1');
console.log('PASS concurrent conflict and terminal completion preserve permanent daily slot; no orphan journal row');

// Actual server adapter over physical psql connections, with synthetic
// credentials and injected DNS/HTTPS. No real external feed or hosted Auth.
import {createIntegratedScheduledVacancySync} from '../server/proposals/vacancy-sync.mjs';
import {createScheduledRecovery} from '../server/proposals/vacancy-scheduled-recovery.mjs';
import {randomUUID} from 'node:crypto';
const session=id(7),initialRevision=id(8),activeRevision=id(9);
sql("create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id));insert into auth.sessions values('"+session+"','"+a+"');create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function private.account_access_allowed() returns boolean language sql stable as $$select auth.uid() is not null$$;create function private.is_admin() returns boolean language sql stable as $$select auth.uid()='"+a+"'::uuid$$;");
function prepare(source){
 sql("insert into private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,import_allowed,recorded_by) values('"+source+"','https://jobs.example','synthetic','2026-12-31',true,'"+a+"');insert into private.vacancy_import_feed_configs(source_id,feed_url,retrieval_allowed) values('"+source+"','https://jobs.example/feed.json',true);");
 const initial=randomUUID(),active=randomUUID();
 sql("insert into private.vacancy_sync_schedules(source_id,revision,enabled,utc_minute) values('"+source+"','"+initial+"',false,600);insert into private.vacancy_sync_schedule_events(event_id,source_id,actor_id,next_enabled,next_utc_minute) values('"+initial+"','"+source+"','"+a+"',false,600);update private.vacancy_sync_schedules set revision='"+active+"',enabled=true where source_id='"+source+"';insert into private.vacancy_sync_schedule_events(event_id,source_id,actor_id,prior_revision,prior_enabled,prior_utc_minute,next_enabled,next_utc_minute) values('"+active+"','"+source+"','"+a+"','"+initial+"',false,600,true,600);");
 return active;
}
const literal=v=>v===null?'NULL':typeof v==='string'&&!/[\u0000\r\n]/.test(v)?"'"+v.replaceAll("'","''")+"'":Number.isSafeInteger(v)?String(v):(()=>{throw Error('Unsupported fixture parameter');})();
async function connectAdapter(){
 const child=spawn('docker',['exec','-i',container,'psql','-X','-At','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','pipe']});
 let pending=null,buffer='',closed=false;
 const done=new Promise(resolve=>child.once('close',resolve));
 const fail=()=>{closed=true;if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Fixture SQL failed'));}};
 child.once('error',fail);child.once('close',fail);child.stdin.on('error',()=>{});child.stderr.resume();
 child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);if(!pending)continue;if(line===pending.marker){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}else pending.lines.push(line);}});
 function run(q){
  if(closed||pending)throw Error('Fixture connection unavailable');
  return new Promise((resolve,reject)=>{const marker='DONE_'+randomUUID().replaceAll('-','');const timer=setTimeout(()=>{fail();child.kill();},12000);pending={marker,lines:[],resolve,reject,timer};child.stdin.write(q+';\n\\echo '+marker+'\n');});
 }
 try{await run("set standard_conforming_strings=on");await run("set lock_timeout='10s'");await run("set statement_timeout='12s'");}catch(e){child.kill();await done;throw e;}
 return {async query(source,params=[]){
  assert.ok(!source.includes(';'));const q=source.replace(/\$(\d+)/g,(_,n)=>{assert.ok(Number(n)<=params.length);return literal(params[Number(n)-1]);});
  if(/^select set_config/i.test(q)){await run(q);return {rows:[]};}
  if(/^select /i.test(q)){const lines=await run("select coalesce(json_agg(row_to_json(q)),'[]'::json) from ("+q+") q");assert.equal(lines.length,1);return {rows:JSON.parse(lines[0])};}
  if(/^(insert|update) /i.test(q)&&/ returning /i.test(q)){const lines=await run("with q as ("+q+") select coalesce(json_agg(row_to_json(q)),'[]'::json) from q");assert.equal(lines.length,1);return {rows:JSON.parse(lines[0])};}
  assert.match(q,/^(begin|commit|rollback|lock table)/i);const lines=await run(q);return {rows:[],command:lines.at(-1)?.split(' ')[0]};
 },async release(discard){if(discard)child.kill();else child.stdin.end();await done;}};
}
const now=()=>Date.parse(stamp);
const verifyCredential=async credential=>{assert.equal(credential,'synthetic');return {sub:a,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600};};
for(const scenario of ['recorded','empty','revoked-during-dns','revoked-during-fetch','concurrent']){
 const sourceId='runtime-'+scenario,scheduleRevision=prepare(sourceId),batchId=randomUUID(),input={sourceId,scheduleRevision,batchId,confirmation:true};
 let fetches=0;
 const revoke=()=>sql("update private.vacancy_import_feed_configs set retrieval_allowed=false where source_id='"+sourceId+"';");
 const sync=createIntegratedScheduledVacancySync({enabled:true,schedulerActorId:a,connect:connectAdapter,now,verifyCredential,verifyPermission:async()=>true,resolveHost:async()=>{if(scenario==='revoked-during-dns')revoke();return ['8.8.8.8'];},transport:async()=>{fetches++;if(scenario==='revoked-during-fetch')revoke();return JSON.stringify({vacancies:scenario==='empty'?[]:[{externalId:sourceId,sourceUrl:'https://jobs.example/'+sourceId,title:'Engineer',company:'Synthetic company',location:'Phnom Penh',closingDate:'2026-12-31'}]});}});
 if(scenario==='concurrent'){
  const outcomes=await Promise.allSettled([sync('synthetic',a,input),sync('synthetic',a,{...input,batchId:randomUUID()})]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(fetches,1);
 }else if(['recorded','empty'].includes(scenario)){
  const result=await sync('synthetic',a,input);assert.equal(result.status,scenario);assert.equal(result.publicationEnabled,false);assert.equal(fetches,1);await assert.rejects(sync('synthetic',a,input));assert.equal(fetches,1);
  const recover=createScheduledRecovery({enabled:true,schedulerActorId:a,connect:connectAdapter,now,verifyCredential});const receipt=await recover('synthetic',a,{...input,slotDate:date});assert.equal(receipt.status,scenario);assert.equal(receipt.dailySlotConsumed,true);assert.equal(receipt.retryAuthorized,false);
 }else{
  await assert.rejects(sync('synthetic',a,input));assert.equal(fetches,scenario==='revoked-during-dns'?0:1);assert.equal(sql("select state from private.vacancy_sync_attempts where source_id='"+sourceId+"';"),'uncertain');
  assert.equal(sql("select count(*) from private.vacancy_import_batches where feed_source_id='"+sourceId+"';"),'0');
 }
 assert.equal(sql("select count(*) from private.vacancy_sync_daily_slots where source_id='"+sourceId+"';"),'1');
 assert.equal(sql("select count(*) from private.vacancy_sync_attempts where source_id='"+sourceId+"';"),'1');
}
console.log('PASS actual integrated scheduled server adapter: physical PostgreSQL, injected feed, concurrent execution, revocation and reconciliation');

 // Use an already-terminal daily slot owned by a distinct synthetic worker.
 // Reviewer a has the verified administrator fixture session; worker b is
 // historical only. No live supervisor or hosted credentials are involved.
import {generateKeyPairSync,sign} from 'node:crypto';
import {createReconciliationReview} from '../server/proposals/vacancy-scheduler-reconciliation-review.mjs';
import {terminationSigningBytes} from '../server/proposals/vacancy-scheduler-termination.mjs';
{
 const invocationId=randomUUID(),workerRunId=randomUUID(),supervisorId=randomUUID(),evidenceId=randomUUID(),reviewId=randomUUID();
 const startedAt=new Date(Date.parse(stamp)-1000).toISOString(),terminatedAt=date+'T10:05:10.000Z',observedAt=date+'T10:05:15.000Z',reviewedAt=date+'T10:05:20.000Z';
 const ref={invocationId,startedAt},binding={...ref,workerRunId,supervisorId};
 const payload={...binding,evidenceId,terminatedAt,observedAt,permanentTermination:true,executionAuthorityRevoked:true,inFlightWorkDrained:true};
 const key=generateKeyPairSync('ed25519'),attestation={payload,signature:sign(null,terminationSigningBytes(payload),key.privateKey).toString('base64url')};
 sql("insert into private.vacancy_scheduler_invocations(invocation_id,actor_id,started_at,max_sources) values("+[invocationId,b,startedAt,1].map(literal).join(',')+");"+
  "insert into private.vacancy_scheduler_worker_bindings(invocation_id,started_at,worker_run_id,supervisor_id,bound_at) values("+[invocationId,startedAt,workerRunId,supervisorId,startedAt].map(literal).join(',')+");"+
  "insert into private.vacancy_scheduler_dispatch_items(invocation_id,ordinal,batch_id,source_id,schedule_revision,slot_date,planned_at) values("+[invocationId,0,secondId,'fixture',revision,date,startedAt].map(literal).join(',')+");");
 const review=createReconciliationReview({enabled:true,reviewerId:a,schedulerActorId:b,supervisorId,publicKey:key.publicKey.export({type:'spki',format:'pem'}),loadAttestation:async v=>{assert.deepEqual(v,binding);return attestation;},connect:connectAdapter,verifyCredential,now:()=>Date.parse(reviewedAt)});
 const request={...ref,reviewId,confirmation:true};
 await assert.rejects(review('synthetic',b,request));
 const result=await review('synthetic',a,request);
 assert.equal(result.status,'review-recorded');assert.equal(result.admissionHeld,true);assert.equal(result.admissionReleaseAuthorized,false);
 assert.equal(result.executionAuthorized,false);assert.equal(result.retryAuthorized,false);
 assert.equal(sql("select state from private.vacancy_scheduler_invocations where invocation_id="+literal(invocationId)+";"),'running');
 assert.equal(sql("select state from private.vacancy_sync_attempts where batch_id="+literal(secondId)+";"),'empty');
 assert.equal(sql("select count(*) from private.vacancy_sync_daily_slots where batch_id="+literal(secondId)+";"),'1');
 assert.equal(sql("select recorded_count||':'||empty_count||':'||length(evidence_digest) from private.vacancy_scheduler_reconciliation_reviews where review_id="+literal(reviewId)+";"),'0:1:64');
 await assert.rejects(review('synthetic',a,{...request,reviewId:randomUUID()}));
 assert.equal(sql('select count(*) from private.vacancy_scheduler_reconciliation_reviews;'),'1');
 // All ordinary API principals remain excluded from direct audit writes and reads.
 for(const role of ['anon','authenticated','service_role']){
  for(const permission of ['SELECT','INSERT','UPDATE','DELETE']){
   assert.equal(sql("select has_table_privilege("+literal(role)+",'private.vacancy_scheduler_reconciliation_reviews',"+literal(permission)+");"),'f');
  }
 }
 assert.equal(sql("select relrowsecurity from pg_class where oid='private.vacancy_scheduler_reconciliation_reviews'::regclass;"),'t');
 assert.throws(()=>sql("insert into private.vacancy_scheduler_invocations(invocation_id,actor_id,started_at,max_sources) values("+[randomUUID(),a,reviewedAt,1].map(literal).join(',')+");"));
}
console.log('PASS actual reconciliation review audit: signed synthetic attestation, isolated physical PostgreSQL, duplicate denial, private privileges and admission retained');
