// Actual multi-connection tests, restricted to the disposable CI container.
// Uses real proposed function bodies, minimal synthetic schema, actual proposed
// session predicate and synthetic Auth sessions. No external project connection.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const container=process.env.FIXTURE_CONTAINER||'';
assert.match(container,/^[a-f0-9]{64}$/,'Disposable CI container required');
assert.equal(process.env.GITHUB_ACTIONS,'true','CI fixture only');
const database='pkaa_concurrency_fixture';
const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d',database,'-v','ON_ERROR_STOP=1'];
const sql=(input)=>execFileSync('docker',args,{input,encoding:'utf8',timeout:15000}).trim();
execFileSync('docker',['exec',container,'createdb','-U','postgres',database],{timeout:15000});
const gate=readFileSync(new URL('../database/proposals/account-access-gate.sql',import.meta.url),'utf8');
const start=gate.indexOf('create table private.account_access_state');
const end=gate.indexOf('-- Restrictive policies intersect',start);
assert.ok(start>=0&&end>start);
const journalStart=gate.indexOf('create table private.account_access_events');
const journalEnd=gate.indexOf('-- Privileged entrypoint coverage.',journalStart);
assert.ok(journalStart>=0&&journalEnd>journalStart);
const body=name=>{
 const a=gate.indexOf('CREATE OR REPLACE FUNCTION private.'+name+'(');
 const b=gate.indexOf('end $function$;',a);
 assert.ok(a>=0&&b>a);return gate.slice(a,b+'end $function$;'.length);
};
const admin='10000000-0000-4000-8000-000000000001',session='20000000-0000-4000-8000-000000000001';
const job='30000000-0000-4000-8000-000000000001',incident='40000000-0000-4000-8000-000000000001';
sql(String.raw`
do $$begin if current_database()<>'pkaa_concurrency_fixture' or to_regnamespace('auth') is not null then raise exception 'Not a fresh fixture';end if;end$$;
create schema auth;
create schema private;
create table auth.users(id uuid primary key,is_anonymous boolean not null default false,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz,not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',current_setting('fixture.session',true))$$;
create table public.user_roles(user_id uuid,role text,primary key(user_id,role));
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')$$;
create table public.companies(id uuid primary key,owner_id uuid,verification_status text);
create table public.jobs(id uuid primary key,company_id uuid,created_by uuid,status text,updated_at timestamptz,expires_at timestamptz,title text,description text);
create table public.job_review_events(job_id uuid,reviewer_id uuid,action text,notes text);
create table public.applications(applicant_id uuid);
create table public.account_role_events(id uuid primary key default gen_random_uuid(),target_user_id uuid,actor_id uuid,role text,action text,reason text);
create table public.security_incidents(id uuid primary key,category text,severity text,title text,created_by uuid,status text default 'open');
create table public.security_incident_events(incident_id uuid,actor_id uuid,action text,reason text);
grant usage on schema private,auth to authenticated;
insert into auth.users(id) values('10000000-0000-4000-8000-000000000001');
insert into auth.sessions(id,user_id,created_at) values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now()-interval '1 day');
insert into public.user_roles values('10000000-0000-4000-8000-000000000001','admin');
insert into public.companies values('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','verified');
insert into public.jobs values('30000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','pending','2026-01-01T00:00:00Z',now()+interval '30 days','Synthetic vacancy','Synthetic description');
`+gate.slice(start,end)+body('review_pending_vacancy_atomic')+'\n'+body('create_security_incident_once')+'\n'+body('change_ordinary_account_role')+'\n'+gate.slice(journalStart,journalEnd)+String.raw`
revoke all on function private.review_pending_vacancy_atomic(uuid,timestamptz,text,text),private.create_security_incident_once(uuid,text,text,text,text) from public;
grant execute on function private.review_pending_vacancy_atomic(uuid,timestamptz,text,text),private.create_security_incident_once(uuid,text,text,text,text) to authenticated;
revoke all on function private.change_ordinary_account_role(uuid,text,boolean,boolean,text) from public;
grant execute on function private.change_ordinary_account_role(uuid,text,boolean,boolean,text) to authenticated;
`);
function connection(name){
 const child=spawn('docker',['exec','-i','-e','PGAPPNAME='+name,container,...args.slice(3)],{stdio:['pipe','pipe','pipe']});
 let out='',err='';
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
 child.stdin.on('error',()=>{});
 const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve({code,out,err}));});
 return {child,done,output:()=>out,send:s=>child.stdin.write(s+'\n'),end:()=>child.stdin.end()};
}
const setup="begin; set local role authenticated; select set_config('fixture.actor','"+admin+"',true); select set_config('fixture.session','"+session+"',true);";
async function until(check,label){
 for(let i=0;i<100;i++){if(check())return;await delay(100);}
 throw Error(label);
}
async function race(firstCall,secondCall,secondSucceeds,expectedError=/Pending vacancy changed or unavailable/,trusted=false){
 const first=connection('pkaa_race_first'),second=connection('pkaa_race_second');
 try{
  const context=trusted?setup+' reset role;':setup;
  first.send(context+firstCall+"; select 'FIRST_HELD';");
  await until(()=>first.output().includes('FIRST_HELD'),'First transaction did not reach barrier');
  second.send(context+secondCall+'; commit;');second.end();
  await until(()=>sql("select count(*) from pg_stat_activity where application_name='pkaa_race_second' and wait_event_type='Lock';")==='1','Second transaction did not block on first');
  first.send('commit;');first.end();
  const a=await first.done,b=await second.done;
  assert.equal(a.code,0,'First transaction failed: '+a.err);
  if(secondSucceeds){assert.equal(b.code,0,'Idempotent second transaction failed: '+b.err);}
  else{assert.notEqual(b.code,0,'Conflicting second transaction accepted');assert.match(b.err,expectedError);}
 }finally{first.child.kill();second.child.kill();}
}
const decision=(action)=>"select private.review_pending_vacancy_atomic('"+job+"','2026-01-01T00:00:00Z','"+action+"','fixture')";
await race(decision('approved'),decision('rejected'),false);
assert.equal(sql("select status from public.jobs where id='"+job+"';"),'approved');
assert.equal(sql("select count(*) from public.job_review_events where job_id='"+job+"' and action='approved';"),'1');
assert.equal(sql("select count(*) from public.job_review_events where job_id='"+job+"';"),'1');
console.log('PASS simultaneous vacancy decisions: one committed decision and one audit event');
const create="select private.create_security_incident_once('"+incident+"','authentication','high','Synthetic incident','fixture')";
await race(create,create,true);
assert.equal(sql("select count(*) from public.security_incidents where id='"+incident+"';"),'1');
assert.equal(sql("select count(*) from public.security_incident_events where incident_id='"+incident+"';"),'1');
console.log('PASS simultaneous identical incident requests: one incident and one audit event');

