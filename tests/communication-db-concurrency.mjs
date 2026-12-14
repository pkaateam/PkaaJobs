// Real PostgreSQL multi-connection acceptance, synthetic Auth only.
// Never connect to a hosted database. Run in the dedicated CI service container.
import assert from 'node:assert/strict';
import {guardCommunicationConnection} from '../server/proposals/communication-connection-guard.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const container=process.env.FIXTURE_CONTAINER||'';
assert.match(container,/^[a-f0-9]{64}$/);assert.equal(process.env.GITHUB_ACTIONS,'true');
const foundationAccountOnly=process.argv.includes('--foundation-account-only');
assert.ok(process.argv.slice(2).every(arg=>arg==='--foundation-account-only'),'Unknown communication acceptance mode');
const db='pkaa_communication_fixture',args=['psql','-X','-qAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'];
const sql=input=>execFileSync('docker',['exec','-i',container,...args],{input,encoding:'utf8',timeout:15000}).trim();
execFileSync('docker',['exec',container,'createdb','-U','postgres',db],{timeout:15000});
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const gate=read('database/proposals/account-access-gate.sql'),start=gate.indexOf('create table private.account_access_state'),end=gate.indexOf('-- Restrictive policies intersect',start);
assert.ok(start>=0&&end>start);
const id=(prefix,n)=>prefix+'0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const candidate=id('1',1),employer=id('1',2),admin=id('1',3),cs=id('2',1),es=id('2',2),as=id('2',3),company=id('3',1),job=id('4',1),app=id('5',1),req=id('6',1),req2=id('6',2),req3=id('6',3);
sql(
"do $$begin if current_database()<>'pkaa_communication_fixture' or to_regnamespace('auth') is not null then raise exception 'Not fresh fixture';end if;end$$;\n"+
"create schema auth;create schema private;\n"+
"create table auth.users(id uuid primary key,is_anonymous boolean not null default false,banned_until timestamptz);\n"+
"create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz,not_after timestamptz);\n"+
"create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;\n"+
"create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;\n"+
"create table public.user_roles(user_id uuid,role text,primary key(user_id,role));\n"+
// These are synthetic tables created in the fresh pkaa_communication_fixture DB.
// Match the reviewed Foundation RLS prerequisite; never modify managed Auth.
"alter table auth.sessions enable row level security;alter table public.user_roles enable row level security;\n"+
"create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')$$;\n"+
"create table public.companies(id uuid primary key,owner_id uuid,verification_status text);\n"+
"create table public.jobs(id uuid primary key,company_id uuid,created_by uuid);\n"+
"create table public.applications(id uuid primary key,job_id uuid,company_id uuid,applicant_id uuid,status text);\n"+
"insert into auth.users(id) values('"+candidate+"'),('"+employer+"'),('"+admin+"');\n"+
"insert into auth.sessions(id,user_id,created_at) values('"+cs+"','"+candidate+"',now()-interval '1 day'),('"+es+"','"+employer+"',now()-interval '1 day'),('"+as+"','"+admin+"',now()-interval '1 day');\n"+
"insert into public.user_roles values('"+candidate+"','candidate'),('"+employer+"','employer'),('"+admin+"','admin');\n"+
"insert into public.companies values('"+company+"','"+employer+"','verified');insert into public.jobs values('"+job+"','"+company+"','"+employer+"');insert into public.applications values('"+app+"','"+job+"','"+company+"','"+candidate+"','submitted');\n"+
gate.slice(start,end)+
['application-messaging','communication-direct-access-barrier','communication-server-capabilities','communication-scoped-locks','communication-session-locks','communication-admission'].map(n=>read('database/review/'+n+'.sql')).join('\n'));
// Execute the actual connection identity query under disposable login roles.
// SET SESSION AUTHORIZATION is used only by the superuser-owned fixture.
sql("create role pkaa_fixture_comm_participant login noinherit;create role pkaa_fixture_comm_moderator login noinherit;grant pkaa_communication_participant to pkaa_fixture_comm_participant;grant pkaa_communication_moderator to pkaa_fixture_comm_moderator;");
async function checkout(kind,login,capability){
 let destroyed=false;
 const client={query:async query=>({rows:[JSON.parse(sql("set session authorization "+login+";set role "+capability+";select row_to_json(q) from ("+query+") q;"))]}),release:async discard=>{destroyed=discard;}};
 try{await guardCommunicationConnection(async()=>client,kind)();return {accepted:true,destroyed};}
 catch{return {accepted:false,destroyed};}
}
assert.deepEqual(await checkout('participant','pkaa_fixture_comm_participant','pkaa_communication_participant'),{accepted:true,destroyed:false});
assert.deepEqual(await checkout('moderator','pkaa_fixture_comm_moderator','pkaa_communication_moderator'),{accepted:true,destroyed:false});
assert.deepEqual(await checkout('participant','pkaa_fixture_comm_moderator','pkaa_communication_moderator'),{accepted:false,destroyed:true});
sql("grant pkaa_communication_moderator to pkaa_fixture_comm_participant;");
assert.deepEqual(await checkout('participant','pkaa_fixture_comm_participant','pkaa_communication_participant'),{accepted:false,destroyed:true});
sql("revoke pkaa_communication_moderator from pkaa_fixture_comm_participant;");
console.log('PASS dedicated connection identity checks against real PostgreSQL login and capability roles');

// PostgreSQL 17 role provisioning regression, in the existing dedicated
// disposable service only. No application or provider roles are altered.
// A CREATEROLE installer can lose its temporary SET grant while retaining
// bootstrap ADMIN authority; only the already authorized superuser fixture
// may remove the bootstrap grant. This does not authorize hosted provisioning.
{
 const absent="select to_regrole('pkaa_fixture_role_creator') is null and to_regrole('pkaa_fixture_role_owned') is null;";
 assert.equal(sql(absent),'t');
 sql(`begin;
 do $fixture$ begin
 if current_database()<>'pkaa_communication_fixture'
 or not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper)
 or current_setting('server_version_num')::int<160000 then raise exception 'Not authorized disposable role fixture';end if;
 end $fixture$;
 create role pkaa_fixture_role_creator nologin noinherit nosuperuser createrole nocreatedb noreplication nobypassrls;
 set local createrole_self_grant='';
 set local role pkaa_fixture_role_creator;
 create role pkaa_fixture_role_owned nologin noinherit nosuperuser nocreaterole nocreatedb noreplication nobypassrls;
 grant pkaa_fixture_role_owned to current_user with set true,inherit false;
 revoke pkaa_fixture_role_owned from current_user;
 do $retained$ begin
 if not exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles g on g.oid=m.grantor
 where m.roleid=to_regrole('pkaa_fixture_role_owned') and m.member=to_regrole(current_user)
 and m.admin_option and not m.set_option and not m.inherit_option and g.rolsuper)
 or pg_has_role(current_user,'pkaa_fixture_role_owned','SET')
 then raise exception 'Bootstrap ADMIN regression not reproduced';end if;
 end $retained$;
 reset role;
 revoke pkaa_fixture_role_owned from pkaa_fixture_role_creator;
 do $clean$ begin
 if exists(select 1 from pg_catalog.pg_auth_members m where m.roleid=to_regrole('pkaa_fixture_role_owned') or m.member=to_regrole('pkaa_fixture_role_owned'))
 or pg_has_role('pkaa_fixture_role_creator','pkaa_fixture_role_owned','SET')
 then raise exception 'Authorized fixture role cleanup failed';end if;
 end $clean$;
 rollback;`);
 assert.equal(sql(absent),'t');
 console.log('PASS disposable PostgreSQL bootstrap ADMIN retention and authorized removal; no hosted provisioning claim');
}

// Prove the separate provisioning authority boundary using only new
// synthetic roles in this disposable database. No provider role changes.
{
 const roles=['pkaa_fixture_tg_role_installer','pkaa_fixture_tg_role_account','pkaa_fixture_tg_role_replay'];
 const absent="select "+roles.map(r=>"to_regrole('"+r+"') is null").join(' and ')+";";
 assert.equal(sql(absent),'t');
 try{
  sql("begin; set local statement_timeout='12s'; "+
   "do $guard$ begin if current_database()<>'pkaa_communication_fixture' or current_setting('server_version_num')::integer<160000 or not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) then raise exception 'Synthetic provisioning requires isolated PostgreSQL 16+ superuser';end if;end $guard$; "+
   "create role pkaa_fixture_tg_role_installer nologin noinherit nosuperuser nocreatedb createrole noreplication nobypassrls; "+
   "set local createrole_self_grant=''; set local role pkaa_fixture_tg_role_installer; "+
   "create role pkaa_fixture_tg_role_account nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls; "+
   "create role pkaa_fixture_tg_role_replay nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls; "+
   "grant pkaa_fixture_tg_role_account,pkaa_fixture_tg_role_replay to current_user with set true, inherit false; "+
   "revoke pkaa_fixture_tg_role_account,pkaa_fixture_tg_role_replay from current_user; reset role; "+
   "do $bootstrap$ begin if (select count(*) from pg_catalog.pg_auth_members m join pg_catalog.pg_roles g on g.oid=m.grantor where m.roleid in (to_regrole('pkaa_fixture_tg_role_account'),to_regrole('pkaa_fixture_tg_role_replay')) and m.member=to_regrole('pkaa_fixture_tg_role_installer') and m.admin_option and not m.set_option and not m.inherit_option and g.rolsuper)<>2 then raise exception 'Expected retained bootstrap ADMIN memberships not reproduced';end if; "+
   "if pg_has_role('pkaa_fixture_tg_role_installer','pkaa_fixture_tg_role_account','SET') or pg_has_role('pkaa_fixture_tg_role_installer','pkaa_fixture_tg_role_replay','SET') then raise exception 'Temporary fixture SET membership retained';end if;end $bootstrap$; "+
   // Only the already-authorized synthetic superuser performs the revocation.
   // RESTRICT prevents silently removing dependent grants.
   "revoke pkaa_fixture_tg_role_account,pkaa_fixture_tg_role_replay from pkaa_fixture_tg_role_installer restrict; "+
   "do $closed$ begin if exists(select 1 from pg_catalog.pg_auth_members m where m.roleid in (to_regrole('pkaa_fixture_tg_role_account'),to_regrole('pkaa_fixture_tg_role_replay')) or m.member in (to_regrole('pkaa_fixture_tg_role_account'),to_regrole('pkaa_fixture_tg_role_replay'))) then raise exception 'Provisioned fixture owner membership retained';end if; "+
   "if (select count(*) from pg_catalog.pg_roles where rolname in ('pkaa_fixture_tg_role_account','pkaa_fixture_tg_role_replay') and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))<>2 then raise exception 'Unsafe provisioned fixture owner attributes';end if; "+
   "if pg_has_role('pkaa_fixture_tg_role_installer','pkaa_fixture_tg_role_account','SET') or pg_has_role('pkaa_fixture_tg_role_installer','pkaa_fixture_tg_role_replay','SET') then raise exception 'Provisioned fixture installer retains SET path';end if;end $closed$; "+
   // The former creator still has CREATEROLE, but must no longer be able
   // to recreate either protected owner membership after authorized cleanup.
   "set local role pkaa_fixture_tg_role_installer; "+
   "do $regrant$ declare owner_name text; begin foreach owner_name in array array['pkaa_fixture_tg_role_account','pkaa_fixture_tg_role_replay'] loop begin execute format('grant %I to %I with set true, inherit false',owner_name,current_user); raise exception 'Provisioned installer recreated owner membership'; exception when insufficient_privilege then null; end; end loop; end $regrant$; "+
   "reset role; do $final$ begin if exists(select 1 from pg_catalog.pg_auth_members m where m.roleid in (to_regrole('pkaa_fixture_tg_role_account'),to_regrole('pkaa_fixture_tg_role_replay')) or m.member in (to_regrole('pkaa_fixture_tg_role_account'),to_regrole('pkaa_fixture_tg_role_replay'))) then raise exception 'Provisioned fixture membership reappeared';end if;end $final$; rollback;");
 }catch(error){
  assert.equal(sql(absent),'t','Provisioning fixture rollback residue');
  throw Error('Isolated Foundation bootstrap role provisioning failed');
 }
 assert.equal(sql(absent),'t','Provisioning fixture role residue');
 console.log('PASS isolated Foundation bootstrap role provisioning, authorized revocation and zero membership; synthetic only');
}

// Exercise the exact separately reviewed provisioning closure, including
// rejection and rollback paths. Both focused and full suites must pass.
{
 const {telegramFoundationRoleProvisioningAcceptance}=await import('./telegram-foundation-role-provisioning-acceptance.mjs');
 const count=telegramFoundationRoleProvisioningAcceptance(sql);
 assert.equal(count,5,'Mandatory provisioning scenario coverage changed');
 console.log('PASS five isolated Foundation provisioning closure scenarios; no managed provider authority claim');
}

// Isolate composed installation from the longer native Auth/browser run.
// Synthetic PostgreSQL only; exact review DDL and guards, no runtime grants.
{
 const stages=['telegram-persistence','telegram-reauthentication-proofs','telegram-operation-digest','telegram-foundation-participant-bridge','telegram-foundation-identity','telegram-foundation-proof-consumption','telegram-account-foundation-rls','telegram-foundation-replay','telegram-foundation-proof-bound-link','telegram-foundation-proof-bound-preferences','telegram-account-foundation-execution'];
 const roles=['pkaa_tg_account_owner','pkaa_tg_replay_owner','pkaa_fixture_tg_foundation_exec','pkaa_fixture_tg_provisioning_probe'];
 // Verify the entire installation inventory, not merely the entry points.
 const functions=['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)','telegram_reserve_replay_via_foundation(uuid,text,text,bigint)','telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)'];
 const tables=['telegram_reauthentication_proofs','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota'];
 const absent='select '+[...roles.map(r=>"to_regrole('"+r+"') is null"),...functions.map(f=>"to_regprocedure('private."+f+"') is null"),...tables.map(t=>"to_regclass('private."+t+"') is null")].join(' and ')+';';
 assert.equal(sql(absent),'t');
 const ddl=stages.map(n=>'\\echo FOUNDATION_COMPOSITION_STAGE='+n+'\n'+read('database/review/'+n+'.sql')).join('\n');
 try{
  const {telegramAccountFoundationExecutionSql}=await import('./telegram-account-foundation-execution-acceptance.mjs');
  const claims=(sub,session_id)=>({sub,session_id,role:'authenticated',is_anonymous:false});
  // Match the native provider claim interface only within this synthetic
  // transaction. The existing fixture auth.uid() is restored by rollback.
  const fixtureUid="create or replace function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;";
  const behavior=telegramAccountFoundationExecutionSql({candidate:claims(candidate,cs),employer:claims(employer,es),admin:claims(admin,as)});
  // Exercise the exact composed catalog guard after authorized provisioning.
  // All objects and grants are synthetic and rolled back in this transaction.
  const review=read('database/review/telegram-account-foundation-execution.sql');
  const guardStart=review.indexOf('do $guard$'),guardEnd=review.indexOf('$guard$;',guardStart+10);
  assert.ok(guardStart>=0&&guardEnd>guardStart,'Missing composed owner closure guard');
  const closure=review.slice(guardStart,guardEnd+'$guard$;'.length);
  assert.ok(!closure.includes('$fixture_closure$'));
  const rejected=expected=>"DO $fixture_deny$ DECLARE msg text; BEGIN BEGIN EXECUTE $fixture_closure$"+closure+"$fixture_closure$; RAISE EXCEPTION 'Retained provisioning grant accepted' USING ERRCODE='PZ086'; EXCEPTION WHEN SQLSTATE 'P0001' THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT; IF msg<> '"+expected+"' THEN RAISE; END IF; END; END $fixture_deny$;";
  const provisioning=[
   "DO $fixture_authority$ BEGIN IF current_database()<>'pkaa_communication_fixture' OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) THEN RAISE EXCEPTION 'Isolated authorized provisioning required';END IF;END $fixture_authority$;",
   "CREATE ROLE pkaa_fixture_tg_provisioning_probe NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;",
   "GRANT pkaa_tg_account_owner,pkaa_tg_replay_owner TO pkaa_fixture_tg_provisioning_probe WITH ADMIN TRUE, SET FALSE, INHERIT FALSE;",
   rejected('Composed Foundation owner ADMIN membership retained'),
   "REVOKE pkaa_tg_account_owner,pkaa_tg_replay_owner FROM pkaa_fixture_tg_provisioning_probe RESTRICT;",
   closure,
   "GRANT pkaa_tg_account_owner TO pkaa_fixture_tg_provisioning_probe WITH ADMIN FALSE, SET TRUE, INHERIT FALSE;",
   rejected('Composed Foundation owner SET membership retained'),
   "REVOKE pkaa_tg_account_owner FROM pkaa_fixture_tg_provisioning_probe RESTRICT;",
   closure,
   "GRANT pkaa_tg_replay_owner TO pkaa_fixture_tg_provisioning_probe WITH ADMIN FALSE, SET FALSE, INHERIT TRUE;",
   rejected('Composed Foundation owner INHERIT membership retained'),
   "REVOKE pkaa_tg_account_owner,pkaa_tg_replay_owner FROM pkaa_fixture_tg_provisioning_probe RESTRICT;",
   closure,
   // Even a membership with all options disabled violates zero membership.
   "GRANT pkaa_tg_account_owner TO pkaa_fixture_tg_provisioning_probe WITH ADMIN FALSE, SET FALSE, INHERIT FALSE;",
   rejected('Composed Foundation owner membership retained'),
   "REVOKE pkaa_tg_account_owner FROM pkaa_fixture_tg_provisioning_probe RESTRICT;",
   closure,
   "GRANT pkaa_tg_account_owner TO pkaa_tg_replay_owner WITH SET TRUE, INHERIT FALSE;",
   rejected('Replay owner inherits account capability'),
   "REVOKE pkaa_tg_account_owner FROM pkaa_tg_replay_owner RESTRICT;",
   closure,
   "DROP ROLE pkaa_fixture_tg_provisioning_probe;"
  ].join('\n');

  sql("begin; set local statement_timeout='12s'; do $fixture$ begin if current_database()<>'pkaa_communication_fixture' or to_regclass('auth.users') is null then raise exception 'Not synthetic composition fixture';end if;end $fixture$;\n"+fixtureUid+"\n"+ddl+"\n\\echo FOUNDATION_COMPOSITION_STAGE=provisioning\n"+provisioning+"\n\\echo FOUNDATION_COMPOSITION_STAGE=behavior\n"+behavior+"\nrollback;");
 }catch(error){
  const stage=[...String(error?.stdout??'').matchAll(/^FOUNDATION_COMPOSITION_STAGE=([a-z-]+)\r?$/gm)].at(-1)?.[1];
  // Only classify the primary PostgreSQL error, not echoed SQL/CONTEXT
  // containing other guard messages.
  const detail=String(error?.stderr??'').split(/\r?\n/).find(line=>/^(?:psql:.*?:\s*)?(?:ERROR|FATAL):\s/.test(line))??'';
  const categories=[[/bootstrap admin membership retained/i,'bootstrap-admin-membership-retained'],[/owner ADMIN membership retained/i,'owner-admin-membership-retained'],[/owner SET membership retained/i,'owner-set-membership-retained'],[/owner INHERIT membership retained/i,'owner-inherit-membership-retained'],[/Unsafe Foundation execution wrapper/i,'wrapper-catalog'],[/Incompatible Foundation execution prerequisites/i,'incompatible-prerequisites'],[/helper grant ineffective/i,'helper-grant'],[/membership retained/i,'retained-membership'],[/owner attributes/i,'owner-attributes'],[/execution bypass/i,'execution-bypass'],[/insert-only boundary/i,'replay-insert-only'],[/direct identity table capability/i,'identity-table-access'],[/schema capability/i,'schema-access'],[/owner exceeds capability/i,'owner-boundary'],[/forced RLS/i,'forced-rls'],[/SET path retained/i,'installer-set-path'],[/inherits account capability/i,'owner-membership']];
  const category=categories.find(([pattern])=>pattern.test(detail))?.[1]??'unclassified';
  console.error('Synthetic Foundation composition stage='+([...stages,'provisioning','behavior'].includes(stage)?stage:'unknown')+' category='+category);
  assert.equal(sql(absent),'t','Composition rollback residue');
  throw Error('Isolated Foundation account execution composition failed');
 }
 assert.equal(sql(absent),'t');
 console.log('PASS isolated Foundation account execution composition, restricted lifecycle and rollback in synthetic PostgreSQL');
}

// The dedicated focused workflow runs only the provisioning and composed
// account acceptance above. Full authentication CI still executes every
// remaining scenario; this mode is not a substitute for release acceptance.
if(foundationAccountOnly){
 const {verifySyntheticFoundationAccountRaces}=await import('./telegram-foundation-account-synthetic-races.mjs');
 const claims=(sub,session_id)=>({sub,session_id,role:'authenticated',is_anonymous:false});
 // Only this fresh synthetic database uses the native-style claim adapter.
 // Restore its prior fixture implementation even if a concurrency check fails.
 sql("create or replace function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;");
 try{
  await verifySyntheticFoundationAccountRaces({container,claims:{candidate:claims(candidate,cs),employer:claims(employer,es)}});
 }finally{
  sql("create or replace function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;");
 }
 console.log('PASS focused synthetic Foundation account acceptance; managed provider and full communication acceptance remain separate');
 process.exit(0);
}

const session=(actor,sid,role)=>{
 const claims=JSON.stringify({sub:actor,session_id:sid,role:'authenticated',is_anonymous:false});
 return "begin;set local lock_timeout='12s';set local statement_timeout='15s';set local role "+(role==='admin'?'pkaa_communication_moderator':'pkaa_communication_participant')+";select set_config('fixture.actor','"+actor+"',true);select set_config('request.jwt.claims','"+claims+"',true);";
};
const lock=(sid,role)=>"select private.communication_lock_participant_session('"+sid+"','"+role+"');";
const thread=role=>"select id from private.communication_lock_application('"+app+"','"+role+"');select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pkaa-communication:"+app+"',0));";
const send=(request)=>"select private.record_application_message('"+app+"','"+request+"','Synthetic message')->>'status';";
const c=session(candidate,cs,'candidate'),e=session(employer,es,'employer'),a=session(admin,as,'admin');
const block="insert into public.application_message_blocks(application_id,blocker_id) values('"+app+"','"+employer+"');";
const unblock="delete from public.application_message_blocks where application_id='"+app+"' and blocker_id='"+employer+"';";
function connection(name){
 const child=spawn('docker',['exec','-i','-e','PGAPPNAME='+name,container,...args],{stdio:['pipe','pipe','pipe']});
 let out='',err='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);child.stdin.on('error',()=>{});
 const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve({code,out,err}));});
 return {child,done,output:()=>out,send:s=>child.stdin.write(s+'\n'),end:()=>child.stdin.end()};
}
async function until(check,label){for(let i=0;i<100;i++){if(check())return;await delay(80);}throw Error(label);}
async function race(firstSql,secondSql,expected){
 const first=connection('pkaa_comm_first'),second=connection('pkaa_comm_second');
 try{
  first.send(firstSql+"select 'FIRST_HELD';");await until(()=>first.output().includes('FIRST_HELD'),'First transaction did not reach barrier');
  second.send(secondSql+'commit;');second.end();
  await until(()=>sql("select count(*) from pg_stat_activity where application_name='pkaa_comm_second' and wait_event_type='Lock';")==='1','Second transaction did not wait');
  first.send('commit;');first.end();
  const x=await first.done,y=await second.done;assert.equal(x.code,0,x.err);assert.equal(y.code,0,y.err);
  if(expected)assert.ok(y.out.split('\n').includes(expected),'Unexpected second result');
  return x.out;
 }finally{first.child.kill();second.child.kill();}
}
assert.ok(sql(c+lock(cs,'candidate')+'commit;').endsWith('t'));
assert.ok(sql(a+"select private.communication_lock_moderator_session('"+as+"');commit;").endsWith('t'));
assert.throws(()=>sql(c+lock(es,'candidate')+'commit;'));
await race(c+lock(cs,'candidate')+thread('candidate')+send(req),c+lock(cs,'candidate')+thread('candidate')+send(req),'replayed');
assert.equal(sql("select count(*) from public.application_messages;"),'1');
assert.equal(sql("select count(*) from private.application_message_requests;"),'1');
console.log('PASS concurrent identical sends: one message and replay receipt');

const receipt=(sid,role,request)=>"select private.communication_message_receipt('"+sid+"','"+role+"','"+app+"','"+request+"');";
const recordedReceipt=JSON.parse(sql(c+receipt(cs,'candidate',req)+'commit;').split('\n').at(-1));
assert.deepEqual(Object.keys(recordedReceipt).sort(),['applicationId','deliveryConfirmed','messageId','readConfirmed','requestId','status'].sort());
assert.equal(recordedReceipt.status,'recorded');assert.equal(recordedReceipt.applicationId,app);assert.equal(recordedReceipt.requestId,req);
assert.equal(recordedReceipt.deliveryConfirmed,false);assert.equal(recordedReceipt.readConfirmed,false);
assert.equal(recordedReceipt.messageId,sql("select message_id from private.application_message_requests where request_id='"+req+"';"));
for(const result of [sql(c+receipt(cs,'candidate',req2)+'commit;'),sql(e+receipt(es,'employer',req)+'commit;')]){
 const unknown=JSON.parse(result.split('\n').at(-1));assert.equal(unknown.status,'unconfirmed');assert.equal(unknown.messageId,null);
}
assert.throws(()=>sql(c+receipt(es,'candidate',req)+'commit;'));
assert.throws(()=>sql(a+receipt(as,'admin',req)+'commit;'));
assert.equal(sql("select count(*) from public.application_messages;"),'1');
assert.equal(sql("select count(*) from private.application_message_requests;"),'1');
console.log('PASS scoped receipt reconciliation: confirmed record, unknown request, cross-sender denial, no new message');

