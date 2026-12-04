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
