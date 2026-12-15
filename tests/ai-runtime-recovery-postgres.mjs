// Disposable database only; synthetic session binding and archive recovery.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createVerifiedLocalAdvisory} from '../server/proposals/ai-verified-runtime.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_DB_OPT_IN,'disposable-ai-admission-only');
const container=process.env.PK_AI_PG_CONTAINER;assert.match(container,/^[a-f0-9]{64}$/);
const args=['-X','-qAt','-U','postgres','-d','pkaa_ai_fixture','-v','ON_ERROR_STOP=1'];
const docker=(cmd,input)=>execFileSync('docker',['exec','-i',container,...cmd],{input,timeout:15000,maxBuffer:1024*1024,stdio:['pipe','pipe','pipe']});
const sql=q=>docker(['psql',...args],q).toString().trim();
assert.equal(sql("select current_database(), current_user, to_regnamespace('pkaa_ai_review') is null"),'pkaa_ai_fixture|postgres|t');
assert.equal(sql("show server_version_num"),'160016');
assert.equal(sql("select to_regnamespace('auth') is null and to_regnamespace('private') is null"),'t');
const actor='10000000-0000-4000-8000-000000000001',session='10000000-0000-4000-8000-000000000002';
const work=mkdtempSync(join(tmpdir(),'pkaa-ai-recovery-'));const archive=join(work,'fixture.dump');
const hash=b=>createHash('sha256').update(b).digest('hex');
const literal=v=>typeof v==='string'?"'"+v.replaceAll("'","''")+"'":(()=>{throw Error('Invalid fixture parameter');})();
let disposed=0;
async function connect(){
 const child=spawn('docker',['exec','-i',container,'psql',...args],{stdio:['pipe','pipe','pipe']});
 let pending,buffer='',closed=false,pid;
 const done=new Promise(resolve=>child.once('close',resolve));
 const fail=()=>{closed=true;if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Fixture connection unavailable'));}};
 child.once('error',fail);child.once('close',fail);child.stdin.on('error',()=>{});child.stderr.resume();child.stdout.setEncoding('utf8');
 child.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);if(!pending)continue;if(line===pending.marker){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}else pending.lines.push(line);}});
 function run(q){if(closed||pending)throw Error('Fixture connection unavailable');return new Promise((resolve,reject)=>{const marker='DONE_'+randomUUID().replaceAll('-','');const timer=setTimeout(()=>{fail();child.kill();},5000);pending={marker,lines:[],resolve,reject,timer};child.stdin.write(q+';\n\\echo '+marker+'\n');});}
 try{
  pid=Number((await run('select pg_backend_pid()'))[0]);assert.ok(Number.isSafeInteger(pid)&&pid>0);
  await run("set statement_timeout='1500ms'");await run("set lock_timeout='800ms'");await run('set session authorization pkaa_ai_runtime');
 }catch(e){child.stdin.end();await done;throw e;}
 return {async query(source,params=[]){
  assert.ok(!source.includes(';'));const q=source.replace(/\$(\d+)/g,(_,n)=>{assert.ok(Number(n)<=params.length);return literal(params[Number(n)-1]);});
  if(/^select set_config/i.test(q)){await run(q);return {rows:[]};}
  if(/^select /i.test(q)){const lines=await run("select coalesce(json_agg(row_to_json(q)),'[]'::json) from ("+q+") q");assert.equal(lines.length,1);return {rows:JSON.parse(lines[0])};}
  assert.match(q,/^(begin|commit|rollback|set local|reset role)/i);await run(q);return {rows:[],command:q.toUpperCase()};
 },async release(discard){assert.equal(discard,true); // Dedicated fixture backend, never pooled.
  if(!closed){sql('select pg_terminate_backend('+pid+')');child.stdin.end();}
  await done;
  assert.equal(sql('select count(*) from pg_stat_activity where pid='+pid),'0');disposed++;return true;
 }};
}
const claims=()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+60});
const snapshot={overview:{pending_verifications:2,vacancy_health:{pending:3}},incidents:{open:4,active_critical:1}};
try{
 sql("create role pkaa_ai_admission nologin;create role pkaa_ai_runtime nologin noinherit;create role pkaa_ai_untrusted nologin;grant pkaa_ai_admission to pkaa_ai_runtime;create schema auth;create schema private;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id));insert into auth.users values('"+actor+"');insert into auth.sessions values('"+session+"','"+actor+"');create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function private.account_access_allowed() returns boolean language sql stable as $$select auth.uid() is not null$$;create function private.is_admin() returns boolean language sql stable as $$select auth.uid()='"+actor+"'::uuid$$;grant usage on schema auth,private to pkaa_ai_runtime;grant select,update on auth.users,auth.sessions to pkaa_ai_runtime;");
 sql(readFileSync(new URL('../database/review/ai-local-admission.sql',import.meta.url),'utf8'));
 const advise=createVerifiedLocalAdvisory({enabled:true,connect,verifyCredential:async()=>claims(),deadlineMs:5000});
 const positive=await advise('synthetic',snapshot,'en');assert.equal(positive.status,'advisory');assert.equal(positive.advice.guidance.source,'model-selection');assert.equal(sql('select used from pkaa_ai_review.daily_budget'),'1');
 sql('delete from auth.sessions');assert.equal((await advise('synthetic',snapshot)).status,'unavailable');assert.equal(sql('select used from pkaa_ai_review.daily_budget'),'1');assert.equal(disposed,2);
 console.log('PASS actual physical session binding, revoked session denial and confirmed backend destruction');
 const bytes=docker(['pg_dump','-U','postgres','-d','pkaa_ai_fixture','--format=custom','--schema=pkaa_ai_review']);assert.ok(bytes.length>0);writeFileSync(archive,bytes,{mode:0o600});
 const expected=hash(bytes);assert.notEqual(hash(Buffer.concat([bytes,Buffer.from('corruption')])),expected);assert.equal(hash(readFileSync(archive)),expected);
 assert.match(docker(['pg_restore','--list'],bytes).toString(),/TABLE DATA pkaa_ai_review daily_budget/);
 sql('drop schema pkaa_ai_review cascade');docker(['pg_restore','-U','postgres','-d','pkaa_ai_fixture','--exit-on-error','--single-transaction'],readFileSync(archive));
 assert.equal(sql('select used from pkaa_ai_review.daily_budget'),'1');
 assert.equal(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='pkaa_ai_review.daily_budget'::regclass"),'t');
 assert.equal(sql("select has_function_privilege('pkaa_ai_admission','pkaa_ai_review.reserve_local_guidance()','EXECUTE') and not has_function_privilege('pkaa_ai_untrusted','pkaa_ai_review.reserve_local_guidance()','EXECUTE') and not has_table_privilege('pkaa_ai_admission','pkaa_ai_review.daily_budget','SELECT,UPDATE')"),'t');
 assert.throws(()=>sql('update pkaa_ai_review.daily_budget set used=31'));
 assert.equal(sql('set role pkaa_ai_admission;select pkaa_ai_review.reserve_local_guidance()'),'t');assert.equal(sql('select used from pkaa_ai_review.daily_budget'),'2');
 console.log('PASS actual custom archive restore, SHA-256 tamper detection, quota, RLS, ACL and constraint continuity');
}finally{
 try{sql('drop schema if exists pkaa_ai_review cascade;drop schema if exists private cascade;drop schema if exists auth cascade;drop role if exists pkaa_ai_runtime;drop role if exists pkaa_ai_admission;drop role if exists pkaa_ai_untrusted;');
 assert.equal(sql("select to_regnamespace('pkaa_ai_review') is null and to_regnamespace('auth') is null and to_regnamespace('private') is null and not exists(select 1 from pg_roles where rolname in ('pkaa_ai_runtime','pkaa_ai_admission','pkaa_ai_untrusted'))"),'t');}
 finally{rmSync(work,{recursive:true,force:true});}
 console.log('PASS exact synthetic database schema, role and archive cleanup');
}