await race(e+lock(es,'employer')+thread('employer')+block,c+lock(cs,'candidate')+thread('candidate')+send(req2),'denied');
assert.equal(sql("select count(*) from public.application_messages;"),'1');
sql(e+lock(es,'employer')+thread('employer')+unblock+'commit;');
await race(c+lock(cs,'candidate')+thread('candidate')+send(req3),e+lock(es,'employer')+thread('employer')+block);
assert.equal(sql("select count(*) from public.application_messages;"),'2');
assert.equal(sql("select count(*) from public.application_message_blocks;"),'1');
console.log('PASS block-before-send and send-before-block serialized by shared transaction lock');

// Exercise review-only proof routines with synthetic authenticated identities and the
// actual shared session guard. Privileged fixture driver, not a runtime capability.
{
 sql(['telegram-operation-digest','telegram-reauthentication-proofs','telegram-reauthentication-lifecycle'].map(n=>read('database/review/'+n+'.sql')).join('\n'));
 const proof=n=>id('8',n);
 // Compute the synthetic confirmed digest before switching into restricted
 // roles. The caller supplies a digest value, not access to a private helper.
 const fixtureDigest=sql("select private.telegram_operation_digest('"+candidate+"','"+cs+"','candidate','unlink');");
 assert.match(fixtureDigest,/^[0-9a-f]{64}$/);
 const digest="'"+fixtureDigest+"'";
 const fixtureEmployerDigest=sql("select private.telegram_operation_digest('"+employer+"','"+es+"','employer','unlink');");
 assert.match(fixtureEmployerDigest,/^[0-9a-f]{64}$/);
 const employerDigest="'"+fixtureEmployerDigest+"'";
 const context=(user,sid)=>"begin;set local lock_timeout='12s';set local statement_timeout='15s';select set_config('fixture.actor','"+user+"',true);select set_config('request.jwt.claims','"+JSON.stringify({sub:user,session_id:sid,role:'authenticated',is_anonymous:false})+"',true);";
 const owner=context(candidate,cs),foreign=context(employer,es);
 const consume=(n,sid=cs,participant='candidate',operation='unlink',hash=digest)=>"select private.telegram_consume_reauthentication_proof('"+proof(n)+"','"+sid+"','"+participant+"','"+operation+"',"+hash+");";
 const revoke=n=>"select private.telegram_revoke_reauthentication_proof('"+proof(n)+"','"+cs+"','candidate');";
 const outcome=(prefix,query,expected,finish='commit;')=>assert.equal(sql(prefix+query+finish).split('\n').at(-1),expected);
 for(let n=1;n<=5;n++){
  const issued=n===3?"statement_timestamp()-interval '10 minutes'":"statement_timestamp()-interval '10 seconds'";
  const expiry=n===3?"statement_timestamp()-interval '6 minutes'":"statement_timestamp()+interval '2 minutes'";
  sql("insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) values('"+proof(n)+"','"+candidate+"','"+cs+"','candidate','unlink',"+digest+","+issued+","+issued+","+expiry+");");
 }
 outcome(owner,consume(1,cs,'candidate','preferences'),'f');
 outcome(owner,consume(1,cs,'candidate','unlink',"repeat('b',64)"),'f');
 outcome(foreign,consume(1,es,'employer'),'f');
 assert.throws(()=>sql(owner+consume(1,es)+'commit;'));
 outcome(owner,consume(1),'t');outcome(owner,consume(1),'f');
 outcome(owner,revoke(1),'f');
 outcome(owner,revoke(2),'t');outcome(owner,revoke(2),'f');outcome(owner,consume(2),'f');
 outcome(owner,consume(3),'f');
 outcome(owner,consume(4),'t','rollback;');
 assert.equal(sql("select consumed_at is null from private.telegram_reauthentication_proofs where proof_id='"+proof(4)+"';"),'t');
 outcome(owner,consume(4),'t');
 const first=await race(owner+consume(5),owner+consume(5),'f');
 assert.ok(first.split('\n').includes('t'));
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where consumed_at is not null;"),'3');
 console.log('PASS Telegram proof consumption: identity and digest binding, expiry, revocation, rollback and concurrent single use with synthetic Auth');
 // Independently compile the alternative Foundation bridge and proof consumer
 // in a rolled-back fixture. Existing account capabilities remain unchanged.
 const bridgeSql=['telegram-foundation-participant-bridge','telegram-foundation-proof-consumption'].map(n=>read('database/review/'+n+'.sql')).join('\n');
 const bridgeRole='pkaa_fixture_tg_bridge_proof';
 sql(owner+bridgeSql+
 "create role "+bridgeRole+" nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;"+
 "grant usage on schema private to "+bridgeRole+";"+
 "grant execute on function private.telegram_foundation_participant(uuid,text) to "+bridgeRole+";"+
 "do $bridge_access$ begin if has_schema_privilege('"+bridgeRole+"','auth','USAGE') or has_any_column_privilege('"+bridgeRole+"','auth.users','SELECT,INSERT,UPDATE') or has_any_column_privilege('"+bridgeRole+"','auth.sessions','SELECT,INSERT,UPDATE') then raise exception 'Bridge caller has direct Auth access';end if;end $bridge_access$;"+
 "set local role "+bridgeRole+";"+
 "do $bridge_identity$ begin if private.telegram_foundation_participant('"+cs+"','candidate') is distinct from '"+candidate+"'::uuid then raise exception 'Exact participant rejected';end if;"+
 "if private.telegram_foundation_participant('"+es+"','candidate') is not null or private.telegram_foundation_participant('"+cs+"','admin') is not null then raise exception 'Foreign session or administrator accepted';end if;end $bridge_identity$;reset role;rollback;");
 assert.equal(sql("select to_regrole('"+bridgeRole+"') is null and to_regprocedure('private.telegram_foundation_participant(uuid,text)') is null and to_regprocedure('private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)') is null;"),'t');
 console.log('PASS alternative Foundation bridge compilation, restricted caller identity and disposable rollback');


 sql(['telegram-persistence','telegram-account-transactions','telegram-proof-bound-transactions'].map(n=>read('database/review/'+n+'.sql')).join('\n'));

 // Install the insert-only replay proposal only in a disposable transaction.
 const replayDdl=['telegram-foundation-participant-bridge','telegram-foundation-replay'].map(n=>read('database/review/'+n+'.sql')).join('\n');
 const replayOwner='pkaa_tg_replay_owner';
 const reserveReplay=(key,stamp="floor(extract(epoch from clock_timestamp()))::bigint",sid=cs,role='candidate')=>"private.telegram_reserve_replay_via_foundation('"+sid+"','"+role+"',"+key+","+stamp+")";
 const freshReplay="repeat('d',64)";
 sql(owner+replayDdl+
 "grant "+replayOwner+" to current_user with set true,inherit false;set local role "+replayOwner+";"+
 "do $replay$ begin "+
 "if "+reserveReplay("repeat('D',64)")+" is distinct from false or "+reserveReplay("repeat('e',64)","floor(extract(epoch from clock_timestamp()))::bigint-301")+" is distinct from false or "+reserveReplay("repeat('f',64)","floor(extract(epoch from clock_timestamp()))::bigint+31")+" is distinct from false then raise exception 'Invalid replay reservation admitted';end if;"+
 "if "+reserveReplay(freshReplay)+" is distinct from true or "+reserveReplay(freshReplay)+" is distinct from false then raise exception 'Replay reservation or duplicate denial failed';end if;"+
 "begin perform replay_key from private.telegram_identity_replays;raise exception 'Replay key disclosed';exception when insufficient_privilege then null;end;"+
 "end $replay$;reset role;"+
 "do $replay_state$ begin if (select count(*) from private.telegram_identity_replays)<>1 or not exists(select 1 from private.telegram_identity_replays where replay_key="+freshReplay+" and expires_at>clock_timestamp()) then raise exception 'Replay persistence mismatch';end if;end $replay_state$;rollback;");
 assert.equal(sql("select to_regrole('"+replayOwner+"') is null and to_regprocedure('private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint)') is null and not exists(select 1 from private.telegram_identity_replays);"),'t');
 console.log('PASS Foundation replay reservation: insert-only capability, invalid freshness, duplicate denial, no key visibility and disposable rollback');
 const epoch=Number(sql("select floor(extract(epoch from clock_timestamp()))::bigint;"));
 const linkArgs="70001,repeat('c',64),"+epoch;
 const scope="'"+candidate+"','"+cs+"','candidate',";
 const wrapperPrefix=n=>"'"+proof(n)+"','"+cs+"','candidate',";
 const issue=(n,operation,args='')=>sql("insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) values('"+proof(n)+"','"+candidate+"','"+cs+"','candidate','"+operation+"',private.telegram_operation_digest("+scope+"'"+operation+"'"+args+"),statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '2 minutes');");
 const link=(n,args=linkArgs)=>"select private.telegram_link_account_with_proof("+wrapperPrefix(n)+args+");";
 const prefs=(n,enabled,locale)=>"select private.telegram_set_preferences_with_proof("+wrapperPrefix(n)+enabled+",'"+locale+"');";
 const unlink=n=>"select private.telegram_unlink_account_with_proof('"+proof(n)+"','"+cs+"','candidate');";
 issue(6,'link',','+linkArgs);
 outcome(owner,link(6,"70002,repeat('c',64),"+epoch),'f');
 outcome(owner,link(6),'t','rollback;');
 assert.equal(sql("select count(*) from private.telegram_account_links;"),'0');
 assert.equal(sql("select count(*) from private.telegram_identity_replays;"),'0');
 assert.equal(sql("select consumed_at is null from private.telegram_reauthentication_proofs where proof_id='"+proof(6)+"';"),'t');
 outcome(owner,link(6),'t');outcome(owner,link(6),'f');
 assert.equal(sql("select telegram_user_id from private.telegram_account_links where user_id='"+candidate+"';"),'70001');
 assert.equal(sql("select enabled from private.telegram_notification_preferences where user_id='"+candidate+"';"),'f');
 issue(7,'preferences',",null,null,null,true,'km'");
 outcome(owner,prefs(7,true,'zh'),'f');
 outcome(owner,prefs(7,true,'km'),'t');outcome(owner,prefs(7,true,'km'),'f');
 assert.equal(sql("select locale from private.telegram_notification_preferences where user_id='"+candidate+"';"),'km');
 issue(8,'unlink');
 outcome(owner,unlink(8),'t');outcome(owner,unlink(8),'f');
 assert.equal(sql("select count(*) from private.telegram_account_links;"),'0');
 assert.equal(sql("select count(*) from private.telegram_notification_preferences;"),'0');
 assert.equal(sql("select count(*) from private.telegram_identity_replays;"),'1');
 // Competing verified accounts with distinct proofs/signatures cannot both claim one identity.
 const contestEpoch=Number(sql("select floor(extract(epoch from clock_timestamp()))::bigint;"));
 const contestId=73001, candidateKey='1'.repeat(64), employerKey='2'.repeat(64);
 const contestArgs=(key)=>contestId+",'"+key+"',"+contestEpoch;
 const contestProof=(n,user,sid,role,key)=>sql("insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) values('"+proof(n)+"','"+user+"','"+sid+"','"+role+"','link',private.telegram_operation_digest('"+user+"','"+sid+"','"+role+"','link',"+contestArgs(key)+"),statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '2 minutes');");
 const contestLink=(n,sid,role,key)=>"select private.telegram_link_account_with_proof('"+proof(n)+"','"+sid+"','"+role+"',"+contestArgs(key)+");";
 contestProof(180,candidate,cs,'candidate',candidateKey);contestProof(181,employer,es,'employer',employerKey);
 const associationRace=await race(owner+contestLink(180,cs,'candidate',candidateKey),foreign+contestLink(181,es,'employer',employerKey),'f');
 assert.ok(associationRace.split('\n').includes('t'));
 assert.equal(sql("select user_id from private.telegram_account_links where telegram_user_id="+contestId+";"),candidate);
 assert.equal(sql("select count(*) from private.telegram_notification_preferences where user_id='"+candidate+"' and not enabled and locale='en';"),'1');
 assert.equal(sql("select count(*) from private.telegram_notification_preferences where user_id='"+employer+"';"),'0');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id in ('"+proof(180)+"','"+proof(181)+"') and consumed_at is not null;"),'2');
 assert.equal(sql("select count(*) from private.telegram_identity_replays where replay_key in ('"+candidateKey+"','"+employerKey+"');"),'2');
 // Disposable fixture cleanup only; leave replay evidence intact.
 sql("delete from private.telegram_account_links where user_id='"+candidate+"' and telegram_user_id="+contestId+";");
 console.log('PASS concurrent cross-account Telegram association: one owner, both proofs consumed, consent isolated');
 for(const role of ['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator']){
  for(const signature of ['telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_account_with_proof(uuid,uuid,text)','telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text)']){
   assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
  }
 }
 console.log('PASS Telegram proof-bound mutations: exact arguments, link rollback, single-use preferences, unlink cascade and execution denial');

 sql(read('database/review/telegram-reauthentication-issuance.sql'));
 const event=n=>id('9',n), confirmation=n=>id('7',n);
 const seedIssuance=(n,expired=false)=>{
  const started=expired?"statement_timestamp()-interval '10 minutes'":"statement_timestamp()-interval '10 seconds'";
  const expires=expired?"statement_timestamp()-interval '6 minutes'":"statement_timestamp()+interval '1 minute'";
  sql("insert into private.telegram_provider_reauth_events(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at) values('"+event(n)+"','"+candidate+"','"+cs+"','candidate','unlink',"+digest+","+started+","+started+");insert into private.telegram_operation_confirmations(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at) values('"+confirmation(n)+"','"+candidate+"','"+cs+"','candidate','unlink',"+digest+","+started+","+expires+");");
 };
 const issueQuery=(n,e=n,c=n,hash=digest)=>"select private.telegram_issue_reauthentication_proof('"+proof(n)+"','"+cs+"','candidate','unlink',"+hash+",'"+event(e)+"','"+confirmation(c)+"')->>'status';";
 for(const n of [10,11,12,13,14,15])seedIssuance(n,n===12);
 outcome(owner,issueQuery(10,10,10,"repeat('d',64)"),'denied');
 outcome(owner,issueQuery(10,10,10),'issued','rollback;');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(10)+"';"),'0');
 assert.equal(sql("select consumed_at is null from private.telegram_provider_reauth_events where event_id='"+event(10)+"';"),'t');
 assert.equal(sql("select consumed_at is null from private.telegram_operation_confirmations where confirmation_id='"+confirmation(10)+"';"),'t');
 outcome(owner,issueQuery(10),'issued');
 assert.equal(sql("select p.expires_at=c.expires_at from private.telegram_reauthentication_proofs p cross join private.telegram_operation_confirmations c where p.proof_id='"+proof(10)+"' and c.confirmation_id='"+confirmation(10)+"';"),'t');
 outcome(owner,issueQuery(11,10,11),'denied');
 outcome(owner,issueQuery(11,11,10),'denied');
 outcome(owner,issueQuery(12),'denied');
 sql("update private.telegram_operation_confirmations set revoked_at=clock_timestamp() where confirmation_id='"+confirmation(13)+"';");
 outcome(owner,issueQuery(13),'denied');
 const issuanceRace=await race(owner+issueQuery(14),owner+issueQuery(15,14,14),'denied');
 assert.ok(issuanceRace.split('\n').includes('issued'));
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id in ('"+proof(14)+"','"+proof(15)+"');"),'1');
 for(const role of ['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator']){
  assert.equal(sql("select has_function_privilege('"+role+"','private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)','EXECUTE');"),'f');
 }
 console.log('PASS Telegram durable proof issuance: exact digest, expiry, revocation, atomic rollback, concurrent replay denial and execution restriction');

 // Install the inactive capability proposal only in this disposable fixture.
 // The equivalent proof-bound SQL is already installed above; do not apply
 // both copies of those function definitions.
 sql(['telegram-atomic-admission','telegram-notification-reservation','telegram-server-capabilities','telegram-account-capability'].map(n=>read('database/review/'+n+'.sql')).join('\n'));
 const accountOwner='pkaa_tg_account_owner';
 const callers=['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice'];
 const protectedFunctions=['telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_account_with_proof(uuid,uuid,text)','telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text)','telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)','telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)'];
 assert.equal(sql("select not(rolcanlogin or rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls) from pg_roles where rolname='"+accountOwner+"';"),'t');
 assert.equal(sql("select has_schema_privilege('"+accountOwner+"','private','CREATE');"),'f');
 for(const role of callers){
  assert.equal(sql("select pg_has_role('"+role+"','"+accountOwner+"','MEMBER') or pg_has_role('"+accountOwner+"','"+role+"','MEMBER');"),'f');
  for(const signature of protectedFunctions)assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const signature of [...protectedFunctions.slice(0,3),protectedFunctions.at(-1),'telegram_revoke_reauthentication_proof(uuid,uuid,text)','telegram_cleanup_reauthentication_proofs(integer)']){
  assert.equal(sql("select has_function_privilege('"+accountOwner+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const table of ['auth.users','auth.sessions','public.user_roles']){
  assert.equal(sql("select has_any_column_privilege('"+accountOwner+"','"+table+"','INSERT,UPDATE') or has_table_privilege('"+accountOwner+"','"+table+"','DELETE,TRUNCATE');"),'f');
 }
 for(const table of ['telegram_identity_replays','telegram_provider_reauth_events','telegram_operation_confirmations']){
  assert.equal(sql("select has_any_column_privilege('"+accountOwner+"','private."+table+"','SELECT');"),'f');
 }
 sql("insert into private.telegram_account_links(user_id,telegram_user_id) values('"+candidate+"',72001),('"+employer+"',72002);");
 sql("insert into private.telegram_notification_preferences(user_id) values('"+candidate+"'),('"+employer+"');");
 // Consent module acceptance is isolated from the base persistence schema.
 const consentDdl=read('database/review/telegram-notification-consent-timing.sql');
 const consentChecks="do $consent$ declare first_stamp timestamptz; renewed_stamp timestamptz; old_event timestamptz;begin "+
 "if exists(select 1 from private.telegram_notification_preferences where consent_since is not null) then raise exception 'Disabled preferences imply consent';end if;"+
 "update private.telegram_notification_preferences set enabled=true,consent_since='2000-01-01' where user_id='"+candidate+"';"+
 "select consent_since into first_stamp from private.telegram_notification_preferences where user_id='"+candidate+"';"+
 "if first_stamp is null or first_stamp<clock_timestamp()-interval '1 minute' then raise exception 'Forged opt-in timestamp accepted';end if;"+
 "update private.telegram_notification_preferences set locale='km',consent_since='2000-01-01' where user_id='"+candidate+"';"+
 "if (select consent_since from private.telegram_notification_preferences where user_id='"+candidate+"') is distinct from first_stamp then raise exception 'Locale edit changed consent interval';end if;"+
 "update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';"+
 "if (select consent_since from private.telegram_notification_preferences where user_id='"+candidate+"') is distinct from first_stamp then raise exception 'Repeated opt-in changed consent interval';end if;"+
 "old_event:=clock_timestamp();update private.telegram_notification_preferences set enabled=false,consent_since=first_stamp where user_id='"+candidate+"';"+
 "if exists(select 1 from private.telegram_notification_preferences where user_id='"+candidate+"' and consent_since is not null) then raise exception 'Revoked consent retained timestamp';end if;"+
 "perform pg_catalog.pg_sleep(0.01);update private.telegram_notification_preferences set enabled=true,consent_since=first_stamp where user_id='"+candidate+"';"+
 "select consent_since into renewed_stamp from private.telegram_notification_preferences where user_id='"+candidate+"';"+
 "if renewed_stamp is null or renewed_stamp<=old_event or renewed_stamp<=first_stamp then raise exception 'Renewed consent backdated';end if;"+
 "if exists(select 1 from private.telegram_notification_preferences where user_id='"+employer+"' and (enabled or consent_since is not null)) then raise exception 'Foreign consent mutated';end if;end $consent$;";
 sql(owner+consentDdl+"\n"+consentChecks+"rollback;");
 assert.equal(sql("select to_regprocedure('private.telegram_stamp_notification_consent()') is null and not exists(select 1 from information_schema.columns where table_schema='private' and table_name='telegram_notification_preferences' and column_name='consent_since');"),'t');
 // Existing opt-in without timestamp must fail migration, never infer consent.
 assert.throws(()=>sql(owner+"update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';"+consentDdl+"\nrollback;"),/Existing enabled preferences require reviewed consent migration/);
 assert.equal(sql("select count(*) from private.telegram_notification_preferences where enabled;"),'0');
 console.log('PASS Telegram notification consent interval: forged timestamp denial, locale and repeat stability, renewal cutoff, foreign isolation and rollback');

 // Recipient eligibility must be checked before a claim creates a receipt.
 const eligibilityEvent=id('a',195);
 const seedEligibility="update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind) values('"+eligibilityEvent+"','user','"+candidate+"','recruitment_status');";
 const eligibilityClaim="select private.telegram_claim_user_notification('"+eligibilityEvent+"')->>'status';";
 const eligibilityCases=[
  ["update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id='"+candidate+"';",'skipped'],
  ["update auth.users set is_anonymous=true where id='"+candidate+"';",'skipped'],
  ["insert into public.user_roles(user_id,role) values('"+candidate+"','employer');",'skipped'],
  ["insert into public.user_roles(user_id,role) values('"+candidate+"','admin');",'skipped'],
  ["delete from public.user_roles where user_id='"+candidate+"';",'skipped'],
  ["update private.telegram_notification_preferences set enabled=false where user_id='"+candidate+"';",'skipped'],
  ["update auth.users set banned_until=clock_timestamp()-interval '1 hour' where id='"+candidate+"';",'claimed'],
  ["",'claimed']
 ];
 for(const [patch,expected] of eligibilityCases){
  const result=sql(owner+seedEligibility+patch+eligibilityClaim+"select count(*) from private.telegram_delivery_receipts where event_id='"+eligibilityEvent+"';rollback;").split('\n');
  assert.deepEqual(result.slice(-2),[expected,expected==='claimed'?'1':'0']);
  assert.equal(sql("select count(*) from private.telegram_notification_queue where event_id='"+eligibilityEvent+"';"),'0');
  assert.equal(sql("select count(*) from private.telegram_delivery_receipts where event_id='"+eligibilityEvent+"';"),'0');
 }
 console.log('PASS Telegram notification eligibility: banned, anonymous, ambiguous and missing roles, opt-out and positive cases; fixture rollback confirmed');
 // Disposable Foundation source audit fixture; no real notifications are sent.
 const statusEvent=id('a',210),badStatusEvent=id('a',211),foreignStatusEvent=id('a',212);
 const sourceFixture=consentDdl+"\n"+"create table public.application_status_history(id uuid primary key,application_id uuid not null,changed_by uuid,old_status text,new_status text not null,created_at timestamptz not null);"+read('database/review/telegram-recruitment-status-admission.sql')+"\n"+
 "update public.applications set status='reviewing' where id='"+app+"';update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';"+
 "insert into public.application_status_history values('"+statusEvent+"','"+app+"','"+employer+"','submitted','reviewing',statement_timestamp()),('"+badStatusEvent+"','"+app+"','"+employer+"','reviewing','reviewing',statement_timestamp()),('"+foreignStatusEvent+"','"+app+"','"+candidate+"','submitted','reviewing',statement_timestamp());";
 const sourceTest="do $source$ begin "+
 "if private.telegram_admit_recruitment_status('"+badStatusEvent+"') or private.telegram_admit_recruitment_status('"+foreignStatusEvent+"') or private.telegram_admit_recruitment_status(gen_random_uuid()) then raise exception 'Untrusted source admitted';end if;"+
 "if private.telegram_admit_recruitment_status('"+statusEvent+"') is distinct from true then raise exception 'Authorized source denied';end if;"+
 "if private.telegram_admit_recruitment_status('"+statusEvent+"') then raise exception 'Duplicate source admitted';end if;"+
 "if not exists(select 1 from private.telegram_notification_queue where event_id='"+statusEvent+"' and bot_role='user' and user_id='"+candidate+"' and kind='recruitment_status') or (select count(*) from private.telegram_status_admissions)<>1 then raise exception 'Source queue ownership mismatch';end if;"+
 "delete from private.telegram_notification_queue where event_id='"+statusEvent+"';"+
 "if private.telegram_admit_recruitment_status('"+statusEvent+"') or exists(select 1 from private.telegram_notification_queue where event_id='"+statusEvent+"') then raise exception 'Deleted queue resurrected from replay';end if;"+
 "if not exists(select 1 from private.telegram_status_admissions where event_id='"+statusEvent+"') then raise exception 'Source replay evidence lost';end if;"+
 "end $source$;";
 sql(owner+sourceFixture+"insert into private.account_access_state(user_id,suspended) values('"+candidate+"',true);do $suspended_source$ begin if private.telegram_admit_recruitment_status('"+statusEvent+"') or exists(select 1 from private.telegram_notification_queue where event_id='"+statusEvent+"') or exists(select 1 from private.telegram_status_admissions where event_id='"+statusEvent+"') then raise exception 'Suspended candidate source admitted';end if;end $suspended_source$;rollback;");
 // Renewed consent cannot authorize an older source event, even if the queue is empty.
 sql(owner+sourceFixture+"update private.telegram_notification_preferences set enabled=false where user_id='"+candidate+"';select pg_catalog.pg_sleep(0.01);update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';do $late_consent$ begin if private.telegram_admit_recruitment_status('"+statusEvent+"') or exists(select 1 from private.telegram_status_admissions where event_id='"+statusEvent+"') or exists(select 1 from private.telegram_notification_queue where event_id='"+statusEvent+"') then raise exception 'Pre-consent event admitted';end if;end $late_consent$;rollback;");
 for(const sourcePatch of [
  "update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id='"+employer+"';",
  "update auth.users set is_anonymous=true where id='"+employer+"';",
  "insert into private.account_access_state(user_id,suspended) values('"+employer+"',true);",
  "update public.jobs set created_by='"+candidate+"' where id='"+job+"';"
 ]){
  sql(owner+sourceFixture+sourcePatch+"do $source_actor$ begin if private.telegram_admit_recruitment_status('"+statusEvent+"') or exists(select 1 from private.telegram_status_admissions) or exists(select 1 from private.telegram_notification_queue where event_id='"+statusEvent+"') then raise exception 'Ineligible originating employer admitted';end if;end $source_actor$;rollback;");
 }
 // A conflicting pre-existing queue row cannot consume the source replay marker.
 sql(owner+sourceFixture+"insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind) values('"+statusEvent+"','user','"+employer+"','vacancy_review');do $collision$ begin "+
 "begin perform private.telegram_admit_recruitment_status('"+statusEvent+"');raise exception 'Queue identity collision was not rejected';exception when unique_violation then null;end;"+
 "if exists(select 1 from private.telegram_status_admissions where event_id='"+statusEvent+"') or not exists(select 1 from private.telegram_notification_queue where event_id='"+statusEvent+"' and user_id='"+employer+"' and kind='vacancy_review') then raise exception 'Collision changed persisted state';end if;"+
 "delete from private.telegram_notification_queue where event_id='"+statusEvent+"' and bot_role='user';"+
 "if private.telegram_admit_recruitment_status('"+statusEvent+"') is distinct from true then raise exception 'Collision consumed source admission';end if;end $collision$;rollback;");
 sql(owner+sourceFixture+sourceTest+"rollback;");
 assert.equal(sql("select to_regclass('private.telegram_status_admissions') is null and to_regclass('public.application_status_history') is null and to_regprocedure('private.telegram_admit_recruitment_status(uuid)') is null;"),'t');
 console.log('PASS recruitment status source admission: derived recipient, rejected invalid audit, deduplication after queue removal and disposable rollback');
 // Synthetic source-document fixture, rolled back in full.
 const submissionEvent=id('a',220),replacementDocument=id('a',221);
 const submissionFixture=consentDdl+"\n"+"alter table public.jobs add column status text,add column expires_at timestamptz;"+
 "create table public.application_documents(id uuid primary key,application_id uuid not null,owner_id uuid not null,storage_path text not null,content_type text not null,created_at timestamptz not null);"+
 read('database/review/telegram-recruitment-submission-admission.sql')+"\n"+
 "update public.jobs set status='approved' where id='"+job+"';update public.applications set status='submitted' where id='"+app+"';"+
 "update private.telegram_notification_preferences set enabled=true where user_id='"+employer+"';"+
 "insert into public.application_documents values('"+submissionEvent+"','"+app+"','"+candidate+"','"+candidate+"/"+app+"/cv.pdf','application/pdf',statement_timestamp());";
 const submitSource="select private.telegram_admit_recruitment_submission('"+submissionEvent+"');";
 const submissionCases=[
  ["insert into private.account_access_state(user_id,suspended) values('"+candidate+"',true);",'f'],
  ["update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id='"+candidate+"';",'f'],
  ["update auth.users set is_anonymous=true where id='"+candidate+"';",'f'],
  ["update private.telegram_notification_preferences set enabled=false where user_id='"+employer+"';select pg_catalog.pg_sleep(0.01);update private.telegram_notification_preferences set enabled=true where user_id='"+employer+"';",'f'],
  ["insert into private.account_access_state(user_id,suspended) values('"+employer+"',true);",'f'],
  ["update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id='"+employer+"';",'f'],
  ["update auth.users set is_anonymous=true where id='"+employer+"';",'f'],
  ["update public.application_documents set owner_id='"+employer+"';",'f'],
  ["update public.application_documents set storage_path='wrong-path';",'f'],
  ["update public.application_documents set content_type='text/plain';",'f'],
  ["update public.jobs set status='pending';",'f'],
  ["update public.companies set verification_status='unverified';",'f'],
  ["update public.applications set status='draft';",'f'],
  ["update private.telegram_notification_preferences set enabled=false where user_id='"+employer+"';",'f'],
  ["",'t']
 ];
 for(const [patch,expected] of submissionCases){
  const result=sql(owner+submissionFixture+patch+submitSource+"select count(*) from private.telegram_notification_queue where event_id='"+submissionEvent+"' and user_id='"+employer+"' and kind='recruitment_submission';select count(*) from private.telegram_submission_admissions;rollback;").split('\n');
  assert.deepEqual(result.slice(-3),[expected,expected==='t'?'1':'0',expected==='t'?'1':'0']);
 }
 const submissionReplay="do $submission$ begin "+
 "if private.telegram_admit_recruitment_submission('"+submissionEvent+"') is distinct from true then raise exception 'Valid submission denied';end if;"+
 "delete from private.telegram_notification_queue where event_id='"+submissionEvent+"';"+
 "update public.application_documents set id='"+replacementDocument+"' where id='"+submissionEvent+"';"+
 "if private.telegram_admit_recruitment_submission('"+replacementDocument+"') then raise exception 'Replacement document replay admitted';end if;"+
 "if (select count(*) from private.telegram_submission_admissions)<>1 then raise exception 'Submission evidence mismatch';end if;end $submission$;";
 sql(owner+submissionFixture+"insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind) values('"+submissionEvent+"','user','"+candidate+"','recruitment_status');do $collision$ begin "+
 "begin perform private.telegram_admit_recruitment_submission('"+submissionEvent+"');raise exception 'Submission queue identity collision was not rejected';exception when unique_violation then null;end;"+
 "if exists(select 1 from private.telegram_submission_admissions where application_id='"+app+"') or not exists(select 1 from private.telegram_notification_queue where event_id='"+submissionEvent+"' and user_id='"+candidate+"' and kind='recruitment_status') then raise exception 'Submission collision changed persisted state';end if;"+
 "delete from private.telegram_notification_queue where event_id='"+submissionEvent+"' and bot_role='user';"+
 "if private.telegram_admit_recruitment_submission('"+submissionEvent+"') is distinct from true then raise exception 'Collision consumed submission admission';end if;end $collision$;rollback;");
 sql(owner+submissionFixture+submissionReplay+"rollback;");
 assert.equal(sql("select to_regclass('private.telegram_submission_admissions') is null and to_regclass('public.application_documents') is null and to_regprocedure('private.telegram_admit_recruitment_submission(uuid)') is null;"),'t');
 console.log('PASS recruitment submission source admission: document association, employer ownership, consent, replacement replay and rollback');
 // Candidate acknowledgment is independent of the employer's notification consent.
 const acknowledge="select private.telegram_admit_candidate_submission('"+submissionEvent+"');";
 // Positive candidate cases use a source document created after explicit opt-in.
 const candidateConsent="update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';update public.application_documents set created_at=clock_timestamp();";
 for(const [patch,expected] of [
  ["",'f'],
  ["select pg_catalog.pg_sleep(0.01);update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';",'f'],
  [candidateConsent+"update private.telegram_notification_preferences set enabled=false where user_id='"+employer+"';",'t'],
  [candidateConsent+"update private.telegram_notification_preferences set enabled=false where user_id='"+candidate+"';select pg_catalog.pg_sleep(0.01);update private.telegram_notification_preferences set enabled=true where user_id='"+candidate+"';",'f'],
  [candidateConsent+"insert into private.account_access_state(user_id,suspended) values('"+employer+"',true);",'f'],
  [candidateConsent+"update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id='"+employer+"';",'f'],
  [candidateConsent+"update auth.users set is_anonymous=true where id='"+employer+"';",'f'],
  [candidateConsent+"update public.application_documents set owner_id='"+employer+"';",'f'],
  [candidateConsent+"update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id='"+candidate+"';",'f'],
  [candidateConsent+"insert into private.account_access_state(user_id,suspended) values('"+candidate+"',true);",'f'],
  [candidateConsent+"update public.applications set status='draft';",'f']
 ]){
  const result=sql(owner+submissionFixture+patch+acknowledge+"select count(*) from private.telegram_notification_queue where user_id='"+candidate+"' and kind='candidate_submission';select count(*) from private.telegram_candidate_submission_admissions;rollback;").split('\n');
  assert.deepEqual(result.slice(-3),[expected,expected==='t'?'1':'0',expected==='t'?'1':'0']);
 }
 const bothRecipients="do $ack$ begin "+
 "if private.telegram_admit_recruitment_submission('"+submissionEvent+"') is distinct from true or private.telegram_admit_candidate_submission('"+submissionEvent+"') is distinct from true then raise exception 'Independent recipient admission failed';end if;"+
 "if (select count(*) from private.telegram_notification_queue where kind in ('recruitment_submission','candidate_submission'))<>2 or not exists(select 1 from private.telegram_notification_queue where user_id='"+employer+"' and kind='recruitment_submission' and event_id='"+submissionEvent+"') or not exists(select 1 from private.telegram_notification_queue where user_id='"+candidate+"' and kind='candidate_submission' and event_id<>'"+submissionEvent+"') then raise exception 'Recipient isolation failed';end if;"+
 "delete from private.telegram_notification_queue where user_id='"+candidate+"' and kind='candidate_submission';"+
 "update public.application_documents set id='"+replacementDocument+"' where id='"+submissionEvent+"';"+
 "if private.telegram_admit_candidate_submission('"+replacementDocument+"') or private.telegram_admit_recruitment_submission('"+replacementDocument+"') then raise exception 'Replacement replay admitted';end if;"+
 "if (select count(*) from private.telegram_candidate_submission_admissions)<>1 or (select count(*) from private.telegram_submission_admissions)<>1 then raise exception 'Admission evidence mismatch';end if;end $ack$;";
 sql(owner+submissionFixture+candidateConsent+bothRecipients+"rollback;");
 assert.equal(sql("select to_regclass('private.telegram_candidate_submission_admissions') is null and to_regprocedure('private.telegram_admit_candidate_submission(uuid)') is null;"),'t');
 console.log('PASS candidate acknowledgment: independent consent, separate recipient queue, replay denial and rollback');
 // Review-only vacancy audit source fixture; no production worker or trigger.
 const vacancyEvent=id('a',230);
 const vacancyFixture=consentDdl+"\n"+"alter table public.jobs add column status text,add column expires_at timestamptz;"+
 "create table public.job_review_events(id uuid primary key,job_id uuid not null,reviewer_id uuid,action text not null,created_at timestamptz not null);"+
 "create table public.audit_evidence_register(source text not null,event_id uuid not null,action text not null,event_at timestamptz not null,captured_at timestamptz not null default statement_timestamp(),primary key(source,event_id));"+
 read('database/review/telegram-vacancy-event-admission.sql')+"\n"+
 "update public.jobs set status='approved' where id='"+job+"';update private.telegram_notification_preferences set enabled=true where user_id='"+employer+"';"+
 "insert into public.job_review_events values('"+vacancyEvent+"','"+job+"','"+admin+"','approved',statement_timestamp());"+
 "insert into public.audit_evidence_register(source,event_id,action,event_at) select 'vacancy',id,action,created_at from public.job_review_events;";
 const vacancyAdmit="select private.telegram_admit_vacancy_event('"+vacancyEvent+"');";
 const renewedVacancyConsent="update private.telegram_notification_preferences set enabled=false where user_id='"+employer+"';select pg_catalog.pg_sleep(0.01);update private.telegram_notification_preferences set enabled=true where user_id='"+employer+"';";
 const expiration="update public.jobs set status='expired',expires_at=statement_timestamp()-interval '1 hour';update public.job_review_events set action='expired',reviewer_id=null;update public.audit_evidence_register set action='expired' where source='vacancy';";
 for(const [patch,expected,kind] of [
  ["",'t','vacancy_review'],
  ["update public.jobs set status='rejected';update public.job_review_events set action='rejected';update public.audit_evidence_register set action='rejected';",'t','vacancy_review'],
  ["delete from public.audit_evidence_register;",'f','vacancy_review'],
  ["update public.audit_evidence_register set source='company_review';",'f','vacancy_review'],
  ["update public.audit_evidence_register set action='rejected';",'f','vacancy_review'],
  ["update public.audit_evidence_register set event_at=event_at-interval '1 second';",'f','vacancy_review'],
  ["update public.audit_evidence_register set event_id=gen_random_uuid();",'f','vacancy_review'],
  ["update public.jobs set status='pending';",'f','vacancy_review'],
  ["update public.job_review_events set reviewer_id='"+employer+"';",'f','vacancy_review'],
  ["update public.job_review_events set reviewer_id=null;",'f','vacancy_review'],
  ["insert into private.account_access_state(user_id,suspended) values('"+admin+"',true);",'f','vacancy_review'],
  ["update auth.users set is_anonymous=true where id='"+admin+"';",'f','vacancy_review'],
  ["update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id='"+admin+"';",'f','vacancy_review'],
  ["update private.telegram_notification_preferences set enabled=false where user_id='"+employer+"';",'f','vacancy_review'],
  ["insert into private.account_access_state(user_id,suspended) values('"+employer+"',true);",'f','vacancy_review'],
  [expiration+"insert into private.account_access_state(user_id,suspended) values('"+employer+"',true);",'f','vacancy_expiry'],
  [renewedVacancyConsent,'f','vacancy_review'],
  ["update public.jobs set status='rejected';update public.job_review_events set action='rejected';update public.audit_evidence_register set action='rejected';"+renewedVacancyConsent,'f','vacancy_review'],
  [expiration+"delete from public.audit_evidence_register;",'f','vacancy_expiry'],
  [expiration+"update public.audit_evidence_register set action='approved';",'f','vacancy_expiry'],
  [expiration+renewedVacancyConsent,'f','vacancy_expiry'],
  [expiration,'t','vacancy_expiry'],
  [expiration+"update public.jobs set expires_at=statement_timestamp()+interval '1 hour';",'f','vacancy_expiry'],
  [expiration+"update public.job_review_events set reviewer_id='"+admin+"';",'f','vacancy_expiry']
 ]){
  const result=sql(owner+vacancyFixture+patch+vacancyAdmit+"select count(*) from private.telegram_notification_queue where event_id='"+vacancyEvent+"' and user_id='"+employer+"' and kind='"+kind+"';select count(*) from private.telegram_vacancy_admissions where event_id='"+vacancyEvent+"';rollback;").split('\n');
  const count=expected==='t'?'1':'0';
  assert.deepEqual(result.slice(-3),[expected,count,count]);
 }
 sql(owner+vacancyFixture+"do $vacancy$ begin "+
 "if private.telegram_admit_vacancy_event('"+vacancyEvent+"') is distinct from true then raise exception 'Valid vacancy event denied';end if;"+
 "delete from private.telegram_notification_queue where event_id='"+vacancyEvent+"';"+
 "if private.telegram_admit_vacancy_event('"+vacancyEvent+"') or (select count(*) from private.telegram_vacancy_admissions)<>1 then raise exception 'Vacancy replay protection failed';end if;end $vacancy$;rollback;");
 assert.equal(sql("select to_regclass('private.telegram_vacancy_admissions') is null and to_regclass('public.job_review_events') is null and to_regclass('public.audit_evidence_register') is null and to_regprocedure('private.telegram_admit_vacancy_event(uuid)') is null;"),'t');
 console.log('PASS vacancy notice source admission: review authority, expiration eligibility, consent, replay and rollback');

 // Install the actual restricted wrappers with each independent source fixture.
 // All DDL, role changes and simulated ownership transfers roll back together.
 const sourceDeliveryDdl=['telegram-founder-notification-capability','telegram-user-notification-capability',
  'telegram-notification-delivery-authorization','telegram-notification-source-delivery']
  .map(n=>read('database/review/'+n+'.sql')).join('\n');
 for(const [fixture,admit,event,kind,ledger,chat,removeEvidence] of [
  [submissionFixture+candidateConsent+"update private.telegram_notification_preferences set enabled=false where user_id='"+employer+"';",acknowledge,null,'candidate_submission','telegram_candidate_submission_admissions',72001,"update public.application_documents set id='"+replacementDocument+"';"],
  [submissionFixture,submitSource,submissionEvent,'recruitment_submission','telegram_submission_admissions',72002,'delete from public.application_documents;'],
  [sourceFixture,"select private.telegram_admit_recruitment_status('"+statusEvent+"');",statusEvent,'recruitment_status','telegram_status_admissions',72001,'delete from public.application_status_history;'],
  [vacancyFixture,vacancyAdmit,vacancyEvent,'vacancy_review','telegram_vacancy_admissions',72002,'delete from public.audit_evidence_register;'],
  [vacancyFixture+expiration,vacancyAdmit,vacancyEvent,'vacancy_expiry','telegram_vacancy_admissions',72002,'delete from public.audit_evidence_register;']
 ]){
  const claim="private.telegram_user_notice_claim(source_event)";
  const authorize="private.telegram_user_notice_authorize(reserved,source_event,"+chat+",'"+kind+"','en')";
  const transfer="update public.companies set owner_id='"+admin+"' where id='"+company+"';";
  const checkDelivery=`
   do $delivery$ declare reserved uuid; result jsonb; source_event uuid; begin
    select event_id into strict source_event from private.${ledger};
    if ${event===null?"source_event='"+submissionEvent+"'":"source_event<>'"+event+"'"} then raise exception 'Source event mismatch'; end if;
    if not exists(select 1 from private.${ledger} where event_id=source_event and not delivery_authorized)
     then raise exception 'Missing source admission'; end if;
    ${transfer}
    if ${claim}->>'status' is distinct from 'skipped' then raise exception 'Stale owner claimed event'; end if;
    update public.companies set owner_id='${employer}' where id='${company}';
    result:=${claim};
    if result->>'status' is distinct from 'claimed' or result->>'kind' is distinct from '${kind}'
     then raise exception 'Valid source claim failed'; end if;
    reserved:=(result->>'receiptId')::uuid;
    if ${claim}->>'status' is distinct from 'skipped' then raise exception 'Duplicate reservation'; end if;
    ${transfer}
    if ${authorize}->>'status' is distinct from 'uncertain' then raise exception 'Transferred ownership accepted'; end if;
    update public.companies set owner_id='${employer}' where id='${company}';
    begin
     ${removeEvidence}
     if ${authorize}->>'status' is distinct from 'uncertain' then raise exception 'Missing evidence accepted'; end if;
     raise exception 'Restore fixture' using errcode='PZ021';
    exception when sqlstate 'PZ021' then null; end;
    if not exists(select 1 from private.telegram_delivery_receipts where receipt_id=reserved and authorized_at is null)
     or not exists(select 1 from private.${ledger} where event_id=source_event and not delivery_authorized)
     then raise exception 'Denied write changed source state'; end if;
    if ${authorize}->>'status' is distinct from 'authorized' then raise exception 'Valid source authorization failed'; end if;
    if ${authorize}->>'status' is distinct from 'uncertain' then raise exception 'Repeated authorization'; end if;
    if not exists(select 1 from private.${ledger} where event_id=source_event and delivery_authorized)
     then raise exception 'One-use evidence missing'; end if;
    delete from private.telegram_delivery_receipts where receipt_id=reserved;
    if ${claim}->>'status' is distinct from 'skipped' or exists(select 1 from private.telegram_delivery_receipts where event_id=source_event)
     then raise exception 'Receipt removal reopened source'; end if;
   end $delivery$;`;
  sql(owner+fixture+'\n'+sourceDeliveryDdl+'\n'+admit+checkDelivery+'rollback;');
  assert.equal(sql("select to_regprocedure('private.telegram_check_notice_source()') is null and to_regrole('pkaa_tg_user_notice_owner') is null and to_regrole('pkaa_tg_founder_notice_owner') is null;"),'t');
  console.log('PASS Telegram source delivery: '+kind+' ownership, evidence, single authorization, receipt replay and rollback');
 }

 // Seed disposable claimed receipts to isolate the durable completion transition.
 const deliveryEvent=id('a',190),userReceipt=id('a',191),founderReceipt=id('a',192);
 sql("insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind) values('"+deliveryEvent+"','user','"+candidate+"','recruitment_status'),('"+deliveryEvent+"','founder',null,'ci_result');insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id) values('"+userReceipt+"','user','"+deliveryEvent+"'),('"+founderReceipt+"','founder','"+deliveryEvent+"');");
 const completeDelivery=(role,receipt,state)=>"select private.telegram_complete_delivery('"+role+"','"+receipt+"','"+state+"');";
 outcome(owner,completeDelivery('founder',userReceipt,'delivered'),'f');
 outcome(owner,completeDelivery('user',founderReceipt,'delivered'),'f');
 outcome(owner,completeDelivery('user',userReceipt,'claimed'),'f');
 assert.equal(sql("select count(*) from private.telegram_delivery_receipts where event_id='"+deliveryEvent+"' and outcome='claimed';"),'2');
 const terminalRace=await race(owner+completeDelivery('user',userReceipt,'uncertain'),owner+completeDelivery('user',userReceipt,'delivered'),'f');
 assert.ok(terminalRace.split('\n').includes('t'));
 outcome(owner,completeDelivery('user',userReceipt,'not_sent'),'f');
 assert.equal(sql("select outcome from private.telegram_delivery_receipts where receipt_id='"+userReceipt+"';"),'uncertain');
 outcome(owner,completeDelivery('founder',founderReceipt,'delivered'),'t','rollback;');
 assert.equal(sql("select outcome from private.telegram_delivery_receipts where receipt_id='"+founderReceipt+"';"),'claimed');
 outcome(owner,completeDelivery('founder',founderReceipt,'not_sent'),'t');
 outcome(owner,completeDelivery('founder',founderReceipt,'delivered'),'f');
 assert.equal(sql("select outcome from private.telegram_delivery_receipts where receipt_id='"+founderReceipt+"';"),'not_sent');
 assert.equal(sql("select count(*) from private.telegram_delivery_receipts where event_id='"+deliveryEvent+"';"),'2');
 sql("delete from private.telegram_notification_queue where event_id='"+deliveryEvent+"';");
 console.log('PASS Telegram durable delivery completion: cross-bot denial, competing terminal outcomes, rollback and no reopening');
 // Install closed completion wrappers in this disposable fixture only.
 sql(read('database/review/telegram-notification-completion-capability.sql'));
 sql("insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind) values('"+deliveryEvent+"','user','"+candidate+"','recruitment_status'),('"+deliveryEvent+"','founder',null,'ci_result');insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id) values('"+userReceipt+"','user','"+deliveryEvent+"'),('"+founderReceipt+"','founder','"+deliveryEvent+"');");
 const completionOwner=role=>'pkaa_tg_'+role+'_completion_owner';
 const completionWrapper=role=>'telegram_'+role+'_complete_delivery';
 const completeScoped=(role,receipt,state)=>"select private."+completionWrapper(role)+"('"+receipt+"','"+state+"');";
 for(const role of ['user','founder']){
  const other=role==='user'?'founder':'user',receipt=role==='user'?userReceipt:founderReceipt,foreignReceipt=role==='user'?founderReceipt:userReceipt,own=completionOwner(role);
  for(const caller of [...callers,accountOwner,completionOwner(other)]){
   assert.equal(sql("select has_function_privilege('"+caller+"','private."+completionWrapper(role)+"(uuid,text)','EXECUTE');"),'f');
  }
  assert.equal(sql("select exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid='private."+completionWrapper(role)+"(uuid,text)'::regprocedure and p.prosecdef and r.rolname='"+own+"' and p.proconfig @> array['search_path=\"\"']);"),'t');
  const scoped=owner+"set local role "+own+";";
  outcome(scoped,"select count(receipt_id) from private.telegram_delivery_receipts where receipt_id='"+foreignReceipt+"';",'0');
  outcome(scoped,completeDelivery(other,foreignReceipt,'delivered'),'f');
  outcome(owner,completeScoped(role,foreignReceipt,'delivered'),'f');
  outcome(owner,completeScoped(role,receipt,'uncertain'),'t','rollback;');
  assert.equal(sql("select outcome from private.telegram_delivery_receipts where receipt_id='"+receipt+"';"),'claimed');
  outcome(owner,completeScoped(role,receipt,'uncertain'),'t');
  outcome(owner,completeScoped(role,receipt,'delivered'),'f');
  assert.equal(sql("select outcome from private.telegram_delivery_receipts where receipt_id='"+receipt+"';"),'uncertain');
 }
 sql("delete from private.telegram_notification_queue where event_id='"+deliveryEvent+"';");
 console.log('PASS closed role-bound Telegram completion wrappers: forced RLS isolation, rollback, terminal transitions and no caller grants');


 const restricted=(user,sid)=>context(user,sid)+"set local role "+accountOwner+";";
 for(const [user,sid,otherUser] of [[candidate,cs,employer],[employer,es,candidate]]){
  const scoped=restricted(user,sid);
  outcome(scoped,"select count(*) from private.telegram_account_links where user_id='"+user+"';",'1');
  outcome(scoped,"select count(*) from private.telegram_account_links where user_id='"+otherUser+"';",'0');
  outcome(scoped,"select count(*) from private.telegram_notification_preferences;",'1');
  outcome(scoped,"with changed as (update private.telegram_notification_preferences set enabled=true where user_id='"+otherUser+"' returning user_id) select count(*) from changed;",'0');
  assert.throws(()=>sql(scoped+"select replay_key from private.telegram_identity_replays;commit;"));
  assert.throws(()=>sql(scoped+"select event_id from private.telegram_provider_reauth_events;commit;"));
 }
 // The earlier association race deliberately retains both consumed proofs.
 // Verify isolation, not a globally empty employer history.
 outcome(restricted(employer,es),"select count(*) from private.telegram_reauthentication_proofs where user_id='"+candidate+"';",'0');
 outcome(restricted(employer,es),"select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(181)+"' and user_id='"+employer+"' and session_id='"+es+"' and consumed_at is not null;",'1');
 outcome(restricted(employer,es),"select count(*) from private.telegram_reauthentication_proofs where user_id<>'"+employer+"' or session_id<>'"+es+"';",'0');
 outcome(restricted(candidate,cs),"select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(181)+"';",'0');
 outcome(restricted(candidate,cs),"select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(180)+"' and user_id='"+candidate+"' and session_id='"+cs+"' and consumed_at is not null;",'1');
 outcome(restricted(candidate,cs),"select count(*) from private.telegram_reauthentication_proofs where user_id<>'"+candidate+"' or session_id<>'"+cs+"';",'0');
 // A scoped account owner must not be able to alter another actor's retained proof.
 outcome(restricted(candidate,cs),"with changed as (update private.telegram_reauthentication_proofs set consumed_at=statement_timestamp() where proof_id='"+proof(181)+"' returning proof_id) select count(*) from changed;",'0','rollback;');
 outcome(restricted(employer,es),"with changed as (update private.telegram_reauthentication_proofs set consumed_at=statement_timestamp() where proof_id='"+proof(180)+"' returning proof_id) select count(*) from changed;",'0','rollback;');
 assert.equal(sql("select count(*) from private.telegram_notification_preferences where enabled;"),'0');
 sql("delete from private.telegram_account_links where user_id in ('"+candidate+"','"+employer+"');");
 console.log('PASS Telegram restricted account owner: no caller execution, no Foundation writes, no issuance, and cross-account forced RLS isolation in synthetic fixture');

 // The issuer owner and caller remain separate. Exercise only the isolated owner
 // using the fixture superuser's transaction-local SET ROLE.
 sql(read('database/review/telegram-proof-issuer-capability.sql'));
 const issuerOwner='pkaa_tg_proof_issuer_owner',issuerCaller='pkaa_telegram_proof_issuer';
 const issueSignature='telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)';
 for(const role of [...callers,accountOwner,issuerCaller]){
  assert.equal(sql("select has_function_privilege('"+role+"','private."+issueSignature+"','EXECUTE');"),'f');
  assert.equal(sql("select pg_has_role('"+role+"','"+issuerOwner+"','MEMBER') or pg_has_role('"+issuerOwner+"','"+role+"','MEMBER');"),'f');
 }
 for(const signature of protectedFunctions.filter(s=>s!==issueSignature)){
  assert.equal(sql("select has_function_privilege('"+issuerOwner+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const table of ['telegram_provider_reauth_events','telegram_operation_confirmations']){
  assert.equal(sql("select has_any_column_privilege('"+issuerOwner+"','private."+table+"','INSERT') or has_table_privilege('"+issuerOwner+"','private."+table+"','DELETE,TRUNCATE') or has_column_privilege('"+issuerOwner+"','private."+table+"','revoked_at','UPDATE');"),'f');
 }
 for(const table of ['auth.users','auth.sessions','public.user_roles']){
  assert.equal(sql("select has_any_column_privilege('"+issuerOwner+"','"+table+"','INSERT,UPDATE') or has_table_privilege('"+issuerOwner+"','"+table+"','DELETE,TRUNCATE');"),'f');
 }
 const issuerContext=(user,sid)=>context(user,sid)+"set local role "+issuerOwner+";";
 outcome(issuerContext(employer,es),"select count(*) from private.telegram_provider_reauth_events;",'0');
 outcome(issuerContext(employer,es),"select count(*) from private.telegram_operation_confirmations;",'0');
 assert.throws(()=>sql(issuerContext(candidate,cs)+"select user_id from private.telegram_account_links;commit;"));
 assert.throws(()=>sql(issuerContext(candidate,cs)+"select proof_id from private.telegram_reauthentication_proofs;commit;"));
 seedIssuance(90);
 // The isolated issuer must neither consume foreign evidence nor lose evidence on rollback.
 for(const [table,key,value] of [['telegram_provider_reauth_events','event_id',event(90)],['telegram_operation_confirmations','confirmation_id',confirmation(90)]]){
  outcome(issuerContext(employer,es),"with changed as (update private."+table+" set consumed_at=clock_timestamp() where "+key+"='"+value+"' returning "+key+") select count(*) from changed;",'0');
  assert.equal(sql("select consumed_at is null and revoked_at is null from private."+table+" where "+key+"='"+value+"';"),'t');
 }
 outcome(issuerContext(candidate,cs),issueQuery(90),'issued','rollback;');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(90)+"';"),'0');
 assert.equal(sql("select consumed_at is null from private.telegram_provider_reauth_events where event_id='"+event(90)+"';"),'t');
 assert.equal(sql("select consumed_at is null from private.telegram_operation_confirmations where confirmation_id='"+confirmation(90)+"';"),'t');
 outcome(issuerContext(candidate,cs),issueQuery(90),'issued');
 assert.equal(sql("select consumed_at is not null from private.telegram_provider_reauth_events where event_id='"+event(90)+"';"),'t');
 assert.equal(sql("select consumed_at is not null from private.telegram_operation_confirmations where confirmation_id='"+confirmation(90)+"';"),'t');
 outcome(issuerContext(candidate,cs),issueQuery(91,90,90),'denied');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(90)+"';"),'1');
 seedIssuance(92);
 assert.throws(()=>sql(issuerContext(candidate,cs)+issueQuery(90,92,92)+'commit;'));
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(90)+"';"),'1');
 assert.equal(sql("select consumed_at is null and revoked_at is null from private.telegram_provider_reauth_events where event_id='"+event(92)+"';"),'t');
 assert.equal(sql("select consumed_at is null and revoked_at is null from private.telegram_operation_confirmations where confirmation_id='"+confirmation(92)+"';"),'t');
 outcome(issuerContext(candidate,cs),issueQuery(92),'issued');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(92)+"';"),'1');
 console.log('PASS restricted issuer proof collision rolls back without consuming unused evidence and permits fresh proof ID');
 // A consumed record must be immutable even for the scoped issuer owner.
 for(const [table,key,value] of [['telegram_provider_reauth_events','event_id',event(92)],['telegram_operation_confirmations','confirmation_id',confirmation(92)]]){
  const before=sql("select consumed_at::text from private."+table+" where "+key+"='"+value+"';");
  assert.ok(before);
  for(const replacement of ['null','clock_timestamp()']){
   outcome(issuerContext(candidate,cs),"with changed as (update private."+table+" set consumed_at="+replacement+" where "+key+"='"+value+"' returning "+key+") select count(*) from changed;",'0');
  }
  assert.equal(sql("select consumed_at::text from private."+table+" where "+key+"='"+value+"';"),before);
  outcome(issuerContext(employer,es),"select count(*) from private."+table+" where "+key+"='"+value+"';",'0');
 }
 console.log('PASS restricted issuer terminal evidence is immutable and invisible to foreign sessions');
 console.log('PASS Telegram restricted proof issuer owner: scoped evidence, atomic issuance, rollback, replay denial and caller isolation');

 // Install the owner-bound wrapper without granting runtime execution.
 sql(read('database/review/telegram-proof-issuer-wrapper.sql'));
 const wrapperSignature='telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)';
 for(const role of [...callers,accountOwner,issuerCaller]){
  assert.equal(sql("select has_function_privilege('"+role+"','private."+wrapperSignature+"','EXECUTE');"),'f');
 }
 const wrapperQuery=(n,e=n,c=n)=>issueQuery(n,e,c).replace('telegram_issue_reauthentication_proof','telegram_issue_account_proof');
 seedIssuance(94);
 assert.throws(()=>sql(context(candidate,cs)+"set local role "+issuerCaller+";"+wrapperQuery(94)+'commit;'));
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(94)+"';"),'0');
 assert.equal(sql("select consumed_at is null from private.telegram_provider_reauth_events where event_id='"+event(94)+"';"),'t');
 // Only the disposable superuser driver invokes the ungranted wrapper here;
 // its SECURITY DEFINER execution still uses the restricted non-bypass owner.
 outcome(owner,wrapperQuery(94),'issued','rollback;');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(94)+"';"),'0');
 assert.equal(sql("select consumed_at is null from private.telegram_operation_confirmations where confirmation_id='"+confirmation(94)+"';"),'t');
 outcome(owner,wrapperQuery(94),'issued');
 outcome(owner,wrapperQuery(95,94,94),'denied');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(94)+"';"),'1');
 console.log('PASS Telegram ungranted issuer wrapper: restricted ownership, caller denial, atomic rollback and replay protection');

 sql(read('database/review/telegram-provider-evidence-writer.sql'));
 const writerSignature='telegram_record_provider_reauthentication(uuid,uuid,text,text,text,timestamptz)';
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller]){
  assert.equal(sql("select has_function_privilege('"+role+"','private."+writerSignature+"','EXECUTE');"),'f');
 }
 const recordEvent=(n,when="clock_timestamp()-interval '1 second'",sid=cs,role='candidate',operation='unlink',hash=digest)=>"select private.telegram_record_provider_reauthentication('"+event(n)+"','"+sid+"','"+role+"','"+operation+"',"+hash+","+when+");";
 outcome(owner,recordEvent(96,"clock_timestamp()-interval '6 minutes'"),'f');
 outcome(owner,recordEvent(96,"clock_timestamp()+interval '1 minute'"),'f');
 outcome(owner,recordEvent(96,"'infinity'::timestamptz"),'f');
 outcome(owner,recordEvent(96,"clock_timestamp()-interval '1 second'",cs,'candidate','unlink',"'invalid'"),'f');
 assert.throws(()=>sql(owner+recordEvent(96,"clock_timestamp()-interval '1 second'",es)+'commit;'));
 outcome(owner,recordEvent(96),'t','rollback;');
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(96)+"';"),'0');
 outcome(owner,recordEvent(96),'t');
 outcome(owner,recordEvent(96),'f');
 outcome(owner,recordEvent(96,"clock_timestamp()-interval '1 second'",cs,'candidate','preferences',"repeat('d',64)"),'f');
 outcome(foreign,recordEvent(96,"clock_timestamp()-interval '1 second'",es,'employer','unlink',employerDigest),'f');
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(96)+"' and user_id='"+candidate+"' and operation='unlink' and operation_digest="+digest+" and consumed_at is null and revoked_at is null;"),'1');
 const writerRace=await race(owner+recordEvent(97),owner+recordEvent(97),'f');
 assert.ok(writerRace.split('\n').includes('t'));
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(97)+"';"),'1');
 // A provider retry must never resurrect consumed or revoked evidence.
 outcome(owner,recordEvent(98),'t');
 sql("update private.telegram_provider_reauth_events set revoked_at=clock_timestamp() where event_id='"+event(98)+"';");
 for(const n of [90,98]){
  const snapshot="select row_to_json(e)::text from private.telegram_provider_reauth_events e where event_id='"+event(n)+"';";
  const before=JSON.parse(sql(snapshot));
  assert.ok(before.consumed_at||before.revoked_at);
  outcome(owner,recordEvent(n),'f');
  outcome(owner,recordEvent(n,"clock_timestamp()-interval '1 second'",cs,'candidate','preferences',"repeat('d',64)"),'f');
  assert.deepEqual(JSON.parse(sql(snapshot)),before,'Provider replay changed terminal evidence');
 }
 console.log('PASS provider writer cannot resurrect terminal evidence or change its original binding');
 console.log('PASS Telegram provider evidence writer: freshness, global event uniqueness, actor binding, rollback, concurrent replay denial and execution restriction');

 sql(read('database/review/telegram-operation-confirmation-writer.sql'));
 const confirmationSignature='telegram_record_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)';
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller]){
  assert.equal(sql("select has_function_privilege('"+role+"','private."+confirmationSignature+"','EXECUTE');"),'f');
 }
 const recordConfirmation=(n,at="statement_timestamp()-interval '1 second'",expiry="statement_timestamp()+interval '1 minute'",sid=cs,role='candidate',operation='unlink',hash=digest)=>"select private.telegram_record_operation_confirmation('"+confirmation(n)+"','"+sid+"','"+role+"','"+operation+"',"+hash+","+at+","+expiry+");";
 outcome(owner,recordConfirmation(100,"statement_timestamp()-interval '6 minutes'"),'f');
 outcome(owner,recordConfirmation(100,"statement_timestamp()+interval '1 minute'"),'f');
 outcome(owner,recordConfirmation(100,undefined,"statement_timestamp()-interval '1 second'"),'f');
 outcome(owner,recordConfirmation(100,undefined,"statement_timestamp()+interval '6 minutes'"),'f');
 outcome(owner,recordConfirmation(100,undefined,"'infinity'::timestamptz"),'f');
 assert.throws(()=>sql(owner+recordConfirmation(100,undefined,undefined,es)+'commit;'));
 outcome(owner,recordConfirmation(100),'t','rollback;');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(100)+"';"),'0');
 outcome(owner,recordConfirmation(100),'t');
 outcome(owner,recordConfirmation(100,undefined,"statement_timestamp()+interval '2 minutes'"),'f');
 outcome(owner,recordConfirmation(100,undefined,undefined,cs,'candidate','preferences',"repeat('d',64)"),'f');
 outcome(foreign,recordConfirmation(100,undefined,undefined,es,'employer','unlink',employerDigest),'f');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(100)+"' and user_id='"+candidate+"' and operation='unlink' and operation_digest="+digest+" and consumed_at is null and revoked_at is null;"),'1');
 sql("update private.telegram_operation_confirmations set revoked_at=clock_timestamp() where confirmation_id='"+confirmation(100)+"';");
 outcome(owner,recordConfirmation(100),'f');
 assert.equal(sql("select revoked_at is not null from private.telegram_operation_confirmations where confirmation_id='"+confirmation(100)+"';"),'t');
 const confirmationRace=await race(owner+recordConfirmation(101),owner+recordConfirmation(101),'f');
 assert.ok(confirmationRace.split('\n').includes('t'));
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(101)+"';"),'1');
 // Terminal confirmations must retain their original binding and timestamps.
 for(const n of [90,100]){
  const snapshot="select row_to_json(c)::text from private.telegram_operation_confirmations c where confirmation_id='"+confirmation(n)+"';";
  const before=JSON.parse(sql(snapshot));
  assert.ok(n===90?before.consumed_at&&!before.revoked_at:before.revoked_at&&!before.consumed_at);
  outcome(owner,recordConfirmation(n),'f');
  outcome(owner,recordConfirmation(n,undefined,"statement_timestamp()+interval '2 minutes'",cs,'candidate','preferences',"repeat('d',64)"),'f');
  assert.deepEqual(JSON.parse(sql(snapshot)),before,'Confirmation replay changed terminal evidence');
 }
 console.log('PASS confirmation writer cannot resurrect consumed or revoked confirmation or change its binding');
 console.log('PASS Telegram confirmation writer: expiry bounds, identity binding, duplicate denial, rollback, revocation preservation and concurrent uniqueness');

 sql(read('database/review/telegram-evidence-writer-capabilities.sql'));
 const providerOwner='pkaa_tg_provider_writer_owner',confirmationOwner='pkaa_tg_confirmation_writer_owner';
 const asWriter=(role,user=candidate,sid=cs)=>context(user,sid)+"set local role "+role+";";

 // Writer Foundation visibility: exact session, own role and no foreign rows.
 for(const role of [providerOwner,confirmationOwner]){
  assert.equal(sql(asWriter(role)+"select count(*) from auth.sessions where id='"+cs+"' and user_id='"+candidate+"';commit;").split('\n').at(-1),'1');
  assert.equal(sql(asWriter(role)+"select count(*) from auth.sessions where id='"+es+"';commit;").split('\n').at(-1),'0');
  assert.equal(sql(asWriter(role)+"select count(*) from public.user_roles where user_id='"+candidate+"' and role::text='candidate';commit;").split('\n').at(-1),'1');
  assert.equal(sql(asWriter(role)+"select count(*) from public.user_roles where user_id='"+employer+"';commit;").split('\n').at(-1),'0');
  assert.equal(sql(asWriter(role,candidate,es)+"select count(*) from auth.sessions;commit;").split('\n').at(-1),'0');
 }

 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller]){
  for(const signature of [writerSignature,confirmationSignature])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const role of [providerOwner,confirmationOwner]){
  for(const table of ['auth.users','auth.sessions','public.user_roles']){
   assert.equal(sql("select has_any_column_privilege('"+role+"','"+table+"','INSERT,UPDATE') or has_table_privilege('"+role+"','"+table+"','DELETE,TRUNCATE');"),'f');
  }
  for(const table of ['telegram_provider_reauth_events','telegram_operation_confirmations','telegram_reauthentication_proofs']){
   assert.throws(()=>sql(asWriter(role)+"select count(*) from private."+table+";commit;"));
  }
 }
 assert.throws(()=>sql(asWriter(providerOwner)+recordConfirmation(110)+'commit;'));
 assert.throws(()=>sql(asWriter(confirmationOwner)+recordEvent(110)+'commit;'));
 outcome(asWriter(providerOwner),recordEvent(110),'t','rollback;');
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(110)+"';"),'0');
 outcome(asWriter(providerOwner),recordEvent(110),'t');
 outcome(asWriter(providerOwner),recordEvent(110),'f');
 outcome(asWriter(confirmationOwner),recordConfirmation(110),'t','rollback;');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(110)+"';"),'0');
 outcome(asWriter(confirmationOwner),recordConfirmation(110),'t');
 outcome(asWriter(confirmationOwner),recordConfirmation(110),'f');
 assert.equal(sql("select count(*) from private.telegram_reauthentication_proofs where proof_id='"+proof(110)+"';"),'0');
 assert.throws(()=>sql(asWriter(providerOwner)+"update private.telegram_provider_reauth_events set consumed_at=clock_timestamp();commit;"));
 assert.throws(()=>sql(asWriter(confirmationOwner)+"delete from private.telegram_operation_confirmations;commit;"));
 outcome(issuerContext(candidate,cs),issueQuery(110),'issued');
 outcome(asWriter(providerOwner),recordEvent(110),'f');
 outcome(asWriter(confirmationOwner),recordConfirmation(110),'f');
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(110)+"' and consumed_at is not null;"),'1');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(110)+"' and consumed_at is not null;"),'1');
 // Direct insertion under the isolated writer roles must still enforce
 // actor and session RLS independently of routine-level validation.
 for(const [user,sid] of [[employer,cs],[candidate,es]]){
  const providerInsert="insert into private.telegram_provider_reauth_events(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at) values('"+event(111)+"','"+user+"','"+sid+"','candidate','unlink',"+digest+",statement_timestamp(),statement_timestamp());";
  const confirmationInsert="insert into private.telegram_operation_confirmations(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at) values('"+confirmation(111)+"','"+user+"','"+sid+"','candidate','unlink',"+digest+",statement_timestamp(),statement_timestamp()+interval '1 minute');";
  assert.throws(()=>sql(asWriter(providerOwner)+providerInsert+'commit;'));
  assert.throws(()=>sql(asWriter(confirmationOwner)+confirmationInsert+'commit;'));
 }
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(111)+"';"),'0');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(111)+"';"),'0');
 console.log('PASS Telegram writer direct cross-scope insertion denied by independent RLS boundaries');
 console.log('PASS Telegram isolated insert-only writers: role separation, no evidence reads, rollback, issuer handoff and terminal replay denial');

 sql(read('database/review/telegram-evidence-writer-wrappers.sql'));
 const providerWrapper='telegram_write_provider_evidence(uuid,uuid,text,text,text,timestamptz)';
 const confirmationWrapper='telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)';
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller]){
  for(const signature of [providerWrapper,confirmationWrapper])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 const writeEvidence=n=>recordEvent(n).replace('telegram_record_provider_reauthentication','telegram_write_provider_evidence');
 const writeConfirmation=n=>recordConfirmation(n).replace('telegram_record_operation_confirmation','telegram_write_operation_confirmation');
 assert.throws(()=>sql(asWriter(providerOwner)+writeConfirmation(120)+'commit;'));
 assert.throws(()=>sql(asWriter(confirmationOwner)+writeEvidence(120)+'commit;'));
 // Only the disposable fixture superuser may invoke these ungranted wrappers.
 // Their execution occurs under separate restricted, non-bypass-RLS owners.
 outcome(owner,writeEvidence(120),'t','rollback;');
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(120)+"';"),'0');
 outcome(owner,writeEvidence(120),'t');
 outcome(owner,writeEvidence(120),'f');
 outcome(owner,writeConfirmation(120),'t','rollback;');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(120)+"';"),'0');
 outcome(owner,writeConfirmation(120),'t');
 outcome(owner,writeConfirmation(120),'f');
 outcome(owner,wrapperQuery(120),'issued');
 outcome(owner,wrapperQuery(121,120,120),'denied');
 outcome(owner,writeEvidence(120),'f');
 outcome(owner,writeConfirmation(120),'f');
 console.log('PASS Telegram inactive evidence writer wrappers: separate ownership, caller denial, rollback and complete synthetic issuer handoff');

 sql(read('database/review/telegram-confirmation-challenges.sql'));
 const challengeCreateSignature='telegram_create_confirmation_challenge(uuid,uuid,text,text,text,timestamptz,timestamptz)';
 const challengeConfirmSignature='telegram_confirm_operation_challenge(uuid,uuid,text,text,text,uuid,timestamptz)';
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.telegram_confirmation_challenges'::regclass;"),'t');
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner]){
  for(const signature of [challengeCreateSignature,challengeConfirmSignature])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
  assert.equal(sql("select has_any_column_privilege('"+role+"','private.telegram_confirmation_challenges','SELECT,INSERT,UPDATE') or has_table_privilege('"+role+"','private.telegram_confirmation_challenges','DELETE,TRUNCATE');"),'f');
 }
 const approval=n=>id('6',n);
 const createChallenge=(n,issued="statement_timestamp()-interval '1 second'",expiry="statement_timestamp()+interval '1 minute'")=>"select private.telegram_create_confirmation_challenge('"+confirmation(n)+"','"+cs+"','candidate','unlink',"+digest+","+issued+","+expiry+")->>'status';";
 const confirmChallenge=(n,a=n,hash=digest,approved="statement_timestamp()")=>"select private.telegram_confirm_operation_challenge('"+confirmation(n)+"','"+cs+"','candidate','unlink',"+hash+",'"+approval(a)+"',"+approved+")->>'status';";
 outcome(owner,createChallenge(130,"statement_timestamp()+interval '1 minute'"),'denied');
 outcome(owner,createChallenge(130,undefined,"statement_timestamp()+interval '6 minutes'"),'denied');
 outcome(owner,createChallenge(130),'created','rollback;');
 assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(130)+"';"),'0');
 outcome(owner,createChallenge(130),'created');
 outcome(owner,createChallenge(130),'denied');
 outcome(owner,confirmChallenge(130,130,"repeat('d',64)"),'denied');
 outcome(owner,confirmChallenge(130,130,digest,"statement_timestamp()-interval '6 minutes'"),'denied');
 assert.throws(()=>sql(foreign+confirmChallenge(130)+'commit;'));
 outcome(owner,confirmChallenge(130),'confirmed','rollback;');
 assert.equal(sql("select consumed_at is null and approval_reference is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(130)+"';"),'t');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(130)+"';"),'0');
 outcome(owner,confirmChallenge(130),'confirmed');
 outcome(owner,confirmChallenge(130),'denied');
 outcome(owner,createChallenge(131),'created');
 outcome(owner,confirmChallenge(131,130),'denied');
 assert.equal(sql("select consumed_at is null and approval_reference is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(131)+"';"),'t');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(131)+"';"),'0');
 outcome(owner,confirmChallenge(131),'confirmed');
 outcome(owner,createChallenge(132),'created');
 outcome(owner,recordConfirmation(132),'t');
 outcome(owner,confirmChallenge(132),'denied');
 assert.equal(sql("select consumed_at is null and approval_reference is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(132)+"';"),'t');
 outcome(owner,createChallenge(133),'created');
 sql("update private.telegram_confirmation_challenges set revoked_at=clock_timestamp() where challenge_id='"+confirmation(133)+"';");
 outcome(owner,confirmChallenge(133),'denied');
 outcome(owner,createChallenge(134),'created');
 const challengeRace=await race(owner+confirmChallenge(134),owner+confirmChallenge(134),'denied');
 assert.ok(challengeRace.split('\n').includes('confirmed'));
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(134)+"';"),'1');
 outcome(owner,recordEvent(130),'t');
 outcome(owner,issueQuery(130),'issued');
 console.log('PASS Telegram durable confirmation challenge: forced RLS, exact binding, atomic confirmation, rollback, global approval replay denial and concurrent consumption');

 sql(read('database/review/telegram-confirmation-challenge-capabilities.sql'));
 const challengePrepareOwner='pkaa_tg_challenge_prepare_owner',challengeConfirmOwner='pkaa_tg_challenge_confirm_owner',challengeCaller='pkaa_telegram_confirmation_challenge';
 const asChallenge=(role,user=candidate,sid=cs)=>context(user,sid)+"set local role "+role+";";
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller]){
  for(const signature of [challengeCreateSignature,challengeConfirmSignature])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const role of [challengePrepareOwner,challengeConfirmOwner]){
  for(const table of ['auth.users','auth.sessions','public.user_roles']){
   assert.equal(sql("select has_any_column_privilege('"+role+"','"+table+"','INSERT,UPDATE') or has_table_privilege('"+role+"','"+table+"','DELETE,TRUNCATE');"),'f');
  }
  for(const table of ['telegram_provider_reauth_events','telegram_operation_confirmations','telegram_reauthentication_proofs']){
   assert.throws(()=>sql(asChallenge(role)+"select count(*) from private."+table+";commit;"));
  }
 }
 assert.throws(()=>sql(asChallenge(challengePrepareOwner)+confirmChallenge(140)+'commit;'));
 assert.throws(()=>sql(asChallenge(challengeConfirmOwner)+createChallenge(140)+'commit;'));
 assert.throws(()=>sql(asChallenge(challengeCaller)+createChallenge(140)+'commit;'));
 outcome(asChallenge(challengePrepareOwner),createChallenge(140),'created','rollback;');
 assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(140)+"';"),'0');
 outcome(asChallenge(challengePrepareOwner),createChallenge(140),'created');
 outcome(asChallenge(challengePrepareOwner),createChallenge(140),'denied');
 outcome(asChallenge(challengeConfirmOwner,employer,es),"select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(140)+"';",'0');
 outcome(asChallenge(challengeConfirmOwner),confirmChallenge(140,140,"repeat('d',64)"),'denied');
 outcome(asChallenge(challengeConfirmOwner),confirmChallenge(140),'confirmed','rollback;');
 assert.equal(sql("select consumed_at is null and approval_reference is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(140)+"';"),'t');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(140)+"';"),'0');
 outcome(asChallenge(challengeConfirmOwner),confirmChallenge(140),'confirmed');
 outcome(asChallenge(challengeConfirmOwner),confirmChallenge(140),'denied');
 outcome(asChallenge(challengePrepareOwner),createChallenge(141),'created');
 outcome(asChallenge(challengeConfirmOwner),confirmChallenge(141,140),'denied');
 assert.equal(sql("select consumed_at is null and approval_reference is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(141)+"';"),'t');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(141)+"';"),'0');
 outcome(asChallenge(challengeConfirmOwner),confirmChallenge(141),'confirmed');
 outcome(owner,recordEvent(140),'t');
 outcome(issuerContext(candidate,cs),issueQuery(140),'issued');
 console.log('PASS Telegram isolated challenge capabilities: separate preparation and consumption, cross-account RLS, no direct evidence access, rollback and issuer handoff');

 sql(read('database/review/telegram-confirmation-challenge-wrappers.sql'));
 const prepareWrapper='telegram_prepare_account_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)';
 const consumeWrapper='telegram_consume_account_confirmation(uuid,uuid,text,text,text,uuid,timestamptz)';
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller]){
  for(const signature of [prepareWrapper,consumeWrapper])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 const prepareViaWrapper=n=>createChallenge(n).replace('telegram_create_confirmation_challenge','telegram_prepare_account_confirmation');
 const consumeViaWrapper=(n,a=n,hash=digest)=>confirmChallenge(n,a,hash).replace('telegram_confirm_operation_challenge','telegram_consume_account_confirmation');
 assert.throws(()=>sql(asChallenge(challengePrepareOwner)+consumeViaWrapper(150)+'commit;'));
 assert.throws(()=>sql(asChallenge(challengeConfirmOwner)+prepareViaWrapper(150)+'commit;'));
 assert.throws(()=>sql(asChallenge(challengeCaller)+prepareViaWrapper(150)+'commit;'));
 // Superuser fixture invokes ungranted wrappers; execution uses restricted owners.
 outcome(owner,prepareViaWrapper(150),'created','rollback;');
 assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(150)+"';"),'0');
 outcome(owner,prepareViaWrapper(150),'created');
 outcome(owner,prepareViaWrapper(150),'denied');
 outcome(owner,consumeViaWrapper(150,150,"repeat('d',64)"),'denied');
 assert.throws(()=>sql(foreign+consumeViaWrapper(150)+'commit;'));
 outcome(owner,consumeViaWrapper(150),'confirmed','rollback;');
 assert.equal(sql("select consumed_at is null and approval_reference is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(150)+"';"),'t');
 assert.equal(sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(150)+"';"),'0');
 outcome(owner,consumeViaWrapper(150),'confirmed');
 outcome(owner,consumeViaWrapper(150),'denied');
 outcome(owner,prepareViaWrapper(151),'created');
 outcome(owner,consumeViaWrapper(151,150),'denied');
 outcome(owner,consumeViaWrapper(151),'confirmed');
 outcome(owner,recordEvent(150),'t');
 outcome(owner,wrapperQuery(150),'issued');
 console.log('PASS Telegram inactive confirmation challenge wrappers: separate ownership, caller denial, atomic rollback and synthetic issuance handoff');

 sql(read('database/review/telegram-provider-evidence-caller.sql'));
 const providerCaller='pkaa_telegram_provider_evidence';
 for(const signature of [writerSignature,providerWrapper,confirmationWrapper,prepareWrapper,consumeWrapper,issueSignature]){
  assert.equal(sql("select has_function_privilege('"+providerCaller+"','private."+signature+"','EXECUTE');"),'f');
 }
 assert.throws(()=>sql(context(candidate,cs)+"set local role "+providerCaller+";"+writeEvidence(160)+'commit;'));
 assert.equal(sql("select count(*) from private.telegram_provider_reauth_events where event_id='"+event(160)+"';"),'0');
 console.log('PASS Telegram reserved provider evidence caller: no runtime execution or direct evidence access');

 sql(read('database/review/telegram-confirmation-receipts.sql'));
 const receiptSignature='telegram_confirmation_receipt(uuid,text,uuid)';
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller]){
  assert.equal(sql("select has_function_privilege('"+role+"','private."+receiptSignature+"','EXECUTE');"),'f');
 }
 const readConfirmationReceipt=(n,sid=cs,role='candidate')=>"select private.telegram_confirmation_receipt('"+sid+"','"+role+"','"+confirmation(n)+"');";
 const expectedReceipt=(n,status)=>({status,challengeId:confirmation(n),historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
 const receipt=(prefix,query)=>JSON.parse(sql(prefix+query+'commit;').split('\n').at(-1));
 assert.deepEqual(receipt(owner,readConfirmationReceipt(150)),expectedReceipt(150,'confirmation-recorded'));
 assert.deepEqual(receipt(owner,readConfirmationReceipt(170)),expectedReceipt(170,'unconfirmed'));
 assert.deepEqual(receipt(foreign,readConfirmationReceipt(150,es,'employer')),expectedReceipt(150,'unconfirmed'));
 assert.throws(()=>sql(foreign+readConfirmationReceipt(150)+'commit;'));
 outcome(owner,prepareViaWrapper(170),'created');
 assert.deepEqual(receipt(owner,readConfirmationReceipt(170)),expectedReceipt(170,'unconfirmed'));
 outcome(owner,consumeViaWrapper(170),'confirmed','rollback;');
 assert.deepEqual(receipt(owner,readConfirmationReceipt(170)),expectedReceipt(170,'unconfirmed'));
 outcome(owner,consumeViaWrapper(170),'confirmed');
 assert.deepEqual(receipt(owner,readConfirmationReceipt(170)),expectedReceipt(170,'confirmation-recorded'));
 // A standalone confirmation record is not evidence of a consumed challenge.
 outcome(owner,recordConfirmation(171),'t');
 assert.deepEqual(receipt(owner,readConfirmationReceipt(171)),expectedReceipt(171,'unconfirmed'));
 const before=sql("select row_to_json(c)::text from private.telegram_confirmation_challenges c where challenge_id='"+confirmation(170)+"';");
 assert.deepEqual(receipt(owner,readConfirmationReceipt(170)),expectedReceipt(170,'confirmation-recorded'));
 assert.equal(sql("select row_to_json(c)::text from private.telegram_confirmation_challenges c where challenge_id='"+confirmation(170)+"';"),before);
 console.log('PASS Telegram historical confirmation receipt: exact session scope, positive durable evidence, rollback absence, no write or retry authority');

 sql(read('database/review/telegram-confirmation-receipt-capability.sql'));
 const receiptOwner='pkaa_tg_confirmation_receipt_owner',receiptCaller='pkaa_telegram_confirmation_receipt';
 const receiptWrapper='telegram_read_confirmation_receipt(uuid,text,uuid)';
 const asReceipt=(role,user=candidate,sid=cs)=>context(user,sid)+"set local role "+role+";";
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptCaller]){
  for(const signature of [receiptSignature,receiptWrapper])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const table of ['private.telegram_confirmation_challenges','private.telegram_operation_confirmations','private.telegram_provider_reauth_events','private.telegram_reauthentication_proofs','auth.users','auth.sessions','public.user_roles']){
  for(const role of [receiptOwner,receiptCaller]){
   assert.equal(sql("select has_any_column_privilege('"+role+"','"+table+"','INSERT,UPDATE,REFERENCES') or has_table_privilege('"+role+"','"+table+"','DELETE,TRUNCATE,TRIGGER');"),'f');
  }
 }
 for(const table of ['telegram_provider_reauth_events','telegram_reauthentication_proofs']){
  assert.throws(()=>sql(asReceipt(receiptOwner)+"select count(*) from private."+table+";commit;"));
 }
 assert.throws(()=>sql(asReceipt(receiptCaller)+readConfirmationReceipt(150)+'commit;'));
 const throughReceiptWrapper=(n,sid=cs,role='candidate')=>readConfirmationReceipt(n,sid,role).replace('telegram_confirmation_receipt','telegram_read_confirmation_receipt');
 assert.throws(()=>sql(asReceipt(receiptCaller)+throughReceiptWrapper(150)+'commit;'));
 assert.deepEqual(receipt(asReceipt(receiptOwner),readConfirmationReceipt(150)),expectedReceipt(150,'confirmation-recorded'));
 assert.deepEqual(receipt(asReceipt(receiptOwner,employer,es),readConfirmationReceipt(150,es,'employer')),expectedReceipt(150,'unconfirmed'));
 assert.deepEqual(receipt(owner,throughReceiptWrapper(150)),expectedReceipt(150,'confirmation-recorded'));
 assert.deepEqual(receipt(foreign,throughReceiptWrapper(150,es,'employer')),expectedReceipt(150,'unconfirmed'));
 assert.deepEqual(receipt(owner,throughReceiptWrapper(171)),expectedReceipt(171,'unconfirmed'));
 assert.throws(()=>sql(asReceipt(receiptOwner)+"update private.telegram_confirmation_challenges set consumed_at=clock_timestamp();commit;"));
 assert.throws(()=>sql(asReceipt(receiptOwner)+consumeViaWrapper(150)+'commit;'));
 console.log('PASS Telegram isolated receipt capability: read-only owner, actor and session isolation, ungranted wrapper, no confirmation or proof mutation');

 sql(read('database/review/telegram-confirmation-preparation-attempts.sql'));
 const attempt=n=>id('5',n);
 const attemptCreateSignature='telegram_create_preparation_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz)';
 const attemptReceiptSignature='telegram_preparation_attempt_receipt(uuid,text,uuid)';
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptOwner,receiptCaller]){
  for(const signature of [attemptCreateSignature,attemptReceiptSignature])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 const createAttempt=(n,ch=n,hash=digest)=>"select private.telegram_create_preparation_attempt('"+attempt(n)+"','"+confirmation(ch)+"','"+cs+"','candidate','unlink',"+hash+",statement_timestamp()-interval '1 second',statement_timestamp()+interval '1 minute')->>'status';";
 const readAttempt=(n,sid=cs,role='candidate')=>"select private.telegram_preparation_attempt_receipt('"+sid+"','"+role+"','"+attempt(n)+"');";
 const expectAttempt=(n,status)=>({status,attemptId:attempt(n),historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
 assert.deepEqual(receipt(owner,readAttempt(180)),expectAttempt(180,'unconfirmed'));
 outcome(owner,createAttempt(180),'created','rollback;');
 assert.deepEqual(receipt(owner,readAttempt(180)),expectAttempt(180,'unconfirmed'));
 assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(180)+"';"),'0');
 outcome(owner,createAttempt(180),'created');
 assert.deepEqual(receipt(owner,readAttempt(180)),expectAttempt(180,'preparation-recorded'));
 assert.deepEqual(receipt(foreign,readAttempt(180,es,'employer')),expectAttempt(180,'unconfirmed'));
 assert.throws(()=>sql(foreign+readAttempt(180)+'commit;'));
 outcome(owner,createAttempt(180,181),'denied');
 assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(181)+"';"),'0');
 outcome(owner,createAttempt(181,180),'denied');
 assert.deepEqual(receipt(owner,readAttempt(181)),expectAttempt(181,'unconfirmed'));
 outcome(owner,createAttempt(181,181,"'invalid'"),'denied');
 assert.deepEqual(receipt(owner,readAttempt(181)),expectAttempt(181,'unconfirmed'));
 // Competing independently committed preparations must bind one challenge
 // to one attempt. A losing transaction must not leave an orphan challenge.
 const attemptRaceResult=await race(owner+createAttempt(182,182),owner+createAttempt(182,183),'denied');
 assert.ok(attemptRaceResult.split('\n').includes('created'));
 assert.equal(sql("select count(*) from private.telegram_confirmation_preparation_attempts where attempt_id='"+attempt(182)+"';"),'1');
 assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id in ('"+confirmation(182)+"','"+confirmation(183)+"');"),'1');
 assert.deepEqual(receipt(owner,readAttempt(182)),expectAttempt(182,'preparation-recorded'));
 outcome(owner,createAttempt(181),'created');
 outcome(owner,consumeViaWrapper(181),'confirmed');
 assert.deepEqual(receipt(owner,readAttempt(181)),expectAttempt(181,'preparation-recorded'));
 assert.deepEqual(receipt(owner,throughReceiptWrapper(181)),expectedReceipt(181,'confirmation-recorded'));
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.telegram_confirmation_preparation_attempts'::regclass;"),'t');
 console.log('PASS Telegram durable preparation attempt: atomic binding, rollback, duplicate denial, scoped historical receipt and confirmation handoff');

 sql(read('database/review/telegram-confirmation-preparation-capabilities.sql'));
 const attemptPrepareWrapper='telegram_prepare_account_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz)';
 const attemptReadWrapper='telegram_read_preparation_attempt(uuid,text,uuid)';
 const wrappedAttempt=(n,ch=n,hash=digest)=>createAttempt(n,ch,hash).replace('telegram_create_preparation_attempt','telegram_prepare_account_attempt');
 const wrappedAttemptReceipt=(n,sid=cs,role='candidate')=>readAttempt(n,sid,role).replace('telegram_preparation_attempt_receipt','telegram_read_preparation_attempt');
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengeConfirmOwner,providerCaller,receiptCaller]){
  for(const signature of [attemptCreateSignature,attemptReceiptSignature,attemptPrepareWrapper,attemptReadWrapper])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const role of [challengePrepareOwner,receiptOwner]){
  assert.equal(sql("select has_any_column_privilege('"+role+"','private.telegram_confirmation_preparation_attempts','UPDATE,REFERENCES') or has_table_privilege('"+role+"','private.telegram_confirmation_preparation_attempts','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 assert.throws(()=>sql(asChallenge(challengeCaller)+wrappedAttempt(190)+'commit;'));
 assert.throws(()=>sql(asReceipt(receiptCaller)+wrappedAttemptReceipt(180)+'commit;'));
 assert.throws(()=>sql(asChallenge(challengePrepareOwner)+wrappedAttemptReceipt(180)+'commit;'));
 assert.throws(()=>sql(asReceipt(receiptOwner)+wrappedAttempt(190)+'commit;'));
 outcome(asChallenge(challengePrepareOwner),createAttempt(190),'created','rollback;');
 assert.deepEqual(receipt(asReceipt(receiptOwner),readAttempt(190)),expectAttempt(190,'unconfirmed'));
 outcome(owner,wrappedAttempt(190),'created');
 assert.deepEqual(receipt(owner,wrappedAttemptReceipt(190)),expectAttempt(190,'preparation-recorded'));
 assert.deepEqual(receipt(asReceipt(receiptOwner),readAttempt(190)),expectAttempt(190,'preparation-recorded'));
 assert.deepEqual(receipt(foreign,wrappedAttemptReceipt(190,es,'employer')),expectAttempt(190,'unconfirmed'));
 assert.deepEqual(receipt(asReceipt(receiptOwner,employer,es),readAttempt(190,es,'employer')),expectAttempt(190,'unconfirmed'));
 outcome(owner,wrappedAttempt(190,191),'denied');
 assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(191)+"';"),'0');
 assert.throws(()=>sql(asChallenge(challengePrepareOwner,employer,es)+"insert into private.telegram_confirmation_preparation_attempts(attempt_id,challenge_id) values('"+attempt(192)+"','"+confirmation(180)+"');commit;"));
 assert.throws(()=>sql(asReceipt(receiptOwner)+"update private.telegram_confirmation_preparation_attempts set recorded_at=clock_timestamp();commit;"));
 assert.throws(()=>sql(asChallenge(challengePrepareOwner)+"select attempt_id from private.telegram_confirmation_preparation_attempts;commit;"));
 console.log('PASS Telegram restricted preparation attempt capabilities: isolated insert and read, scoped RLS, rollback and ungranted wrappers');

 // Synthetic signature-shaped values exercise storage, not cryptographic
 // verification. Actual signature verification is tested in the server suite.
 sql(read('database/review/telegram-approval-evidence.sql'));
 const recordApproval=(n,ch=n,hash=digest,expires="date_trunc('milliseconds',statement_timestamp()+interval '30 seconds')",approved="date_trunc('milliseconds',statement_timestamp())",issuer="'synthetic-authority'",signature="repeat('a',86)")=>"select private.telegram_record_verified_approval('"+approval(n)+"','"+confirmation(ch)+"','"+cs+"','candidate','unlink',"+hash+","+issuer+","+signature+","+approved+","+expires+");";
 const revokeApproval=(n,ch=n,sid=cs,role='candidate')=>"select private.telegram_revoke_verified_approval('"+sid+"','"+role+"','"+confirmation(ch)+"','"+approval(n)+"');";
 const approvalCount=n=>sql("select count(*) from private.telegram_approval_evidence where approval_reference='"+approval(n)+"';");
 for(const n of [240,241,242,243,244,245])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptOwner,receiptCaller]){
  for(const signature of ['telegram_record_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz)','telegram_revoke_verified_approval(uuid,text,uuid,uuid)']){
   assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
  }
  assert.equal(sql("select has_any_column_privilege('"+role+"','private.telegram_approval_evidence','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+role+"','private.telegram_approval_evidence','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.telegram_approval_evidence'::regclass;"),'t');
 outcome(owner,recordApproval(240,240,"repeat('b',64)"),'f');
 outcome(owner,recordApproval(240,240,digest,"date_trunc('milliseconds',statement_timestamp()-interval '1 second')"),'f');
 outcome(owner,recordApproval(240,240,digest,"date_trunc('milliseconds',statement_timestamp()+interval '3 minutes')"),'f');
 outcome(owner,recordApproval(240,240,digest,undefined,"date_trunc('milliseconds',statement_timestamp()+interval '1 second')"),'f');
 outcome(owner,recordApproval(240,240,digest,undefined,undefined,"'invalid issuer'"),'f');
 outcome(owner,recordApproval(240,240,digest,undefined,undefined,undefined,"'invalid'"),'f');
 assert.throws(()=>sql(foreign+recordApproval(240)+'commit;'));
 outcome(owner,recordApproval(240),'t','rollback;');assert.equal(approvalCount(240),'0');
 outcome(owner,recordApproval(240),'t');assert.equal(approvalCount(240),'1');
 outcome(owner,recordApproval(240),'f');
 outcome(owner,recordApproval(240,241),'f');
 outcome(owner,recordApproval(241,240),'f');
 outcome(foreign,revokeApproval(240,240,es,'employer'),'f');
 outcome(owner,revokeApproval(240,241),'f');
 outcome(owner,revokeApproval(240),'t','rollback;');
 assert.equal(sql("select revoked_at is null from private.telegram_approval_evidence where approval_reference='"+approval(240)+"';"),'t');
 outcome(owner,revokeApproval(240),'t');outcome(owner,revokeApproval(240),'f');outcome(owner,recordApproval(240),'f');
 assert.equal(sql("select revoked_at is not null and consumed_at is null from private.telegram_approval_evidence where approval_reference='"+approval(240)+"';"),'t');
 const recordedRace=await race(owner+recordApproval(242,242),owner+recordApproval(243,242),'f');
 assert.ok(recordedRace.split('\n').includes('t'));
 assert.equal(sql("select count(*) from private.telegram_approval_evidence where challenge_id='"+confirmation(242)+"';"),'1');
 outcome(owner,confirmChallenge(244),'confirmed');
 outcome(owner,recordApproval(244),'f');
 assert.equal(approvalCount(244),'0');
 console.log('PASS Telegram durable approval evidence ledger: exact scope, bounded signed expiry, uniqueness, revocation, rollback, concurrency and closed caller access');

 sql(read('database/review/telegram-approval-consumption.sql'));
 const signedExpiry="date_trunc('milliseconds',statement_timestamp()+interval '1 minute')";
 const consumeEvidence=(n,ch=n,hash=digest,approved="(select approved_at from private.telegram_approval_evidence where approval_reference='"+approval(n)+"')")=>"select private.telegram_confirm_verified_approval('"+confirmation(ch)+"','"+cs+"','candidate','unlink',"+hash+",'"+approval(n)+"',"+approved+")->>'status';";
 const evidenceState=n=>sql("select case when consumed_at is not null then 'consumed' when revoked_at is not null then 'revoked' else 'active' end from private.telegram_approval_evidence where approval_reference='"+approval(n)+"';");
 const confirmationCount=n=>sql("select count(*) from private.telegram_operation_confirmations where confirmation_id='"+confirmation(n)+"';");
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptOwner,receiptCaller]){
  assert.equal(sql("select has_function_privilege('"+role+"','private.telegram_confirm_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)','EXECUTE');"),'f');
 }
 for(const n of [250,251,252,253,254,255,256,257])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 outcome(owner,consumeEvidence(250,250,digest,"statement_timestamp()"),'denied');
 outcome(owner,recordApproval(250,250,digest,signedExpiry),'t');
 outcome(owner,consumeEvidence(250,251),'denied');outcome(owner,consumeEvidence(250,250,"repeat('b',64)"),'denied');
 outcome(owner,consumeEvidence(250,250,digest,"statement_timestamp()-interval '6 minutes'"),'denied');
 assert.throws(()=>sql(foreign+consumeEvidence(250)+'commit;'));
 outcome(owner,consumeEvidence(250),'confirmed','rollback;');assert.equal(evidenceState(250),'active');assert.equal(confirmationCount(250),'0');
 assert.equal(sql("select consumed_at is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(250)+"';"),'t');
 outcome(owner,consumeEvidence(250),'confirmed');assert.equal(evidenceState(250),'consumed');assert.equal(confirmationCount(250),'1');
 assert.equal(sql("select c.expires_at=e.expires_at from private.telegram_operation_confirmations c join private.telegram_approval_evidence e on e.challenge_id=c.confirmation_id where c.confirmation_id='"+confirmation(250)+"';"),'t');
 outcome(owner,consumeEvidence(250),'denied');outcome(owner,revokeApproval(250),'f');
 outcome(owner,recordApproval(251,251,digest,signedExpiry),'t');outcome(owner,revokeApproval(251),'t');outcome(owner,consumeEvidence(251),'denied');assert.equal(evidenceState(251),'revoked');assert.equal(confirmationCount(251),'0');
 outcome(owner,recordApproval(252,252,digest,signedExpiry),'t');outcome(owner,recordConfirmation(252),'t');outcome(owner,consumeEvidence(252),'denied');assert.equal(evidenceState(252),'active');assert.equal(sql("select consumed_at is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(252)+"';"),'t');
 outcome(owner,recordApproval(253,253,digest,signedExpiry),'t');
 const consumeRace=await race(owner+consumeEvidence(253),owner+consumeEvidence(253),'denied');assert.ok(consumeRace.split('\n').includes('confirmed'));assert.equal(confirmationCount(253),'1');
 outcome(owner,recordApproval(254,254,digest,signedExpiry),'t');
 const revokeFirst=await race(owner+revokeApproval(254),owner+consumeEvidence(254),'denied');assert.ok(revokeFirst.split('\n').includes('t'));assert.equal(evidenceState(254),'revoked');assert.equal(confirmationCount(254),'0');
 outcome(owner,recordApproval(255,255,digest,signedExpiry),'t');
 const consumeFirst=await race(owner+consumeEvidence(255),owner+revokeApproval(255),'f');assert.ok(consumeFirst.split('\n').includes('confirmed'));assert.equal(evidenceState(255),'consumed');assert.equal(confirmationCount(255),'1');
 outcome(owner,recordApproval(256,256,digest,"date_trunc('milliseconds',statement_timestamp()+interval '4 seconds')"),'t');
 sql("select pg_sleep(4.2);");outcome(owner,consumeEvidence(256),'denied');assert.equal(evidenceState(256),'active');assert.equal(confirmationCount(256),'0');
 console.log('PASS Telegram atomic verified approval consumption: signed expiry, exact scope, rollback, duplicate denial, competing revocation and confirmation');

 sql(read('database/review/telegram-approval-evidence-capabilities.sql'));
 const approvalRecordOwner='pkaa_tg_approval_record_owner',approvalReadOwner='pkaa_tg_approval_read_owner',approvalRevokeOwner='pkaa_tg_approval_revoke_owner',approvalConsumeOwner='pkaa_tg_approval_consume_owner';
 const approvalOwners=[approvalRecordOwner,approvalReadOwner,approvalRevokeOwner,approvalConsumeOwner];
 const approvalFunctions=['telegram_record_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz)','telegram_revoke_verified_approval(uuid,text,uuid,uuid)','telegram_confirm_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)'];
 for(const r of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptOwner,receiptCaller]){
  for(const fn of approvalFunctions)assert.equal(sql("select has_function_privilege('"+r+"','private."+fn+"','EXECUTE');"),'f');
  assert.equal(sql("select has_any_column_privilege('"+r+"','private.telegram_approval_evidence','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+r+"','private.telegram_approval_evidence','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 for(const r of approvalOwners){
  assert.equal(sql("select not (rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication) from pg_roles where rolname='"+r+"';"),'t');
  for(const fn of approvalFunctions)assert.equal(sql("select has_function_privilege('"+r+"','private."+fn+"','EXECUTE');"),r===approvalRecordOwner&&fn===approvalFunctions[0]||r===approvalRevokeOwner&&fn===approvalFunctions[1]||r===approvalConsumeOwner&&fn===approvalFunctions[2]?'t':'f');
 }
 for(const n of [270,271,272,273])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 const asApproval=(r,user=candidate,sid=cs)=>asChallenge(r,user,sid);
 outcome(asApproval(approvalRecordOwner),recordApproval(270,270,digest,signedExpiry),'t','rollback;');assert.equal(approvalCount(270),'0');
 outcome(asApproval(approvalRecordOwner),recordApproval(270,270,digest,signedExpiry),'t');
 outcome(asApproval(approvalRecordOwner),recordApproval(270,270,digest,signedExpiry),'f');
 assert.equal(sql(asApproval(approvalReadOwner)+"select count(*) from private.telegram_approval_evidence where approval_reference='"+approval(270)+"';commit;").split('\n').at(-1),'1');
 assert.equal(sql(asApproval(approvalReadOwner,employer,es)+"select count(*) from private.telegram_approval_evidence where approval_reference='"+approval(270)+"';commit;").split('\n').at(-1),'0');
 for(const r of [approvalRecordOwner,approvalRevokeOwner]){
  assert.throws(()=>sql(asApproval(r)+"update private.telegram_confirmation_challenges set challenge_id=challenge_id where challenge_id='"+confirmation(270)+"';commit;"));
 }
 assert.throws(()=>sql(asApproval(approvalRecordOwner)+"select signature from private.telegram_approval_evidence;commit;"));
 assert.throws(()=>sql(asApproval(approvalRevokeOwner)+"select signature from private.telegram_approval_evidence;commit;"));
 assert.throws(()=>sql(asApproval(approvalReadOwner)+"update private.telegram_approval_evidence set revoked_at=clock_timestamp();commit;"));
 assert.throws(()=>sql(asApproval(approvalConsumeOwner)+"update private.telegram_approval_evidence set revoked_at=clock_timestamp();commit;"));
 outcome(asApproval(approvalRevokeOwner),revokeApproval(270),'t');assert.equal(evidenceState(270),'revoked');
 outcome(asApproval(approvalConsumeOwner),consumeEvidence(270),'denied');assert.equal(confirmationCount(270),'0');
 outcome(asApproval(approvalRecordOwner),recordApproval(271,271,digest,signedExpiry),'t');
 outcome(asApproval(approvalConsumeOwner),consumeEvidence(271),'confirmed','rollback;');assert.equal(evidenceState(271),'active');assert.equal(confirmationCount(271),'0');
 outcome(asApproval(approvalConsumeOwner),consumeEvidence(271),'confirmed');assert.equal(evidenceState(271),'consumed');assert.equal(confirmationCount(271),'1');
 outcome(asApproval(approvalConsumeOwner),consumeEvidence(271),'denied');outcome(asApproval(approvalRevokeOwner),revokeApproval(271),'f');
 assert.throws(()=>sql(asApproval(approvalConsumeOwner)+confirmChallenge(272)+'commit;'));
 assert.throws(()=>sql(asApproval(approvalReadOwner)+recordApproval(272)+'commit;'));
 console.log('PASS Telegram restricted approval evidence capabilities: isolated recording, read, revoke and consume, lock-only challenge access, scoped RLS and no legacy execution');

 sql(read('database/review/telegram-approval-evidence-wrappers.sql'));
 const approvalWrappers=['telegram_write_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz)','telegram_cancel_verified_approval(uuid,text,uuid,uuid)','telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)'];
 const wrapperOwners=[approvalRecordOwner,approvalRevokeOwner,approvalConsumeOwner];
 for(let i=0;i<approvalWrappers.length;i++){
  const signature='private.'+approvalWrappers[i],role=wrapperOwners[i];
  assert.equal(sql("select p.prosecdef and p.proconfig @> array['search_path=\"\"'] and r.rolname='"+role+"' and not(r.rolcanlogin or r.rolbypassrls or r.rolsuper) from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid='"+signature+"'::regprocedure;"),'t');
  for(const r of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptOwner,receiptCaller,...approvalOwners]){
   if(r!==role)assert.equal(sql("select has_function_privilege('"+r+"','"+signature+"','EXECUTE');"),'f');
  }
  assert.equal(sql("select has_schema_privilege('"+role+"','private','CREATE');"),'f');
  assert.equal(sql("select count(*) from pg_auth_members m join pg_roles r on r.oid=m.roleid or r.oid=m.member where r.rolname='"+role+"';"),'0');
 }
 const writeApproval=(...args)=>recordApproval(...args).replace('telegram_record_verified_approval','telegram_write_verified_approval');
 const cancelApproval=(...args)=>revokeApproval(...args).replace('telegram_revoke_verified_approval','telegram_cancel_verified_approval');
 const consumeApproval=(...args)=>consumeEvidence(...args).replace('telegram_confirm_verified_approval','telegram_consume_verified_approval');
 for(const n of [280,281,282])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 assert.throws(()=>sql(asApproval(approvalReadOwner)+writeApproval(280,280,digest,signedExpiry)+'commit;'));
 assert.throws(()=>sql(asApproval(approvalRevokeOwner)+writeApproval(280,280,digest,signedExpiry)+'commit;'));
 outcome(owner,writeApproval(280,280,digest,signedExpiry),'t','rollback;');assert.equal(approvalCount(280),'0');
 outcome(owner,writeApproval(280,280,digest,signedExpiry),'t');
 assert.throws(()=>sql(asApproval(approvalRecordOwner)+cancelApproval(280)+'commit;'));
 assert.throws(()=>sql(asApproval(approvalRecordOwner)+consumeApproval(280,280,digest,"statement_timestamp()")+'commit;'));
 outcome(owner,cancelApproval(280),'t');outcome(owner,consumeApproval(280),'denied');assert.equal(confirmationCount(280),'0');
 outcome(owner,writeApproval(281,281,digest,signedExpiry),'t');
 outcome(owner,consumeApproval(281),'confirmed','rollback;');assert.equal(evidenceState(281),'active');assert.equal(confirmationCount(281),'0');
 outcome(owner,consumeApproval(281),'confirmed');assert.equal(evidenceState(281),'consumed');assert.equal(confirmationCount(281),'1');
 outcome(owner,consumeApproval(281),'denied');outcome(owner,cancelApproval(281),'f');
 console.log('PASS Telegram closed approval evidence wrappers: restricted ownership, no caller execution, atomic rollback and no replay');

 sql(read('database/review/telegram-approval-evidence-lookup.sql'));
 const lookupSignature='telegram_lookup_verified_approval(uuid,text,text,text,uuid,uuid)';
 const readSignature='telegram_read_verified_approval(uuid,text,text,text,uuid,uuid)';
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptOwner,receiptCaller,...approvalOwners]){
  if(role!==approvalReadOwner)for(const sig of [lookupSignature,readSignature])assert.equal(sql("select has_function_privilege('"+role+"','private."+sig+"','EXECUTE');"),'f');
 }
 const lookupApproval=(n,ref=null,hash=digest,sid=cs,role='candidate',fn='telegram_read_verified_approval')=>"select coalesce(private."+fn+"('"+sid+"','"+role+"','unlink',"+hash+",'"+confirmation(n)+"',"+(ref===null?"null":"'"+approval(ref)+"'")+")::text,'null');";
 const readApproval=(prefix,...args)=>JSON.parse(sql(prefix+lookupApproval(...args)+'commit;').split('\n').at(-1));
 for(const n of [290,291,292,293])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 assert.equal(readApproval(owner,290),null);
 outcome(owner,writeApproval(290,290,digest,signedExpiry),'t');
 const e=readApproval(owner,290);
 assert.deepEqual(Object.keys(e).sort(),['evidence','signature']);
 assert.deepEqual(e.evidence,{issuer:'synthetic-authority',audience:'pkaajobs.telegram.explicit-approval.v1',userId:candidate,sessionId:cs,role:'candidate',operation:'unlink',operationDigest:sql("select "+digest+";"),challengeId:confirmation(290),approvalReference:approval(290),source:'explicit-operation-confirmation',approvedAt:Number(sql("select floor(extract(epoch from approved_at)*1000)::bigint from private.telegram_approval_evidence where approval_reference='"+approval(290)+"';")),expiresAt:Number(sql("select floor(extract(epoch from expires_at)*1000)::bigint from private.telegram_approval_evidence where approval_reference='"+approval(290)+"';"))});
 assert.equal(e.signature,'a'.repeat(86));
 assert.deepEqual(readApproval(owner,290,290),e);
 assert.deepEqual(readApproval(asApproval(approvalReadOwner),290,290,digest,cs,'candidate','telegram_lookup_verified_approval'),e);
 assert.equal(readApproval(owner,290,291),null);assert.equal(readApproval(owner,290,290,"repeat('b',64)"),null);
 assert.equal(readApproval(foreign,290,290,digest,es,'employer'),null);
 assert.throws(()=>sql(foreign+lookupApproval(290)+'commit;'));
 assert.throws(()=>sql(asApproval(approvalRecordOwner)+lookupApproval(290)+'commit;'));
 assert.throws(()=>sql(asApproval(approvalReadOwner)+"update private.telegram_confirmation_challenges set consumed_at=clock_timestamp();commit;"));
 outcome(owner,cancelApproval(290),'t');assert.equal(readApproval(owner,290),null);
 outcome(owner,writeApproval(291,291,digest,signedExpiry),'t');outcome(owner,consumeApproval(291),'confirmed');assert.equal(readApproval(owner,291),null);
 outcome(owner,writeApproval(292,292,digest,"date_trunc('milliseconds',statement_timestamp()+interval '4 seconds')"),'t');
 sql("select pg_sleep(4.2);");assert.equal(readApproval(owner,292),null);
 outcome(owner,writeApproval(293,293,digest,signedExpiry),'t');
 const readRace=await race(owner+cancelApproval(293),owner+lookupApproval(293),'null');assert.ok(readRace.split('\n').includes('t'));
 assert.equal(readApproval(owner,293),null);
 console.log('PASS Telegram scoped signed approval lookup: exact signed envelope, isolated read owner, revoked consumed and expired denial, concurrent revocation');

 sql(read('database/review/telegram-approval-evidence-callers.sql'));
 const approvalCallers=['pkaa_telegram_approval_record','pkaa_telegram_approval_read','pkaa_telegram_approval_revoke','pkaa_telegram_approval_consume'];
 for(const r of approvalCallers){
  assert.equal(sql("select not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication) from pg_roles where rolname='"+r+"';"),'t');
  assert.equal(sql("select count(*) from pg_auth_members m join pg_roles a on a.oid=m.member or a.oid=m.roleid where a.rolname='"+r+"';"),'0');
  assert.equal(sql("select has_schema_privilege('"+r+"','private','CREATE,USAGE');"),'f');
  for(const fn of [...approvalFunctions,...approvalWrappers,lookupSignature,readSignature]){
   assert.equal(sql("select has_function_privilege('"+r+"','private."+fn+"','EXECUTE');"),'f');
  }
  for(const t of ['telegram_approval_evidence','telegram_confirmation_challenges','telegram_operation_confirmations','telegram_reauthentication_proofs','telegram_account_links']){
   assert.equal(sql("select has_any_column_privilege('"+r+"','private."+t+"','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+r+"','private."+t+"','DELETE,TRUNCATE,TRIGGER');"),'f');
  }
  assert.throws(()=>sql(asApproval(r)+lookupApproval(290)+'commit;'));
  assert.throws(()=>sql(asApproval(r)+writeApproval(290,290,digest,signedExpiry)+'commit;'));
  assert.throws(()=>sql(asApproval(r)+cancelApproval(290)+'commit;'));
  assert.throws(()=>sql(asApproval(r)+consumeApproval(290,290,digest,"statement_timestamp()")+'commit;'));
 }
 console.log('PASS Telegram closed approval caller capabilities: four isolated non-login roles, no memberships, direct access or execution grants');

 sql(read('database/review/telegram-authority-revocation.sql'));
 const authoritySignature='telegram_record_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 const revocationEvent=n=>id('7',n);
 const authorityCancel=(n,ch=n,user=candidate,sid=cs,hash=digest,at="date_trunc('milliseconds',statement_timestamp())")=>"select private.telegram_record_authority_revocation('"+revocationEvent(n)+"','"+confirmation(ch)+"','"+user+"','"+sid+"','candidate','unlink',"+hash+",'synthetic-authority',repeat('a',86),"+at+");";
 const authorityTx="begin;set local lock_timeout='12s';";
 const revocations=n=>sql("select count(*) from private.telegram_authority_revocations where event_id='"+revocationEvent(n)+"';");
 for(const role of [...callers,accountOwner,issuerOwner,issuerCaller,providerOwner,confirmationOwner,challengeCaller,challengePrepareOwner,challengeConfirmOwner,providerCaller,receiptOwner,receiptCaller,...approvalOwners,...approvalCallers]){
  assert.equal(sql("select has_function_privilege('"+role+"','private."+authoritySignature+"','EXECUTE');"),'f');
  assert.equal(sql("select has_any_column_privilege('"+role+"','private.telegram_authority_revocations','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+role+"','private.telegram_authority_revocations','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.telegram_authority_revocations'::regclass;"),'t');
 for(const n of [310,311,312,313,314,315,316])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 outcome(authorityTx,authorityCancel(310,310,employer,es),'f');
 outcome(authorityTx,authorityCancel(310,310,candidate,cs,"repeat('b',64)"),'f');
 outcome(authorityTx,authorityCancel(310,310,candidate,cs,digest,"date_trunc('milliseconds',statement_timestamp()+interval '1 minute')"),'f');
 outcome(authorityTx,authorityCancel(310),'t','rollback;');assert.equal(revocations(310),'0');
 outcome(authorityTx,authorityCancel(310),'t');assert.equal(revocations(310),'1');
 outcome(owner,writeApproval(310,310,digest,signedExpiry),'f');assert.equal(approvalCount(310),'0');assert.equal(readApproval(owner,310),null);
 outcome(authorityTx,authorityCancel(310),'f');outcome(authorityTx,authorityCancel(310,311),'f');
 assert.equal(sql("select revoked_at is null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(311)+"';"),'t');
 outcome(owner,writeApproval(311,311,digest,signedExpiry),'t');assert.ok(readApproval(owner,311));
 outcome(authorityTx,authorityCancel(311),'t');assert.equal(readApproval(owner,311),null);outcome(owner,consumeApproval(311),'denied');assert.equal(confirmationCount(311),'0');
 outcome(owner,writeApproval(312,312,digest,signedExpiry),'t');
 const revocationFirst=await race(authorityTx+authorityCancel(312),owner+consumeApproval(312),'denied');assert.ok(revocationFirst.split('\n').includes('t'));assert.equal(confirmationCount(312),'0');
 outcome(owner,writeApproval(313,313,digest,signedExpiry),'t');
 const confirmationFirst=await race(owner+consumeApproval(313),authorityTx+authorityCancel(313),'f');assert.ok(confirmationFirst.split('\n').includes('confirmed'));assert.equal(confirmationCount(313),'1');assert.equal(revocations(313),'0');
 const ingestionRace=await race(authorityTx+authorityCancel(314),owner+writeApproval(314,314,digest,signedExpiry),'f');assert.ok(ingestionRace.split('\n').includes('t'));assert.equal(approvalCount(314),'0');
 const ingestionFirst=await race(owner+writeApproval(315,315,digest,signedExpiry),authorityTx+authorityCancel(315),'t');assert.ok(ingestionFirst.split('\n').includes('t'));assert.equal(readApproval(owner,315),null);outcome(owner,consumeApproval(315),'denied');
 assert.throws(()=>sql(asApproval(approvalRevokeOwner)+authorityCancel(316)+'commit;'));
 console.log('PASS Telegram durable authority challenge revocation: pre-ingestion cancellation, exact scope, rollback, replay denial, ingestion and consumption races');

 sql(read('database/review/telegram-authority-revocation-capability.sql'));
 const authorityOwner='pkaa_tg_authority_revoke_owner',authorityCaller='pkaa_telegram_authority_revoke';
 const authorityWrapper='telegram_apply_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 const applyAuthority=(...args)=>authorityCancel(...args).replace('telegram_record_authority_revocation','telegram_apply_authority_revocation');
 for(const r of [...callers,...approvalOwners,...approvalCallers,authorityCaller]){
  for(const signature of [authoritySignature,authorityWrapper])assert.equal(sql("select has_function_privilege('"+r+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const r of [authorityOwner,authorityCaller]){
  assert.equal(sql("select not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication) from pg_roles where rolname='"+r+"';"),'t');
  assert.equal(sql("select count(*) from pg_auth_members m join pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname='"+r+"';"),'0');
  assert.equal(sql("select has_schema_privilege('"+r+"','private','CREATE');"),'f');
 }
 for(const n of [320,321,322,323])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 assert.throws(()=>sql(authorityTx+"set local role "+authorityCaller+";"+applyAuthority(320)+'commit;'));
 outcome(owner,applyAuthority(320),'f');
 assert.equal(revocations(320),'0');
 const asAuthority=authorityTx+"set local role "+authorityOwner+";";
 assert.throws(()=>sql(asAuthority+"update private.telegram_confirmation_challenges set revoked_at=clock_timestamp() where challenge_id='"+confirmation(320)+"';commit;"));
 assert.throws(()=>sql(asAuthority+"update private.telegram_confirmation_challenges set consumed_at=clock_timestamp();commit;"));
 assert.throws(()=>sql(asAuthority+"select signature from private.telegram_authority_revocations;commit;"));
 assert.throws(()=>sql(asAuthority+"select * from private.telegram_approval_evidence;commit;"));
 outcome(asAuthority,authorityCancel(320),'t','rollback;');assert.equal(revocations(320),'0');
 outcome(authorityTx,applyAuthority(320),'t');assert.equal(revocations(320),'1');
 outcome(owner,writeApproval(320,320,digest,signedExpiry),'f');
 outcome(authorityTx,applyAuthority(320),'f');
 outcome(owner,writeApproval(321,321,digest,signedExpiry),'t');
 const authorityRace=await race(authorityTx+applyAuthority(321),owner+consumeApproval(321),'denied');assert.ok(authorityRace.split('\n').includes('t'));assert.equal(confirmationCount(321),'0');
 outcome(owner,writeApproval(322,322,digest,signedExpiry),'t');outcome(owner,consumeApproval(322),'confirmed');
 outcome(authorityTx,applyAuthority(322),'f');assert.equal(confirmationCount(322),'1');
 outcome(authorityTx,applyAuthority(323,323,employer,es),'f');assert.equal(revocations(323),'0');
 console.log('PASS Telegram isolated authority revocation capability: closed caller, cancellation-only owner, no participant claims, rollback and competing consumption');

 sql(read('database/review/telegram-authority-revocation-receipt.sql'));
 const authorityReceiptOwner='pkaa_tg_authority_receipt_owner',authorityReceiptCaller='pkaa_telegram_authority_receipt';
 const authorityReceiptSignature='telegram_read_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 const authorityLookupSignature=authorityReceiptSignature.replace('telegram_read_','telegram_lookup_');
 const authorityReceipt=(n,ch=n,user=candidate,sid=cs,hash=digest,at="(select authority_revoked_at from private.telegram_authority_revocations where event_id='"+revocationEvent(n)+"')")=>authorityCancel(n,ch,user,sid,hash,at).replace('telegram_record_authority_revocation','telegram_read_authority_revocation');
 const readAuthorityReceipt=(prefix,...args)=>JSON.parse(sql(prefix+authorityReceipt(...args)+'commit;').split('\n').at(-1));
 const recorded=readAuthorityReceipt(authorityTx,320);
 assert.deepEqual(recorded,{status:'revocation-recorded',eventId:revocationEvent(320),challengeId:confirmation(320),historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
 const unconfirmed=(n,ch=n)=>({status:'unconfirmed',eventId:revocationEvent(n),challengeId:confirmation(ch),historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false});
 assert.deepEqual(readAuthorityReceipt(authorityTx,320,323),unconfirmed(320,323));
 assert.deepEqual(readAuthorityReceipt(authorityTx,320,320,employer,es),unconfirmed(320));
 assert.deepEqual(readAuthorityReceipt(authorityTx,320,320,candidate,cs,"repeat('b',64)"),unconfirmed(320));
 assert.deepEqual(readAuthorityReceipt(authorityTx,320,320,candidate,cs,digest,"date_trunc('milliseconds',statement_timestamp()-interval '1 day')"),unconfirmed(320));
 assert.deepEqual(readAuthorityReceipt(authorityTx,323,323,candidate,cs,digest,"date_trunc('milliseconds',statement_timestamp())"),unconfirmed(323));
 assert.deepEqual(readAuthorityReceipt(owner,320),{status:'unavailable'});
 const at320=sql("select authority_revoked_at::text from private.telegram_authority_revocations where event_id='"+revocationEvent(320)+"';");
 const lookup=authorityReceipt(320,320,candidate,cs,digest,"'"+at320+"'::timestamptz");
 const alteredSignature=lookup.replace("repeat('a',86)","repeat('b',86)");
 assert.deepEqual(JSON.parse(sql(authorityTx+alteredSignature+'commit;').split('\n').at(-1)),unconfirmed(320));
 const readOnly=authorityTx+"set local role "+authorityReceiptOwner+";";
 assert.deepEqual(JSON.parse(sql(readOnly+lookup+'commit;').split('\n').at(-1)),recorded);
 for(const r of [...callers,...approvalOwners,...approvalCallers,authorityOwner,authorityCaller,authorityReceiptCaller]){
  for(const signature of [authorityReceiptSignature,authorityLookupSignature])assert.equal(sql("select has_function_privilege('"+r+"','private."+signature+"','EXECUTE');"),'f');
 }
 for(const r of [authorityReceiptOwner,authorityReceiptCaller]){
  assert.equal(sql("select count(*) from pg_auth_members m join pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname='"+r+"';"),'0');
  assert.equal(sql("select has_function_privilege('"+r+"','private."+authorityWrapper+"','EXECUTE');"),'f');
 }
 assert.throws(()=>sql(authorityTx+"set local role "+authorityReceiptCaller+";"+lookup+'commit;'));
 assert.throws(()=>sql(readOnly+"update private.telegram_confirmation_challenges set revoked_at=clock_timestamp();commit;"));
 assert.throws(()=>sql(readOnly+"delete from private.telegram_authority_revocations;commit;"));
 assert.throws(()=>sql(readOnly+"select * from auth.sessions;commit;"));
 console.log('PASS Telegram historical authority revocation receipt: exact signed event, closed read-only capability, no mutation or retry authorization');

 sql(read('database/review/telegram-authority-revocation-reservation.sql'));
 const reservationSignature='telegram_reserve_authority_delivery(uuid,uuid,text)';
 const reservationDigest="'"+'a'.repeat(64)+"'";
 const reserveDelivery=(n,ch=n,hash=reservationDigest)=>"select private.telegram_reserve_authority_delivery('"+revocationEvent(n)+"','"+confirmation(ch)+"',"+hash+")->>'status';";
 const reservationCount=n=>sql("select count(*) from private.telegram_authority_delivery_reservations where event_id='"+revocationEvent(n)+"';");
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.telegram_authority_delivery_reservations'::regclass;"),'t');
 for(const r of [...callers,...approvalOwners,...approvalCallers,authorityOwner,authorityCaller,authorityReceiptOwner,authorityReceiptCaller]){
  assert.equal(sql("select has_function_privilege('"+r+"','private."+reservationSignature+"','EXECUTE');"),'f');
  assert.equal(sql("select has_any_column_privilege('"+r+"','private.telegram_authority_delivery_reservations','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+r+"','private.telegram_authority_delivery_reservations','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 outcome(authorityTx,reserveDelivery(340),'reserved','rollback;');assert.equal(reservationCount(340),'0');
 outcome(authorityTx,reserveDelivery(340),'reserved');assert.equal(reservationCount(340),'1');
 outcome(authorityTx,reserveDelivery(340),'existing');
 outcome(authorityTx,reserveDelivery(340,341),'conflict');
 outcome(authorityTx,reserveDelivery(340,340,"repeat('b',64)"),'conflict');
 outcome(authorityTx,reserveDelivery(341,340),'conflict');assert.equal(reservationCount(341),'0');
 outcome(owner,reserveDelivery(342),'unavailable');assert.equal(reservationCount(342),'0');
 outcome(authorityTx,reserveDelivery(342,342,"'invalid'"),'unavailable');
 outcome("begin isolation level repeatable read;",reserveDelivery(342),'unavailable');
 const reservationRace=await race(authorityTx+reserveDelivery(343),authorityTx+reserveDelivery(343),'existing');assert.ok(reservationRace.split('\n').includes('reserved'));assert.equal(reservationCount(343),'1');
 const replacementRace=await race(authorityTx+reserveDelivery(344),authorityTx+reserveDelivery(345,344),'conflict');assert.ok(replacementRace.split('\n').includes('reserved'));assert.equal(reservationCount(345),'0');
 const digestRace=await race(authorityTx+reserveDelivery(346),authorityTx+reserveDelivery(346,346,"repeat('b',64)"),'conflict');assert.ok(digestRace.split('\n').includes('reserved'));assert.equal(reservationCount(346),'1');
 outcome(owner,createChallenge(347,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 outcome(authorityTx,reserveDelivery(347),'reserved');
 sql("delete from private.telegram_confirmation_challenges where challenge_id='"+confirmation(347)+"';");
 outcome(authorityTx,reserveDelivery(347),'existing');outcome(authorityTx,reserveDelivery(348,347),'conflict');
 console.log('PASS Telegram immutable authority delivery reservation: rollback, exact duplicates, replacement denial, concurrent admission and deletion survival');

 sql(read('database/review/telegram-authority-revocation-reservation-capability.sql'));
 const reservationOwner='pkaa_tg_authority_reserve_owner',reservationCaller='pkaa_telegram_authority_reserve';
 const reservationWrapper='telegram_admit_authority_delivery(uuid,uuid,text)';
 const admitReservation=(...args)=>reserveDelivery(...args).replace('telegram_reserve_authority_delivery','telegram_admit_authority_delivery');
 for(const r of [...callers,...approvalOwners,...approvalCallers,authorityOwner,authorityCaller,authorityReceiptOwner,authorityReceiptCaller,reservationCaller]){
  for(const sig of [reservationSignature,reservationWrapper])assert.equal(sql("select has_function_privilege('"+r+"','private."+sig+"','EXECUTE');"),'f');
  assert.equal(sql("select has_any_column_privilege('"+r+"','private.telegram_authority_delivery_reservations','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+r+"','private.telegram_authority_delivery_reservations','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 const asReservation=authorityTx+"set local role "+reservationOwner+";";
 assert.throws(()=>sql(authorityTx+"set local role "+reservationCaller+";"+admitReservation(350)+'commit;'));
 outcome(owner,admitReservation(350),'unavailable');assert.equal(reservationCount(350),'0');

 // Each individual participant claim setting must close authority admission,
 // even without a full JWT. Exercise the real restricted owner wrapper.
 for(const [setting,value] of [['request.jwt.claims','{}'],['request.jwt.claim.sub',candidate],['request.jwt.claim.role','authenticated']]){
  outcome(asReservation+"set local "+setting+"='"+value+"';",admitReservation(350),'unavailable');
  assert.equal(reservationCount(350),'0');
 }
 for(const isolation of ['repeatable read','serializable']){
  outcome("begin isolation level "+isolation+";set local role "+reservationOwner+";",admitReservation(350),'unavailable');
  assert.equal(reservationCount(350),'0');
 }

 outcome(asReservation,admitReservation(350),'reserved','rollback;');assert.equal(reservationCount(350),'0');
 outcome(authorityTx,admitReservation(350),'reserved');
 outcome(authorityTx,admitReservation(350),'existing');
 outcome(authorityTx,admitReservation(351,350),'conflict');
 assert.throws(()=>sql(asReservation+"update private.telegram_authority_delivery_reservations set delivery_digest=repeat('b',64);commit;"));
 assert.throws(()=>sql(asReservation+"delete from private.telegram_authority_delivery_reservations;commit;"));
 assert.throws(()=>sql(asReservation+"select * from private.telegram_confirmation_challenges;commit;"));
 assert.throws(()=>sql(asReservation+applyAuthority(323)+'commit;'));
 const restrictedReservationRace=await race(authorityTx+admitReservation(352),authorityTx+admitReservation(352),'existing');assert.ok(restrictedReservationRace.split('\n').includes('reserved'));assert.equal(reservationCount(352),'1');
 console.log('PASS Telegram restricted authority reservation capability: no runtime grants, immutable ledger, independent owner, concurrency');

 sql(read('database/review/telegram-authority-proof-revocation.sql'));
 const downstreamSignature='telegram_record_downstream_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 const downstream=(...args)=>authorityCancel(...args).replace('telegram_record_authority_revocation','telegram_record_downstream_revocation');
 const downstreamCount=n=>sql("select count(*) from private.telegram_authority_downstream_revocations where event_id='"+revocationEvent(n)+"';");
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.telegram_authority_downstream_revocations'::regclass;"),'t');
 for(const r of [...callers,...approvalOwners,...approvalCallers,authorityOwner,authorityCaller,authorityReceiptOwner,authorityReceiptCaller,reservationOwner,reservationCaller]){
  assert.equal(sql("select has_function_privilege('"+r+"','private."+downstreamSignature+"','EXECUTE');"),'f');
  assert.equal(sql("select has_any_column_privilege('"+r+"','private.telegram_authority_downstream_revocations','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+r+"','private.telegram_authority_downstream_revocations','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 for(const n of [360,361,362,363])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
 outcome(authorityTx,downstream(360),'f');
 for(const n of [360,361,362]){outcome(owner,writeApproval(n,n,digest,signedExpiry),'t');outcome(owner,consumeApproval(n),'confirmed');}
 outcome(owner,downstream(360),'f');
 outcome(authorityTx,downstream(360,360,employer,es),'f');
 outcome(authorityTx,downstream(360,360,candidate,cs,"repeat('b',64)"),'f');
 outcome(authorityTx,downstream(360).replace("'synthetic-authority'","'foreign-authority'"),'f');
 outcome(authorityTx,downstream(360,360,candidate,cs,digest,"date_trunc('milliseconds',statement_timestamp()+interval '1 minute')"),'f');
 outcome(authorityTx,downstream(360),'t','rollback;');assert.equal(downstreamCount(360),'0');
 outcome(authorityTx,downstream(360),'t');assert.equal(downstreamCount(360),'1');
 assert.equal(confirmationCount(360),'1');
 outcome(authorityTx,downstream(360),'f');outcome(authorityTx,downstream(361,360),'f');
 outcome(authorityTx,downstream(360,361),'f');
 outcome(authorityTx,applyAuthority(363),'t');outcome(authorityTx,downstream(363),'f');
 const downstreamRace=await race(authorityTx+downstream(362),authorityTx+downstream(362),'f');assert.ok(downstreamRace.split('\n').includes('t'));assert.equal(downstreamCount(362),'1');assert.equal(confirmationCount(362),'1');
 console.log('PASS Telegram downstream authority revocation marker: exact consumed evidence, historical preservation, rollback, replay and closed access');

 sql(read('database/review/telegram-evidence-bound-proof-issuance.sql'));
 const boundIssue=(...args)=>issueQuery(...args).replace('telegram_issue_reauthentication_proof','telegram_issue_evidence_bound_proof');
 const boundIssueSignature='telegram_issue_evidence_bound_proof(uuid,uuid,text,text,text,uuid,uuid)';
 const provenanceCount=n=>sql("select count(*) from private.telegram_evidence_bound_proof_provenance where proof_id='"+proof(n)+"';");
 const providerUnused=n=>sql("select consumed_at is null from private.telegram_provider_reauth_events where event_id='"+event(n)+"';");
 const confirmationUnused=n=>sql("select consumed_at is null from private.telegram_operation_confirmations where confirmation_id='"+confirmation(n)+"';");
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.telegram_evidence_bound_proof_provenance'::regclass;"),'t');
 for(const r of [...callers,...approvalOwners,...approvalCallers,authorityOwner,authorityCaller,authorityReceiptOwner,authorityReceiptCaller,reservationOwner,reservationCaller]){
  assert.equal(sql("select has_function_privilege('"+r+"','private."+boundIssueSignature+"','EXECUTE');"),'f');
  assert.equal(sql("select has_any_column_privilege('"+r+"','private.telegram_evidence_bound_proof_provenance','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('"+r+"','private.telegram_evidence_bound_proof_provenance','DELETE,TRUNCATE,TRIGGER');"),'f');
 }
 for(const n of [370,371,372,373,374]){
  outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
  outcome(owner,writeEvidence(n),'t');
  outcome(owner,writeApproval(n,n,digest,signedExpiry),'t');
  if(n!==374)outcome(owner,consumeApproval(n),'confirmed');
 }
 outcome(owner,boundIssue(374),'denied');assert.equal(providerUnused(374),'t');
 outcome(owner,boundIssue(370,370,370,"repeat('b',64)"),'denied');
 outcome(owner,boundIssue(370),'issued','rollback;');assert.equal(provenanceCount(370),'0');assert.equal(providerUnused(370),'t');assert.equal(confirmationUnused(370),'t');
 outcome(owner,boundIssue(370),'issued');
 assert.equal(provenanceCount(370),'1');assert.equal(providerUnused(370),'f');assert.equal(confirmationUnused(370),'f');
 assert.equal(sql("select p.expires_at<=a.expires_at and p.expires_at<=c.expires_at and v.approval_reference=a.approval_reference and v.provider_event_id='"+event(370)+"' from private.telegram_evidence_bound_proof_provenance v join private.telegram_reauthentication_proofs p using(proof_id) join private.telegram_approval_evidence a on a.approval_reference=v.approval_reference join private.telegram_operation_confirmations c on c.confirmation_id=v.challenge_id where p.proof_id='"+proof(370)+"';"),'t');
 outcome(owner,boundIssue(375,370,370),'denied');assert.equal(provenanceCount(375),'0');
 outcome(authorityTx,downstream(371),'t');outcome(owner,boundIssue(371),'denied');assert.equal(providerUnused(371),'t');assert.equal(confirmationUnused(371),'t');
 const revokedBeforeIssue=await race(authorityTx+downstream(372),owner+boundIssue(372),'denied');assert.ok(revokedBeforeIssue.split('\n').includes('t'));assert.equal(provenanceCount(372),'0');assert.equal(providerUnused(372),'t');
 const issuedBeforeRevoke=await race(owner+boundIssue(373),authorityTx+downstream(373),'t');assert.ok(issuedBeforeRevoke.split('\n').includes('issued'));assert.equal(provenanceCount(373),'1');assert.equal(downstreamCount(373),'1');
 // Subsequent consumption must inspect the downstream marker; this fixture
 // intentionally does not invoke legacy proof consumption.
 console.log('PASS Telegram evidence-bound proof issuance: exact provenance, signed expiry, atomic rollback, replay denial and downstream revocation ordering');





 // A receipt is historical evidence only. Observe the same exact event from
 // a separate read-only connection before and after writer closure.
 for(const [n,closure] of [[324,'rollback'],[325,'commit']]){
  outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
  // Choose the signed fixture time after issuance; do not recompute it per read.
  const stamp=sql("select date_trunc('milliseconds',clock_timestamp()+interval '1 millisecond')::text from pg_sleep(0.01);");
  assert.match(stamp,/^[0-9:+. -]+$/);
  const at="'"+stamp+"'::timestamptz";
  const exactLookup=authorityReceipt(n,n,candidate,cs,digest,at);
  const readTransaction="begin isolation level read committed read only;set local statement_timeout='3s';set local role "+authorityReceiptOwner+";";
  const observe=()=>JSON.parse(sql(readTransaction+exactLookup+'rollback;').split('\n').at(-1));
  assert.deepEqual(observe(),unconfirmed(n));
  const writer=connection('pkaa_tg_receipt_writer');
  try{
   writer.send(authorityTx+applyAuthority(n,n,candidate,cs,digest,at)+"select 'RECEIPT_WRITER_HELD';");
   await until(()=>writer.output().includes('RECEIPT_WRITER_HELD'),'Cancellation writer did not reach barrier');
   assert.ok(writer.output().split('\n').includes('t'),'Cancellation not staged');
   // Must return without waiting for the writer or observing its uncommitted row.
   assert.deepEqual(observe(),unconfirmed(n));
   assert.equal(revocations(n),'0');
   writer.send(closure+';');writer.end();
   const closed=await writer.done;assert.equal(closed.code,0,closed.err);
   assert.deepEqual(observe(),closure==='commit'?{...unconfirmed(n),status:'revocation-recorded'}:unconfirmed(n));
   assert.equal(revocations(n),closure==='commit'?'1':'0');
   assert.equal(sql("select revoked_at is not null from private.telegram_confirmation_challenges where challenge_id='"+confirmation(n)+"';"),closure==='commit'?'t':'f');
   assert.equal(confirmationCount(n),'0');
  }finally{writer.child.kill();}
 }
 console.log('PASS Telegram authority receipt MVCC visibility: read-only separate connection, no dirty receipt, rollback and commit distinction');

 // Exercise the actual signed writer and receipt adapters on independent
 // pinned connections. Fixture-only grants follow all closed-role assertions.
 {
  const {generateKeyPairSync,sign}=await import('node:crypto');
  const {connectFixturePsql}=await import('./communication-fixture-psql.mjs');
  const {createTelegramAuthorityRevocationStore}=await import('../server/proposals/telegram-authority-revocation-store.mjs');
  const {createTelegramAuthorityRevocationReceiptStore}=await import('../server/proposals/telegram-authority-revocation-receipt-store.mjs');
  const {createTelegramAuthorityReservationStore}=await import('../server/proposals/telegram-authority-reservation-store.mjs');
  const {createTelegramAuthorityDeliveryOrchestrator}=await import('../server/proposals/telegram-authority-delivery-orchestrator.mjs');
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const issuer='synthetic-authority-e2e',audience='pkaajobs.telegram.authority-revocation.v1';
  const roles=[[authorityCaller,'pkaa_fixture_tg_authority_revoke',authorityWrapper],[authorityReceiptCaller,'pkaa_fixture_tg_authority_receipt',authorityReceiptSignature],[reservationCaller,'pkaa_fixture_tg_authority_reserve',reservationWrapper]];
  assert.equal(sql("select current_database()='pkaa_communication_fixture' and current_user='postgres';"),'t');
  for(const [cap,login,routine] of roles){
   assert.equal(sql("select to_regrole('"+login+"') is null;"),'t');
   assert.equal(sql("select has_function_privilege('"+cap+"','private."+routine+"','EXECUTE');"),'f');
  }
  sql("begin;"+roles.map(([cap,login,routine])=>"create role "+login+" login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls; grant "+cap+" to "+login+" with set true,inherit false; grant usage on schema private to "+cap+"; grant execute on function private."+routine+" to "+cap+";").join('')+"commit;");
  try{
   const key=publicKey.export({type:'spki',format:'pem'});
   let writerCheckouts=0,readerCheckouts=0;
   const config={enabled:true,issuer,publicKey:key};
   const writerConnect=async()=>{writerCheckouts++;return connectFixturePsql(container,'authorityRevoke');};
   const readerConnect=async()=>{readerCheckouts++;return connectFixturePsql(container,'authorityReceipt');};
   const writer=createTelegramAuthorityRevocationStore({...config,expectedLogin:roles[0][1],connect:writerConnect});
   const reader=createTelegramAuthorityRevocationReceiptStore({...config,expectedLogin:roles[1][1],connect:readerConnect});
   // Reserve a separate ID range for signed adapter scenarios; never reuse
   // earlier challenge, revocation, reservation or downstream proof evidence.
   async function signedFixture(n){
    assert.equal(sql("select count(*) from private.telegram_confirmation_challenges where challenge_id='"+confirmation(n)+"';"),'0','Signed fixture challenge ID must be fresh');
    assert.equal(reservationCount(n),'0','Signed fixture reservation ID must be fresh');
    assert.equal(revocations(n),'0','Signed fixture revocation ID must be fresh');
    outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
    await delay(15);
    const revokedAt=Number(sql("select floor(extract(epoch from clock_timestamp())*1000)::bigint;"));
    assert.ok(Number.isSafeInteger(revokedAt));
    const event={issuer,audience,eventId:revocationEvent(n),challengeId:confirmation(n),userId:candidate,sessionId:cs,role:'candidate',operation:'unlink',operationDigest:fixtureDigest,source:'authority-challenge-cancellation',revokedAt};
    const keys=['issuer','audience','eventId','challengeId','userId','sessionId','role','operation','operationDigest','source','revokedAt'];
    return {event,signature:sign(null,Buffer.from(JSON.stringify([audience,...keys.map(k=>event[k])]),'utf8'),privateKey).toString('base64url')};
   }
   const envelope=await signedFixture(1350);
   assert.deepEqual(await reader.lookup(envelope),unconfirmed(1350));
   const altered={...envelope,event:{...envelope.event,operation:'link'}};
   const before=[writerCheckouts,readerCheckouts];
   assert.deepEqual(await writer.apply(altered),{status:'denied'});
   assert.deepEqual(await reader.lookup(altered),{status:'unavailable'});
   assert.deepEqual([writerCheckouts,readerCheckouts],before);
   assert.deepEqual(await writer.apply(envelope),{status:'recorded',eventId:revocationEvent(1350),challengeId:confirmation(1350)});
   assert.deepEqual(await reader.lookup(envelope),{...unconfirmed(1350),status:'revocation-recorded'});
   assert.deepEqual(await writer.apply(envelope),{status:'unconfirmed'});
   assert.equal(revocations(1350),'1');assert.equal(confirmationCount(1350),'0');
   const uncertainEnvelope=await signedFixture(1351);
   // Simulate lost acknowledgement only AFTER a real committed transaction.
   const uncertainWriter=createTelegramAuthorityRevocationStore({...config,expectedLogin:roles[0][1],connect:async()=>{
    const client=await writerConnect();
    return {query:async(q,p)=>{const result=await client.query(q,p);if(q==='commit')throw Error('Synthetic lost acknowledgement');return result;},release:discard=>client.release(discard)};
   }});
   assert.deepEqual(await uncertainWriter.apply(uncertainEnvelope),{status:'uncertain'});
   assert.deepEqual(await reader.lookup(uncertainEnvelope),{...unconfirmed(1351),status:'revocation-recorded'});
   assert.equal(revocations(1351),'1');assert.equal(confirmationCount(1351),'0');
   // Supplying the wrong fixed capability cannot open the read boundary.
   const wrongReader=createTelegramAuthorityRevocationReceiptStore({...config,expectedLogin:roles[0][1],connect:writerConnect});
   assert.deepEqual(await wrongReader.lookup(envelope),{status:'unavailable'});

   // All three real adapters, each on a distinct fixed-capability connection.
   // No retry or replacement may dispatch after a reservation is committed.
   const reserveConnect=()=>connectFixturePsql(container,'authorityReserve');
   const reservation=createTelegramAuthorityReservationStore({...config,expectedLogin:roles[2][1],connect:reserveConnect});
   const flow=(res=reservation,cancel=writer)=>createTelegramAuthorityDeliveryOrchestrator({...config,reservation:res,cancellation:cancel,receipt:reader});
   const projected=status=>({status,retryAuthorized:false});
   const assertState=(n,reserved,revoked)=>{
    assert.equal(reservationCount(n),String(reserved));assert.equal(revocations(n),String(revoked));assert.equal(confirmationCount(n),'0');
   };
   let dispatches=0;
   const countedWriter={apply:async signed=>{dispatches++;return writer.apply(signed);}};
   const delivery=flow(reservation,countedWriter);
   const concurrent=await signedFixture(1360);
   const outcomes=await Promise.all([delivery.deliver(concurrent),delivery.deliver(concurrent)]);
   assert.ok(outcomes.some(v=>v.status==='revocation-recorded'));
   for(const v of outcomes){assert.ok(['revocation-recorded','unconfirmed'].includes(v.status));assert.equal(v.retryAuthorized,false);}
   assert.equal(dispatches,1);assertState(1360,1,1);
   assert.deepEqual(await delivery.deliver(concurrent),projected('revocation-recorded'));assert.equal(dispatches,1);
   // Even a separately signed replacement event for the same challenge is denied.
   const replacement={...concurrent.event,eventId:revocationEvent(1364)};
   const signingKeys=['issuer','audience','eventId','challengeId','userId','sessionId','role','operation','operationDigest','source','revokedAt'];
   const replacementEnvelope={event:replacement,signature:sign(null,Buffer.from(JSON.stringify([audience,...signingKeys.map(k=>replacement[k])]),'utf8'),privateKey).toString('base64url')};
   assert.deepEqual(await delivery.deliver(replacementEnvelope),projected('conflict'));
   assert.equal(dispatches,1);assertState(1364,0,0);
   // Reservation committed but acknowledgement lost: no write may follow,
   // including a later delivery through a newly constructed orchestrator.
   const lost=await signedFixture(1361);
   const lostReservation=createTelegramAuthorityReservationStore({...config,expectedLogin:roles[2][1],connect:async()=>{
    const client=await reserveConnect();
    return {query:async(q,p)=>{const result=await client.query(q,p);if(q==='commit')throw Error('Synthetic lost reservation acknowledgement');return result;},release:discard=>client.release(discard)};
   }});
   assert.deepEqual(await flow(lostReservation,countedWriter).deliver(lost),projected('unconfirmed'));
   assert.equal(dispatches,1);assertState(1361,1,0);
   assert.deepEqual(await flow(reservation,countedWriter).deliver(lost),projected('unconfirmed'));
   assert.equal(dispatches,1);assertState(1361,1,0);
   // Cancellation committed but acknowledgement lost: recover the receipt,
   // not a second cancellation. The original reservation remains immutable.
   const lostWrite=await signedFixture(1362);
   let uncertainDispatches=0;
   const countedUncertain={apply:async signed=>{uncertainDispatches++;return uncertainWriter.apply(signed);}};
   assert.deepEqual(await flow(reservation,countedUncertain).deliver(lostWrite),projected('revocation-recorded'));
   assert.deepEqual(await flow(reservation,countedUncertain).deliver(lostWrite),projected('revocation-recorded'));
   assert.equal(uncertainDispatches,1);assertState(1362,1,1);
   // A different capability cannot reserve a new event.
   const wrong=await signedFixture(1363);
   const wrongReserve=createTelegramAuthorityReservationStore({...config,expectedLogin:roles[0][1],connect:writerConnect});
   assert.deepEqual(await flow(wrongReserve,countedWriter).deliver(wrong),projected('unavailable'));
   assert.equal(dispatches,1);assertState(1363,0,0);
   console.log('PASS Telegram durable delivery orchestration against real PostgreSQL: concurrent dispatch, immutable reservation, lost acknowledgements and read-only recovery');

  }finally{
   sql("begin;"+roles.map(([cap,login,routine])=>"revoke execute on function private."+routine+" from "+cap+"; revoke usage on schema private from "+cap+"; revoke "+cap+" from "+login+"; drop role "+login+";").join('')+"commit;");
   for(const [cap,login,routine] of roles){
    assert.equal(sql("select to_regrole('"+login+"') is null;"),'t');
    assert.equal(sql("select has_function_privilege('"+cap+"','private."+routine+"','EXECUTE') or has_schema_privilege('"+cap+"','private','USAGE');"),'f');
   }
  }
  console.log('PASS Telegram signed authority end-to-end: restricted checkout, real commit, replay denial, lost acknowledgement reconciliation, fixture grants removed');
 }

 // Monitoring is intentionally closed to all runtime roles; this privileged
 // fixture exercises aggregate semantics only, not founder authorization.
 {
  sql(read('database/review/telegram-authority-delivery-monitoring.sql'));
  const monitorSignature='telegram_authority_delivery_summary(timestamptz,timestamptz)';
  const summary=(from,to)=>"select private.telegram_authority_delivery_summary("+from+","+to+");";
  const runSummary=(from,to)=>JSON.parse(sql("begin read only;"+summary(from,to)+"rollback;").split('\n').at(-1));
  const before=sql("select clock_timestamp()::text;");
  assert.match(before,/^[0-9:+. -]+$/);
  const from="'"+before+"'::timestamptz";
  for(const n of [1370,1371,1373])outcome(owner,createChallenge(n,undefined,"statement_timestamp()+interval '2 minutes'"),'created');
  outcome(authorityTx,admitReservation(1370),'reserved');
  outcome(authorityTx,applyAuthority(1370),'t');
  outcome(authorityTx,admitReservation(1371),'reserved');
  outcome(authorityTx,admitReservation(1372,1373),'reserved');
  outcome(authorityTx,applyAuthority(1373),'t');
  const expected={status:'observed',reservationCount:3,matchingMarkerCount:1,conflictingMarkerCount:1,unresolvedCount:1,historicalReceiptVerified:false,retryAuthorized:false,accountChangeConfirmed:false};
  const end="statement_timestamp()";
  assert.deepEqual(runSummary(from,end),expected);
  assert.deepEqual(runSummary(from,end),expected);
  for(const n of [1370,1371,1372])assert.equal(reservationCount(n),'1');
  assert.equal(revocations(1370),'1');assert.equal(revocations(1371),'0');assert.equal(revocations(1372),'0');assert.equal(revocations(1373),'1');
  for(const n of [1370,1371,1373])assert.equal(confirmationCount(n),'0');
  assert.deepEqual(runSummary("statement_timestamp()-interval '2 days'","statement_timestamp()-interval '2 days'+interval '1 hour'"),{...expected,reservationCount:0,matchingMarkerCount:0,conflictingMarkerCount:0,unresolvedCount:0});
  for(const [a,b] of [['null',end],[end,end],["statement_timestamp()-interval '25 hours'",end],[from,"statement_timestamp()+interval '1 minute'"],["'-infinity'::timestamptz",end]])assert.deepEqual(runSummary(a,b),{status:'unavailable'});
  assert.deepEqual(JSON.parse(sql(owner+summary(from,end)+'rollback;').split('\n').at(-1)),{status:'unavailable'});
  for(const role of [...callers,...approvalOwners,...approvalCallers,authorityOwner,authorityCaller,authorityReceiptOwner,authorityReceiptCaller,reservationOwner,reservationCaller]){
   assert.equal(sql("select has_function_privilege('"+role+"','private."+monitorSignature+"','EXECUTE');"),'f');
  }
  console.log('PASS Telegram closed authority recovery monitoring: bounded aggregate counts, explicit non-authorization, participant and runtime role denial');

  // Install the aggregate-only review capability after proving the raw
  // summary is closed. No grants to the runtime caller in the proposal.
  sql(read('database/review/telegram-authority-delivery-monitoring-capability.sql'));
  const monitorOwner='pkaa_tg_authority_monitor_owner',monitorCaller='pkaa_telegram_authority_monitor';
  const monitorWrapper='telegram_read_authority_delivery_summary(timestamptz,timestamptz)';
  const wrapped=summary(from,end).replace('telegram_authority_delivery_summary','telegram_read_authority_delivery_summary');
  const asMonitor="begin read only;set local role "+monitorOwner+";";
  assert.deepEqual(JSON.parse(sql(asMonitor+wrapped+'rollback;').split('\n').at(-1)),expected);
  assert.throws(()=>sql("begin;set local role "+monitorCaller+";"+wrapped+"rollback;"));
  for(const query of ["select delivery_digest from private.telegram_authority_delivery_reservations;","select signature from private.telegram_authority_revocations;","select * from auth.sessions;",applyAuthority(371),admitReservation(371)]){
   assert.throws(()=>sql("begin;set local role "+monitorOwner+";"+query+"rollback;"));
  }
  for(const query of ["update private.telegram_authority_delivery_reservations set reserved_at=clock_timestamp();","delete from private.telegram_authority_revocations;"]){
   assert.throws(()=>sql("begin;set local role "+monitorOwner+";"+query+"rollback;"));
  }
  for(const role of [...callers,...approvalOwners,...approvalCallers,authorityOwner,authorityCaller,authorityReceiptOwner,authorityReceiptCaller,reservationOwner,reservationCaller,monitorCaller]){
   for(const signature of [monitorWrapper,monitorSignature])assert.equal(sql("select has_function_privilege('"+role+"','private."+signature+"','EXECUTE');"),'f');
  }
  assert.equal(sql("select count(*) from pg_auth_members m join pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname in ('"+monitorOwner+"','"+monitorCaller+"');"),'0');
  assert.deepEqual(runSummary(from,end),expected);
  console.log('PASS Telegram restricted authority monitoring capability: aggregate only, no evidence secrets, no mutation, no runtime grants');

 }





























}

await race(c+lock(cs,'candidate'),"begin;set local lock_timeout='12s';delete from auth.sessions where id='"+cs+"';");
assert.throws(()=>sql(c+lock(cs,'candidate')+'commit;'));
console.log('PASS concurrent session deletion waits for live lock; subsequent session denied');

// Execute the actual router, client adapters and SQL on pinned connections.
// Synthetic credentials and Auth rows; not real provider-issued authentication.
sql("create or replace function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('fixture.actor',true),''))::uuid$$;insert into auth.sessions(id,user_id,created_at) values('"+cs+"','"+candidate+"',now()-interval '1 day');delete from public.application_message_blocks;");
const {connectFixturePsql}=await import('./communication-fixture-psql.mjs');
const {createIntegratedCommunication}=await import('../server/proposals/integrated-communication.mjs');
const {createApplicationMessagingClient}=await import('../client/proposals/application-messaging-client.mjs');
const {createApplicationInboxClient}=await import('../client/proposals/application-inbox-client.mjs');
const {createApplicationModerationClient}=await import('../client/proposals/application-moderation-dashboard.mjs');
const origin='https://review.example.invalid',token='synthetic.fixture.token';
let actor=employer,sid=es,role='employer',generation=1;
const sessionScope=()=>({ownerId:actor,sessionId:sid,role,verified:true,anonymous:false});
const router=createIntegratedCommunication({enabled:true,origin,features:{thread:true,submit:true,inbox:true,read:true,safety:true,receipt:true,moderationList:true,moderationEvidence:true,moderationResolve:true,moderationAudit:true},
 connectParticipant:()=>connectFixturePsql(container,'participant'),connectModerator:()=>connectFixturePsql(container,'moderator'),
 verifyCredential:async credential=>{assert.equal(credential,token);return {sub:actor,session_id:sid,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+60};},
 verifySession:async credential=>{assert.equal(credential,token);return sessionScope();},durableAdmission:true});
const request=(path,body)=>router(new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)}));
const clientConfig={enabled:true,origin,getSession:()=>({owner:actor,generation,role,verified:true,verifiedAdmin:role==='admin',accessToken:token}),ensureSession:async()=>{},fetchImpl:(url,options)=>router(new Request(url,{...options,headers:{...options.headers,origin}}))};
const chat=createApplicationMessagingClient({...clientConfig,newId:()=>id('7',generation)});
const inbox=createApplicationInboxClient(clientConfig);
const sent=await chat.send({applicationId:app,body:'Real fixture employer reply'}),incoming=sent.message;
const receiptPath='/communication/application-receipt',receiptInput={applicationId:app,requestId:sent.requestId};
const receiptResult=await request(receiptPath,receiptInput);assert.equal(receiptResult.status,200);
assert.deepEqual(await receiptResult.json(),{status:'recorded',...receiptInput,messageId:incoming.id,deliveryConfirmed:false,readConfirmed:false});
assert.equal((await request(receiptPath,{...receiptInput,body:'unexpected'})).status,400);
assert.equal(incoming.sender_id,employer);
actor=candidate;sid=cs;role='candidate';generation++;
const otherReceipt=await request(receiptPath,receiptInput);assert.equal(otherReceipt.status,200);assert.deepEqual(await otherReceipt.json(),{status:'unconfirmed',...receiptInput,messageId:null,deliveryConfirmed:false,readConfirmed:false});
const history=await chat.thread({applicationId:app});
assert.equal(history.participantId,employer);assert.ok(history.messages.some(m=>m.id===incoming.id));
assert.equal((await inbox.list()).rows[0].unread_count,1);
assert.equal((await inbox.markVisibleRead(history)).marked,1);
assert.equal((await inbox.list()).rows[0].unread_count,0);
const safety='/communication/application-safety';
assert.equal((await request(safety,{applicationId:app,action:'block'})).status,200);
assert.equal((await request('/communication/application-messages',{applicationId:app,requestId:id('7',9),body:'Blocked fixture send'})).status,403);
assert.equal((await request(safety,{applicationId:app,action:'unblock'})).status,200);
const reportResponse=await request(safety,{applicationId:app,action:'report',messageId:incoming.id,category:'spam',reason:'Synthetic report'});
assert.equal(reportResponse.status,200);const reportId=(await reportResponse.json()).reportId;
assert.equal((await request('/communication-admin/reports',{status:null,category:null,before:null,limit:25})).status,403);
actor=admin;sid=as;role='admin';generation++;
assert.equal((await request(receiptPath,receiptInput)).status,403);
const mod=createApplicationModerationClient(clientConfig);
assert.equal((await mod('list',{status:null,category:null,before:null,limit:25})).rows[0].id,reportId);
assert.equal((await mod('evidence',{reportId})).message.body,incoming.body);
assert.equal((await mod('resolve',{reportId,decision:'resolved',reason:'Synthetic review',confirmation:true})).event.decision,'resolved');
assert.equal((await mod('audit',{reportId})).event.reviewer_id,admin);
assert.equal((await request('/communication/application-inbox',{before:null,limit:25})).status,403);
assert.equal(sql("select count(*) from public.application_message_report_events where report_id='"+reportId+"';"),'1');
console.log('PASS real PostgreSQL communication router/client integration with synthetic Auth and pinned capability connections');

 // Exercise quota boundary and concurrency with real separate transactions.
 // Seed only this disposable fixture, not a provider database.
 const anotherSession=id('2',9);
 sql("insert into auth.sessions(id,user_id,created_at) values('"+anotherSession+"','"+candidate+"',now()-interval '1 day');");
 const seed="insert into private.communication_admission(actor_id,bucket,minute_slot,day_slot,minute_count,day_count) values('"+candidate+"','participant-write',floor(extract(epoch from clock_timestamp()))::bigint/60,floor(extract(epoch from clock_timestamp()))::bigint/86400,1,199) on conflict(actor_id,bucket) do update set minute_slot=excluded.minute_slot,day_slot=excluded.day_slot,minute_count=1,day_count=199;";
 sql(seed);
 const quota=(sessionId,op)=>"select private.communication_admit_participant('"+sessionId+"','candidate','"+op+"');";
 const first=await race(c+quota(cs,'application-message-submit'),session(candidate,anotherSession,'candidate')+quota(anotherSession,'application-safety-report'),'f');
 assert.ok(first.split('\n').includes('t'));
 assert.equal(sql("select day_count from private.communication_admission where actor_id='"+candidate+"' and bucket='participant-write';"),'200');
 assert.ok(sql(c+quota(cs,'application-read-mark')+'commit;').endsWith('f'));
 assert.ok(sql(c+quota(cs,'application-thread-read')+'commit;').endsWith('t'));
 assert.throws(()=>sql(c+quota(es,'application-message-submit')+'commit;'));
 assert.throws(()=>sql(c+quota(cs,'application-moderation-list')+'commit;'));
 assert.throws(()=>sql(c+"select count(*) from private.communication_admission;commit;"));
 assert.throws(()=>sql(a+quota(cs,'application-message-submit')+'commit;'));
 actor=candidate;sid=cs;role='candidate';generation++;
 const deniedQuota=await request('/communication/application-safety',{applicationId:app,action:'block'});
 assert.equal(deniedQuota.status,429);await deniedQuota.body?.cancel();
 assert.equal(sql("select count(*) from public.application_message_blocks;"),'0');
 assert.equal((await request('/communication/application-inbox',{before:null,limit:25})).status,200);
 console.log('PASS durable communication quota: concurrent final daily reservation, cross-session and cross-operation enforcement, private storage, HTTP 429 and unchanged block state');
 // Administrator quotas are separate from participant quotas and from
 // each other. Use the disposable fixture only, never a hosted account.
 actor=admin;sid=as;role='admin';generation++;
 const adminSeed=(bucket,count)=>"insert into private.communication_admission(actor_id,bucket,minute_slot,day_slot,minute_count,day_count) values('"+admin+"','"+bucket+"',floor(extract(epoch from clock_timestamp()))::bigint/60,floor(extract(epoch from clock_timestamp()))::bigint/86400,1,"+count+") on conflict(actor_id,bucket) do update set minute_slot=excluded.minute_slot,day_slot=excluded.day_slot,minute_count=1,day_count=excluded.day_count;";
 sql(adminSeed('moderator-write',99));
 const adminQuota=op=>"select private.communication_admit_moderator('"+as+"','"+op+"');";
 assert.ok(sql(a+adminQuota('application-moderation-resolve')+'commit;').endsWith('t'));
 const reviewPath='/communication-admin/decisions',reviewInput={reportId,decision:'dismissed',reason:'Synthetic quota denial',confirmation:true};
 const deniedReview=await request(reviewPath,reviewInput);
 assert.equal(deniedReview.status,429);await deniedReview.body?.cancel();
 assert.equal(sql("select status from public.application_message_reports where id='"+reportId+"';"),'resolved');
 assert.equal(sql("select count(*) from public.application_message_report_events where report_id='"+reportId+"';"),'1');
 assert.equal(sql("select day_count from private.communication_admission where actor_id='"+admin+"' and bucket='moderator-write';"),'100');
 assert.equal((await request('/communication-admin/evidence',{reportId})).status,200);
 sql(adminSeed('moderator-read',999));
 assert.ok(sql(a+adminQuota('application-moderation-audit')+'commit;').endsWith('t'));
 const deniedEvidence=await request('/communication-admin/evidence',{reportId});
 assert.equal(deniedEvidence.status,429);await deniedEvidence.body?.cancel();
 assert.equal(sql("select day_count from private.communication_admission where actor_id='"+admin+"' and bucket='moderator-read';"),'1000');
 assert.throws(()=>sql(a+adminQuota('application-message-submit')+'commit;'));
 assert.throws(()=>sql(a+"select count(*) from private.communication_admission;commit;"));
 actor=employer;sid=es;role='employer';generation++;
 assert.equal((await request('/communication/application-inbox',{before:null,limit:25})).status,200);
 console.log('PASS real moderator-write quota boundary, independent read bucket, denied evidence, unchanged moderation audit and unaffected employer');
 // Verify quota window transitions without changing system clocks or waiting.
 // Only the existing synthetic account's private quota rows are adjusted.
 const quotaRow=" where actor_id='"+admin+"' and bucket='moderator-read'";
 const epoch="floor(extract(epoch from clock_timestamp()))::bigint";
 const readCounts=()=>sql("select minute_count||':'||day_count from private.communication_admission"+quotaRow+";");
 // A past minute resets the minute count but must not reset the daily count.
 sql("update private.communication_admission set minute_slot=("+epoch+"/60)-2,day_slot="+epoch+"/86400,minute_count=60,day_count=500"+quotaRow+";");
 assert.ok(sql(a+adminQuota('application-moderation-list')+'commit;').endsWith('t'));
 assert.equal(readCounts(),'1:501');
 // A prior UTC day resets both counters even when both were exhausted.
 sql("update private.communication_admission set minute_slot=("+epoch+"/60)-2880,day_slot=("+epoch+"/86400)-2,minute_count=60,day_count=1000"+quotaRow+";");
 assert.ok(sql(a+adminQuota('application-moderation-audit')+'commit;').endsWith('t'));
 assert.equal(readCounts(),'1:1');
 // A clock regression (stored slots ahead of the current clock) must not
 // silently reset quotas or grant additional requests.
 sql("update private.communication_admission set minute_slot=("+epoch+"/60)+2880,day_slot=("+epoch+"/86400)+2,minute_count=1,day_count=1"+quotaRow+";");
 assert.ok(sql(a+adminQuota('application-moderation-evidence')+'commit;').endsWith('f'));
 assert.equal(readCounts(),'1:1');
 actor=admin;sid=as;role='admin';generation++;
 const clockDenied=await request('/communication-admin/evidence',{reportId});
 assert.equal(clockDenied.status,429);await clockDenied.body?.cancel();
 assert.equal(readCounts(),'1:1');
 console.log('PASS real quota rollover and backward clock refusal; minute/day counters reset independently and future slots fail closed');
 const {verifyCommunicationRecovery}=await import('./communication-recovery-drill.mjs');
 verifyCommunicationRecovery({container,candidate,employer,admin,candidateSession:cs,adminSession:as,applicationId:app,requestId:req});
 // Rehearse a host-local admission shutdown without changing the DB schema
 // or re-opening the old instance. An admitted receipt read is held at the
 // response boundary after its real transaction commits.
 const {createCommunicationDrainGate}=await import('../server/proposals/communication-drain-gate.mjs');
 const closedInitially=createCommunicationDrainGate({handler:()=>{throw Error('Disabled lifecycle invoked handler');}});
 const lifecycleRequest=(path,body)=>new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await closedInitially.handle(lifecycleRequest(receiptPath,receiptInput))).status,503);
 actor=employer;sid=es;role='employer';generation++;
 let finishResponse,arrived,arrivalFailed;
 const responseHeld=new Promise(r=>finishResponse=r),arrivedAtBoundary=new Promise((r,j)=>{arrived=r;arrivalFailed=j;});
 let calls=0;
 const lifecycle=createCommunicationDrainGate({enabled:true,handler:async req=>{
  calls++;
  try{const response=await router(req);arrived(response.status);await responseHeld;return response;}
  catch(e){arrivalFailed(e);throw e;}
 }});
 const inflight=lifecycle.handle(lifecycleRequest(receiptPath,receiptInput));
 // Observe early failure while waiting for the response boundary; never hang the drill.
 void inflight.catch(()=>{});
 try{
  assert.equal(await arrivedAtBoundary,200);
  const tables=['public.application_messages','public.application_message_blocks','public.application_message_reports','public.application_message_report_events','private.application_message_requests','private.application_message_reads','private.application_message_quota','private.communication_admission','public.applications','public.jobs','public.companies'];
  const fingerprint=()=>sql(tables.map(t=>"select count(*)||':'||md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),'')) from "+t+" x;").join('\n'));
  const beforeClose=fingerprint();
  let drained=false;
  const closing=lifecycle.close().then(()=>{drained=true;});
  assert.deepEqual(lifecycle.status(),{accepting:false,inFlight:1,drained:false});
  const closingAgain=lifecycle.close();
  const denied=[
   ['/communication/application-thread',{applicationId:app,before:null,limit:25}],
   ['/communication/application-messages',{applicationId:app,requestId:id('7',99),body:'Synthetic denied after shutdown'}],
   ['/communication/application-inbox',{before:null,limit:25}],
   ['/communication/application-read',{applicationId:app,messageIds:[incoming.id]}],
   [safety,{applicationId:app,action:'block'}],[receiptPath,receiptInput],
   ['/communication-admin/reports',{status:null,category:null,before:null,limit:25}],
   ['/communication-admin/evidence',{reportId}],[reviewPath,reviewInput],
   ['/communication-admin/audit',{reportId}]
  ];
  for(const [path,input] of denied){
   const response=await lifecycle.handle(lifecycleRequest(path,input));
   assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});
  }
  assert.equal(calls,1);assert.equal(drained,false);assert.equal(fingerprint(),beforeClose);
  finishResponse();
  const result=await inflight;assert.equal(result.status,200);assert.equal((await result.json()).messageId,incoming.id);
  await Promise.all([closing,closingAgain]);
  assert.deepEqual(lifecycle.status(),{accepting:false,inFlight:0,drained:true});
  assert.equal((await lifecycle.handle(lifecycleRequest(receiptPath,receiptInput))).status,503);
  assert.equal(fingerprint(),beforeClose);
  assert.equal(sql("select status from public.applications where id='"+app+"';"),'submitted');
  console.log('PASS communication shutdown: closed default, ten routes denied without admission, in-flight receipt drained, committed communication and recruitment data unchanged');
 }finally{finishResponse();await inflight.catch(()=>{});await lifecycle.close();}
 // A failed admitted handler must release the drain guard without reopening admission.
 let rejectWork;
 const failing=createCommunicationDrainGate({enabled:true,handler:()=>new Promise((_,reject)=>{rejectWork=reject;})});
 const rejectedWork=failing.handle(lifecycleRequest(receiptPath,receiptInput));
 const observedFailure=assert.rejects(rejectedWork,/Synthetic handler failure/);
 const drainedAfterFailure=failing.close();
 assert.deepEqual(failing.status(),{accepting:false,inFlight:1,drained:false});
 rejectWork(Error('Synthetic handler failure'));
 await Promise.all([observedFailure,drainedAfterFailure]);
 assert.deepEqual(failing.status(),{accepting:false,inFlight:0,drained:true});
 assert.equal((await failing.handle(lifecycleRequest(receiptPath,receiptInput))).status,503);
 console.log('PASS communication drain releases failed admitted work without retry or reopening');
 // A replacement must be separately selected; the retired host must never
 // resume admission. This tests a host-local restart, not distributed fencing.
 const recordsBeforeRestart=sql("select count(*) from public.application_messages;");
 const requestsBeforeRestart=sql("select count(*) from private.application_message_requests;");
 const auditsBeforeRestart=sql("select count(*) from public.application_message_report_events;");
 const inactiveReplacement=createCommunicationDrainGate({handler:router});
 assert.equal((await inactiveReplacement.handle(lifecycleRequest(receiptPath,receiptInput))).status,503);
 await inactiveReplacement.close();
 const replacement=createCommunicationDrainGate({enabled:true,handler:router});
 try{
  actor=employer;sid=es;role='employer';generation++;
  const recovered=await replacement.handle(lifecycleRequest(receiptPath,receiptInput));
  assert.equal(recovered.status,200);
  assert.deepEqual(await recovered.json(),{status:'recorded',...receiptInput,messageId:incoming.id,deliveryConfirmed:false,readConfirmed:false});
  assert.equal((await lifecycle.handle(lifecycleRequest(receiptPath,receiptInput))).status,503);
  actor=candidate;sid=cs;role='candidate';generation++;
  const candidateHistory=await replacement.handle(lifecycleRequest('/communication/application-thread',{applicationId:app,before:null,limit:25}));
  assert.equal(candidateHistory.status,200);
  assert.ok((await candidateHistory.json()).messages.some(m=>m.id===incoming.id));
  // Quota exhaustion survives a new host: the earlier saturated candidate
  // write bucket still denies a new block without changing the database.
  const quotaStillDenied=await replacement.handle(lifecycleRequest(safety,{applicationId:app,action:'block'}));
  assert.equal(quotaStillDenied.status,429);
  await quotaStillDenied.body?.cancel();
  assert.equal(sql("select count(*) from public.application_message_blocks;"),'0');
  assert.equal(sql("select count(*) from public.application_messages;"),recordsBeforeRestart);
  assert.equal(sql("select count(*) from private.application_message_requests;"),requestsBeforeRestart);
  assert.equal(sql("select count(*) from public.application_message_report_events;"),auditsBeforeRestart);
  // Admission stays closed on both old instances even while the replacement is live.
  for(const retired of [lifecycle,inactiveReplacement,failing]){
   assert.deepEqual(retired.status(),{accepting:false,inFlight:0,drained:true});
   for(const [path,input] of [[receiptPath,receiptInput],[safety,{applicationId:app,action:'block'}]]){
    const denied=await retired.handle(lifecycleRequest(path,input));
    assert.equal(denied.status,503);
    assert.deepEqual(await denied.json(),{status:'unavailable'});
   }
  }
  assert.equal(sql("select count(*) from public.application_messages;"),recordsBeforeRestart);
  assert.equal(sql("select count(*) from private.application_message_requests;"),requestsBeforeRestart);
  assert.equal(sql("select count(*) from public.application_message_report_events;"),auditsBeforeRestart);
  assert.equal(sql("select count(*) from public.application_message_blocks;"),'0');
 }finally{await replacement.close();}
 assert.deepEqual(replacement.status(),{accepting:false,inFlight:0,drained:true});
 assert.equal((await lifecycle.handle(lifecycleRequest(receiptPath,receiptInput))).status,503);
 console.log('PASS communication lifecycle replacement: explicitly selected fresh host, retired host stays closed, receipts and history preserved, durable quota still enforced');