const target='10000000-0000-4000-8000-000000000003';
sql("insert into auth.users(id) values('"+target+"'); insert into public.user_roles values('"+target+"','candidate');");
const roleChange=(role,present,grant)=>"select private.change_ordinary_account_role('"+target+"','"+role+"',"+present+","+grant+",'fixture')";
await race(roleChange('employer',false,true),roleChange('employer',false,true),false,/Role state changed; refresh before retry/);
assert.equal(sql("select count(*) from public.user_roles where user_id='"+target+"' and role='employer';"),'1');
assert.equal(sql("select count(*) from public.account_role_events where target_user_id='"+target+"' and action='granted';"),'1');
console.log('PASS simultaneous duplicate grants: one role and one audit event');
await race(roleChange('candidate',true,false),roleChange('employer',true,false),false,/Cannot remove last ordinary role/);
assert.equal(sql("select role from public.user_roles where user_id='"+target+"';"),'employer');
assert.equal(sql("select count(*) from public.account_role_events where target_user_id='"+target+"' and action='revoked';"),'1');
assert.equal(sql("select count(*) from public.account_role_events where target_user_id='"+target+"';"),'2');
console.log('PASS simultaneous competing revocations: last ordinary role preserved');

// Internal journal functions remain ungranted to authenticated. These calls
// simulate the trusted server transaction context as fixture owner only.
assert.equal(sql("select has_function_privilege('authenticated','private.begin_account_access_operation(uuid,uuid,text,bigint,text)','EXECUTE');"),'f');
assert.equal(sql("select has_function_privilege('authenticated','private.advance_account_access_operation(uuid,text,text)','EXECUTE');"),'f');
const suspend='60000000-0000-4000-8000-000000000001',other='60000000-0000-4000-8000-000000000002',restore='60000000-0000-4000-8000-000000000003';
const beginAccess=(id,action,revision)=>"select (private.begin_account_access_operation('"+id+"','"+target+"','"+action+"',"+revision+",'fixture')).phase";
const advance=(id,from,to)=>"select (private.advance_account_access_operation('"+id+"','"+from+"','"+to+"')).phase";
await race(beginAccess(suspend,'suspend',0),beginAccess(suspend,'suspend',0),true,undefined,true);
assert.equal(sql("select count(*) from private.account_access_operations where target_user_id='"+target+"';"),'1');
await race(beginAccess(suspend,'suspend',0)+"; select 1 from auth.users where id='"+target+"' for update",beginAccess(other,'suspend',0),false,/account_access_one_pending/,true);
assert.equal(sql("select count(*) from private.account_access_operations where target_user_id='"+target+"';"),'1');
await race(advance(suspend,'begin','gate_closed'),advance(suspend,'begin','gate_closed'),false,/Operation changed/,true);
assert.equal(sql("select suspended::text||':'||revision from private.account_access_state where user_id='"+target+"';"),'true:1');
assert.equal(sql("select count(*) from private.account_access_events where target_user_id='"+target+"' and action='suspended';"),'1');
// Only mock auth tables in this disposable database are changed.
sql("update auth.users set banned_until=now()+interval '1 day' where id='"+target+"';");
const trustedSetup=setup+' reset role;';
sql(trustedSetup+advance(suspend,'gate_closed','auth_banned')+';'+advance(suspend,'auth_banned','sessions_revoked')+';'+advance(suspend,'sessions_revoked','complete')+';commit;');
sql(trustedSetup+beginAccess(restore,'restore',1)+';'+advance(restore,'begin','sessions_revoked')+';commit;');
sql("update auth.users set banned_until=null where id='"+target+"';");
sql(trustedSetup+advance(restore,'sessions_revoked','auth_unbanned')+';commit;');
await race(advance(restore,'auth_unbanned','complete'),advance(restore,'auth_unbanned','complete'),false,/Operation changed/,true);
assert.equal(sql("select suspended::text||':'||revision from private.account_access_state where user_id='"+target+"';"),'false:2');
assert.equal(sql("select count(*) from private.account_access_events where target_user_id='"+target+"';"),'2');
assert.equal(sql("select count(*) from private.account_access_operations where target_user_id='"+target+"' and phase='complete';"),'2');
console.log('PASS concurrent account access journal retries, competing requests, suspension and restoration transitions');
