// Disposable CI fixture only: physical concurrent sessions contest the final slot.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const container=process.env.FIXTURE_CONTAINER||'';
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.match(container,/^[a-f0-9]{64}$/);
const db='pkaa_foundation_fixture',args=['psql','-X','-qAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'];
const sql=input=>execFileSync('docker',['exec','-i',container,...args],{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:15000}).trim();
const actor='97000000-0000-4000-8000-000000000004';
const context="set local role authenticated;select set_config('fixture.actor','"+actor+"',true);";
const insert=keyword=>"insert into public.candidate_job_alerts(user_id,keyword) values('"+actor+"','"+keyword+"');";
const begin="begin;set local lock_timeout='12s';set local statement_timeout='15s';";
function connection(name){
 const child=spawn('docker',['exec','-i','-e','PGAPPNAME='+name,container,...args],{stdio:['pipe','pipe','pipe']});
 let out='',err='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);child.stdin.on('error',()=>{});
 const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve({code,out,err}));});
 return {child,done,output:()=>out,send:s=>child.stdin.write(s+'\n'),end:()=>child.stdin.end()};
}
async function until(check,label){for(let i=0;i<100;i++){if(check())return;await delay(80);}throw Error(label);}
sql("insert into auth.users(id,raw_user_meta_data) values('"+actor+"','{}');insert into public.user_roles(user_id,role) values('"+actor+"','candidate') on conflict do nothing;"+begin+context+"insert into public.candidate_job_alerts(user_id,keyword) select '"+actor+"','Seed '||n from generate_series(1,29) n;commit;");
const first=connection('pkaa_alert_first'),second=connection('pkaa_alert_second');
try{
 first.send(begin+context+insert('Contender A')+"select 'FIRST_HELD';");
 await until(()=>first.output().includes('FIRST_HELD'),'First insert barrier unavailable');
 second.send(begin+context+insert('Contender B')+'commit;');second.end();
 await until(()=>sql("select count(*) from pg_stat_activity where datname='"+db+"' and application_name='pkaa_alert_second' and wait_event_type='Lock';")==='1','Second insert did not wait on quota key');
 first.send('commit;');first.end();
 const a=await first.done,b=await second.done;
 assert.equal(a.code,0);assert.notEqual(b.code,0);assert.match(b.err,/candidate_job_alerts_quota_slot_unique/);
 assert.equal(sql("select count(*) from public.candidate_job_alerts where user_id='"+actor+"';"),'30');
 console.log('PASS physical concurrent final-slot contention: at most 30 alerts');
}finally{
 first.child.kill();second.child.kill();
 await Promise.allSettled([first.done,second.done]);
 sql("delete from auth.users where id='"+actor+"';");
}
assert.equal(sql("select count(*) from public.candidate_job_alerts where user_id='"+actor+"';"),'0');
