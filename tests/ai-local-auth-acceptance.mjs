// Disposable CI only. Real loopback Auth; synthetic accounts only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {createDisposableSupabaseCredentialVerifier} from '../server/proposals/supabase-credential-verifier.mjs';
import {createVerifiedLocalAdvisory} from '../server/proposals/ai-verified-runtime.mjs';
import {runCandidateAuthBrowser} from './ai-candidate-auth-browser.mjs';
import {runNativeCandidateBrowser} from './ai-candidate-native-browser.mjs';
import {runEmployerAuthBrowser} from './ai-employer-auth-browser.mjs';
import {runNativeEmployerBrowser} from './ai-employer-native-browser.mjs';
import {runNativeMultilingualBrowser} from './ai-multilingual-native-browser.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
const [statusPath,container]=process.argv.slice(2);
assert.match(container,/^[a-f0-9]{12}$/);
const status=JSON.parse(readFileSync(statusPath,'utf8'));
const origin=new URL(status.API_URL),db=new URL(status.DB_URL);
assert.ok(['localhost','127.0.0.1'].includes(origin.hostname)&&origin.protocol==='http:'&&origin.port==='54321'&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash);
assert.ok(['localhost','127.0.0.1'].includes(db.hostname)&&db.protocol==='postgresql:'&&db.port==='54322'&&db.pathname==='/postgres'&&db.username==='postgres'&&!db.search&&!db.hash);
const role=k=>JSON.parse(Buffer.from(k.split('.')[1],'base64url')).role;
assert.equal(role(status.ANON_KEY),'anon');assert.equal(role(status.SERVICE_ROLE_KEY),'service_role');

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const helper=JSON.parse(read('database/reference/foundation-current-functions-private.json')).functions.find(f=>f.function_name==='is_admin'&&f.arguments==='');
assert.equal(helper.fingerprint,'c8318d440878a2e56250d570fed0313e');
assert.equal(createHash('md5').update(helper.definition).digest('hex'),helper.fingerprint);
const proposal=read('database/proposals/account-access-gate.sql');
const start=proposal.indexOf('create table private.account_access_state (');
const end=proposal.indexOf('-- Restrictive policies intersect',start);
assert.ok(start>=0&&end>start);
const gate=proposal.slice(start,end);
assert.ok(gate.includes('create function private.account_access_allowed()'));
assert.doesNotMatch(gate,/create policy|change_account_access_state|cron\.schedule/i);

const args=['-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'];
const sql=q=>execFileSync('docker',['exec','-i',container,'psql',...args],{input:q,timeout:15000,stdio:['pipe','pipe','pipe']}).toString().trim();
assert.equal(sql("select current_database(),current_user,to_regclass('auth.users') is not null,to_regclass('auth.sessions') is not null,to_regnamespace('pkaa_ai_review') is null,to_regclass('public.user_roles') is null"),'postgres|postgres|t|t|t|t');
assert.equal(sql('show server_version_num'),'170011');
assert.equal(sql("select to_regprocedure('private.is_admin()') is null and to_regprocedure('private.account_access_allowed()') is null and to_regclass('private.account_access_state') is null"),'t');
assert.equal(sql("select count(*) from pg_roles where rolname in ('pkaa_ai_admission','pkaa_ai_runtime')"),'0');
const hadPrivate=sql("select to_regnamespace('private') is not null")==='t';
const literal=v=>typeof v==='string'?"'"+v.replaceAll("'","''")+"'":(()=>{throw Error('Invalid fixture parameter');})();
const accounts=[];
async function request(path,{method='GET',body,key=status.ANON_KEY,token=key}={}){
 assert.match(path,/^\/(?:auth|rest)\/v1\//);
 const target=new URL(path,'http://127.0.0.1:54321');
 assert.equal(target.origin,'http://127.0.0.1:54321');
 const res=await fetch(target,{method,headers:{apikey:key,Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const raw=await res.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch{}
 return {status:res.status,data};
}
const uuid=x=>{assert.match(x,/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i);return x;};
const suffix=randomUUID();
async function account(label){
 const email='pkaa-ai-'+label+'-'+suffix+'@example.invalid',password=randomBytes(32).toString('hex')+'aA1!';
 const r=await request('/auth/v1/admin/users',{method:'POST',key:status.SERVICE_ROLE_KEY,body:{email,password,email_confirm:true,user_metadata:{role:'admin'}}});
 assert.ok([200,201].includes(r.status),'Synthetic account creation failed');
 const account={id:uuid(r.data.id??r.data.user?.id),email,password};accounts.push(account);return account;
}
async function login(a){
 const r=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:a.email,password:a.password}});
 assert.equal(r.status,200,'Synthetic sign-in failed');assert.equal(r.data.user.id,a.id);
 assert.ok(r.data.access_token&&r.data.refresh_token);return r.data;
}

const decode=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url'));
const auth={
 async getClaims(token){const r=await request('/auth/v1/user',{token});return r.status===200?{data:{claims:decode(token)}}:{error:true};},
 async getUser(token){const r=await request('/auth/v1/user',{token});return r.status===200?{data:{user:r.data}}:{error:true};}
};
const runtimePassword=randomBytes(32).toString('hex');
let acquisitions=0;
let disposed=0;
let traceEnabled=false;
const trace=label=>{if(traceEnabled)console.log('TRACE AI fixture: '+label);};
const queryStage=q=>q==='begin'?'transaction begin':q==='commit'?'transaction commit':q==='rollback'?'transaction rollback':q.startsWith('select set_config')?'transaction identity':q.includes('lock_ai_administrator_identity')?'scoped account and session lock':q.includes('from auth.users')?'account lock':q.includes('from auth.sessions')?'session lock':q.includes('private.is_admin')?'administrator gate':q.includes('reserve_local_guidance')?'durable reservation':q==='set local role pkaa_ai_admission'?'admission role':q==='reset role'?'runtime role restore':q.startsWith('set local ')?'local deadline':'other fixed query';
async function connect(){ acquisitions++;trace('connection acquisition started');
 const child=spawn('psql',['-X','-qAt','-h','127.0.0.1','-p','54322','-U','pkaa_ai_runtime','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate'],{env:{PATH:process.env.PATH,PGPASSWORD:runtimePassword,PGCONNECT_TIMEOUT:'3',PGOPTIONS:'-c statement_timeout=1500 -c lock_timeout=800'},stdio:['pipe','pipe','pipe']});
 let pending,buffer='',closed=false,pid;
 const done=new Promise(resolve=>child.once('close',resolve));
 const fail=()=>{closed=true;if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Fixture connection unavailable'));}};
 child.once('error',fail);child.once('close',fail);child.stdin.on('error',()=>{});child.stderr.setEncoding('utf8');let stderrBuffer='';child.stderr.on('data',chunk=>{stderrBuffer=(stderrBuffer+chunk).slice(-1024);let i;while((i=stderrBuffer.indexOf('\n'))>=0){const line=stderrBuffer.slice(0,i);stderrBuffer=stderrBuffer.slice(i+1);const state=line.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5})(?:\s|$)/);if(state)trace('database SQLSTATE '+state[1]);}});child.stdout.setEncoding('utf8');
 child.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);if(!pending)continue;if(line===pending.marker){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}else pending.lines.push(line);}});
 function run(q){if(closed||pending)throw Error('Fixture connection unavailable');return new Promise((resolve,reject)=>{const marker='DONE_'+randomUUID().replaceAll('-','');const timer=setTimeout(()=>{fail();child.kill();},5000);pending={marker,lines:[],resolve,reject,timer};child.stdin.write(q+';\n\\echo '+marker+'\n');});}
 try{
  pid=Number((await run('select pg_backend_pid()'))[0]);assert.ok(Number.isSafeInteger(pid)&&pid>0);
  assert.equal((await run('select current_user,session_user'))[0],'pkaa_ai_runtime|pkaa_ai_runtime');
 trace('dedicated connection identity confirmed');
 }catch(e){trace('connection acquisition failed');child.stdin.end();await done;throw e;}
 return {async query(source,params=[]){
  const stage=queryStage(source);trace(stage+' started');
  try{
  assert.ok(!source.includes(';'));const q=source.replace(/\$(\d+)/g,(_,n)=>{assert.ok(Number(n)<=params.length);return literal(params[Number(n)-1]);});
  if(/^select set_config/i.test(q)){await run(q);trace(stage+' completed');return {rows:[]};}
  if(/^select /i.test(q)){const lines=await run("select coalesce(json_agg(row_to_json(q)),'[]'::json) from ("+q+") q");assert.equal(lines.length,1);const rows=JSON.parse(lines[0]);trace(stage+' rows '+(rows.length===1?'one':rows.length===0?'zero':'unexpected'));if(stage==='administrator gate'&&rows.length===1)trace('gate booleans active='+String(rows[0].active===true)+' admin='+String(rows[0].administrator===true));return {rows};}
  assert.match(q,/^(begin|commit|rollback|set local|reset role)/i);await run(q);trace(stage+' completed');return {rows:[],command:q.toUpperCase()};
  }catch(e){trace(stage+' failed');throw e;}
 },async release(discard){assert.equal(discard,true); // Dedicated fixture backend, never pooled.
  if(!closed)child.stdin.end();
  const kill=setTimeout(()=>child.kill('SIGKILL'),1000);
  try{await done;}finally{clearTimeout(kill);}
  for(let i=0;i<20;i++){if(sql('select count(*) from pg_stat_activity where pid='+pid)==='0'){disposed++;trace('physical disposal confirmed');return true;}await new Promise(r=>setTimeout(r,50));}
  return false;
 }};
}

const snapshot={overview:{pending_verifications:2,vacancy_health:{pending:3},notes:'PRIVATE_NOTE'},incidents:{open:4,active_critical:1}};
const used=()=>Number(sql('select used from pkaa_ai_review.daily_budget'));
let phase='fixture setup',primaryFailed=false;
try{
 sql("create role pkaa_ai_admission nologin;create role pkaa_ai_runtime login noinherit password '"+runtimePassword+"';grant pkaa_ai_admission to pkaa_ai_runtime;create schema if not exists private;create table public.user_roles(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,role text not null check(role in ('candidate','employer','admin','moderator')),unique(user_id,role));alter table public.user_roles enable row level security;revoke all on public.user_roles from public,anon,authenticated,service_role;"+helper.definition.trim()+";revoke all on function private.is_admin() from public,anon,authenticated,service_role;"+gate+"grant usage on schema private to pkaa_ai_runtime;");
 sql(read('database/review/ai-local-admission.sql'));
 sql(read('database/review/ai-scoped-identity-lock.sql'));
 for(const table of ['auth.users','auth.sessions'])assert.equal(sql("select not has_any_column_privilege('pkaa_ai_runtime','"+table+"','SELECT,UPDATE,INSERT,REFERENCES') and not has_table_privilege('pkaa_ai_runtime','"+table+"','DELETE,TRUNCATE,TRIGGER')"),'t');
 for(const role of ['anon','authenticated','service_role','pkaa_ai_admission'])assert.equal(sql("select not has_function_privilege('"+role+"','private.lock_ai_administrator_identity()','EXECUTE')"),'t');
 assert.equal(sql("select has_function_privilege('pkaa_ai_runtime','private.lock_ai_administrator_identity()','EXECUTE')"),'t');
 console.log('PASS scoped server lock ACL without direct Auth table access');
 assert.equal(sql("select not has_column_privilege('pkaa_ai_runtime','auth.users','email','SELECT') and not has_column_privilege('pkaa_ai_runtime','auth.users','encrypted_password','SELECT') and not has_column_privilege('pkaa_ai_runtime','auth.users','id','UPDATE') and not has_table_privilege('pkaa_ai_admission','pkaa_ai_review.daily_budget','SELECT,UPDATE')"),'t');
 for(const role of ['anon','authenticated','service_role'])assert.equal(sql("select not has_schema_privilege('"+role+"','pkaa_ai_review','USAGE') and not has_function_privilege('"+role+"','pkaa_ai_review.reserve_local_guidance()','EXECUTE')"),'t');
 phase='synthetic account creation';
 const admin=await account('admin'),candidate=await account('candidate');
 sql("insert into public.user_roles(user_id,role) values ('"+admin.id+"','admin'),('"+candidate.id+"','candidate');");
 phase='synthetic sign-in';
 const a=await login(admin),c=await login(candidate);
 const issuer=decode(a.access_token).iss;
 const credentialVerifier=createDisposableSupabaseCredentialVerifier({auth,issuer});
 const verify=async token=>{trace('credential validation started');try{const claims=await credentialVerifier(token);trace('credential validation confirmed');return claims;}catch(e){trace('credential validation denied');throw e;}};
 const advise=createVerifiedLocalAdvisory({enabled:true,connect,verifyCredential:verify,deadlineMs:5000,scopedIdentityLocks:true});
 const deny=async token=>assert.deepEqual(await advise(token,snapshot),{status:'unavailable',advice:null});
 const positive=async(token,locale='en')=>{const r=await advise(token,snapshot,locale);assert.equal(r.status,'advisory');assert.equal(r.advice.guidance.source,'model-selection');assert.equal(r.advice.humanReviewRequired,true);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_NOTE|access_token|refresh_token/);};
 phase='initial authorized local inference';
 traceEnabled=true;
 try{await positive(a.access_token);assert.equal(used(),1);trace('authorized inference and quota confirmed');}finally{traceEnabled=false;}
 phase='non-administrator and non-user denial';
 await deny(c.access_token);await deny(status.ANON_KEY);await deny(status.SERVICE_ROLE_KEY);assert.equal(used(),1);
 console.log('PASS actual local Auth credential validation, metadata-independent authorization, quota and local inference');
 phase='administrator lifecycle';
 sql("delete from public.user_roles where user_id='"+admin.id+"'");await deny(a.access_token);assert.equal(used(),1);
 sql("insert into public.user_roles(user_id,role) values ('"+admin.id+"','admin');insert into private.account_access_state(user_id,suspended) values ('"+admin.id+"',true);");
 await deny(a.access_token);assert.equal(used(),1);
 sql("update private.account_access_state set suspended=false,sessions_valid_after=clock_timestamp() where user_id='"+admin.id+"'");
 await deny(a.access_token);assert.equal(used(),1);
 const fresh=await login(admin);await positive(fresh.access_token,'km');assert.equal(used(),2);
 const refreshed=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:fresh.refresh_token}});assert.equal(refreshed.status,200);
 await positive(refreshed.data.access_token,'zh');assert.equal(used(),3);
 const logout=await request('/auth/v1/logout?scope=global',{method:'POST',token:refreshed.data.access_token});assert.ok([200,204].includes(logout.status));
 await deny(refreshed.data.access_token);assert.equal(used(),3);
 assert.equal(sql("select count(*) from auth.sessions where user_id='"+admin.id+"'"),'0');
 assert.equal(acquisitions,disposed);
 console.log('PASS actual role removal, suspension, restoration cutoff, fresh login, refresh, logout and physical disposal');
 phase='candidate browser Auth transitions';
 // Reuse the first actual candidate, terminate the earlier fixture session,
 // and provision a second candidate under the same exact-cleanup registry.
 const priorLogout=await request('/auth/v1/logout?scope=global',{method:'POST',token:c.access_token});
 assert.ok([200,204].includes(priorLogout.status));
 const second=await account('candidate-second');
 sql("insert into public.user_roles(user_id,role) values ('"+second.id+"','candidate');");
 let live=null,owner=null;
 const confirm=async(a,token)=>{
  const claims=await credentialVerifier(token);assert.equal(claims.sub,a.id);
  assert.equal(sql("select count(*) from auth.sessions where id="+literal(uuid(claims.session_id))+"::uuid and user_id="+literal(a.id)+"::uuid"),'1');
  assert.equal(sql("select role from public.user_roles where user_id="+literal(a.id)+"::uuid"),'candidate');
 };
 await runCandidateAuthBrowser(async stage=>{
  if(stage==='first-login'||stage==='second-login'){
   assert.equal(live,null);owner=stage==='first-login'?candidate:second;live=await login(owner);await confirm(owner,live.access_token);return;
  }
  assert.ok(live&&owner);
  if(stage==='second-refresh'){
   assert.equal(owner.id,second.id);
   const refreshed=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:live.refresh_token}});
   assert.equal(refreshed.status,200);live=refreshed.data;await confirm(owner,live.access_token);return;
  }
  assert.equal(stage,owner.id===candidate.id?'first-logout':'second-logout');
  const loggedOut=await request('/auth/v1/logout?scope=global',{method:'POST',token:live.access_token});
  assert.ok([200,204].includes(loggedOut.status));
  assert.equal(sql("select count(*) from auth.sessions where user_id="+literal(owner.id)+"::uuid"),'0');
  live=null;owner=null;
 });
 assert.equal(live,null);assert.equal(owner,null);assert.equal(used(),3);
 console.log('PASS two actual candidate accounts logged out, local guidance did not consume server quota');
 phase='native candidate role fixture setup';
 // Disposable-only own-role lookup required by the native client.
 sql("grant select(user_id,role) on public.user_roles to authenticated;create policy ai_native_candidate_own_role on public.user_roles for select to authenticated using ((select auth.uid())=user_id);notify pgrst,'reload schema';");
 phase='native candidate role control login';
 const control=await login(candidate);
 phase='native candidate own role control';
 const own=await request('/rest/v1/user_roles?select=role&user_id=eq.'+candidate.id,{token:control.access_token});
 console.log('TRACE native own role response status '+own.status);
 assert.equal(own.status,200);assert.deepEqual(own.data,[{role:'candidate'}]);
 phase='native candidate cross-account role control';
 const foreign=await request('/rest/v1/user_roles?select=role&user_id=eq.'+second.id,{token:control.access_token});
 console.log('TRACE native foreign role response status '+foreign.status);
 assert.equal(foreign.status,200);assert.deepEqual(foreign.data,[]);
 phase='native candidate role control logout';
 const controlLogout=await request('/auth/v1/logout?scope=global',{method:'POST',token:control.access_token});
 assert.ok([200,204].includes(controlLogout.status));
 console.log('PASS native candidate own-role and cross-account denial controls');
 phase='native candidate full-page browser';
 await runNativeCandidateBrowser({key:status.ANON_KEY,first:candidate,second});
 phase='native candidate session and quota confirmation';
 for(const a of [candidate,second])assert.equal(sql("select count(*) from auth.sessions where user_id="+literal(a.id)+"::uuid"),'0');
 assert.equal(used(),3);
 console.log('PASS native candidate sessions removed and quota unchanged');
 phase='employer Auth fixture preparation';
 const employerFirst=await account('employer-first'),employerSecond=await account('employer-second');
 sql("insert into public.user_roles(user_id,role) values ("+literal(employerFirst.id)+"::uuid,'employer'),("+literal(employerSecond.id)+"::uuid,'employer');");
 let employerLive=null,employerOwner=null,employerAlias=null;
 const employerConfirm=async(expectedRole)=>{
  const claims=await credentialVerifier(employerLive.access_token);
  assert.equal(claims.sub,employerOwner.id);
  assert.equal(sql("select count(*) from auth.sessions where id="+literal(uuid(claims.session_id))+"::uuid and user_id="+literal(employerOwner.id)+"::uuid"),'1');
  const own=await request('/rest/v1/user_roles?select=role&user_id=eq.'+employerOwner.id,{token:employerLive.access_token});
  assert.equal(own.status,200);assert.deepEqual(own.data,[{role:expectedRole}]);
  const other=employerOwner.id===employerFirst.id?employerSecond:employerFirst;
  const foreign=await request('/rest/v1/user_roles?select=role&user_id=eq.'+other.id,{token:employerLive.access_token});
  assert.equal(foreign.status,200);assert.deepEqual(foreign.data,[]);
  return {identity:employerAlias,role:own.data[0].role};
 };
 phase='employer Auth browser';
 await runEmployerAuthBrowser(async label=>{
  if(['first-login','second-login','candidate-login'].includes(label)){
   assert.equal(employerLive,null);
   employerAlias=label.split('-')[0];
   employerOwner=employerAlias==='first'?employerFirst:employerAlias==='second'?employerSecond:candidate;
   employerLive=await login(employerOwner);
   const state=await employerConfirm(employerAlias==='candidate'?'candidate':'employer');
   console.log('PASS actual employer fixture transition '+label);return state;
  }
  assert.ok(employerLive&&employerOwner);
  if(label==='second-refresh'){
   assert.equal(employerAlias,'second');
   const refreshed=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:employerLive.refresh_token}});
   assert.equal(refreshed.status,200);employerLive=refreshed.data;
   const state=await employerConfirm('employer');
   console.log('PASS actual employer fixture transition '+label);return state;
  }
  assert.equal(label,employerAlias+'-logout');
  const result=await request('/auth/v1/logout?scope=global',{method:'POST',token:employerLive.access_token});
  assert.ok([200,204].includes(result.status));
  assert.equal(sql("select count(*) from auth.sessions where user_id="+literal(employerOwner.id)+"::uuid"),'0');
  employerLive=null;employerOwner=null;employerAlias=null;
  console.log('PASS actual employer fixture transition '+label);return {identity:null,role:null};
 });
 assert.equal(employerLive,null);assert.equal(employerOwner,null);
 for(const a of [employerFirst,employerSecond,candidate])assert.equal(sql("select count(*) from auth.sessions where user_id="+literal(a.id)+"::uuid"),'0');
 assert.equal(used(),3);
 console.log('PASS employer fixture sessions removed, own-role isolation confirmed and administrator quota unchanged');
 phase='native employer full-page browser';
 await runNativeEmployerBrowser({key:status.ANON_KEY,first:employerFirst,second:employerSecond,candidate});
 phase='native employer session and quota confirmation';
 for(const a of [employerFirst,employerSecond,candidate])assert.equal(sql("select count(*) from auth.sessions where user_id="+literal(a.id)+"::uuid"),'0');
 assert.equal(used(),3);
 console.log('PASS native employer sessions removed and administrator quota unchanged');
 phase='native multilingual full-page browser';
 await runNativeMultilingualBrowser({key:status.ANON_KEY,first:candidate,second:employerFirst,candidate:second});
 phase='native multilingual session and quota confirmation';
 for(const a of [candidate,employerFirst,second])assert.equal(sql("select count(*) from auth.sessions where user_id="+literal(a.id)+"::uuid"),'0');
 assert.equal(used(),3);
 console.log('PASS native multilingual sessions removed and administrator quota unchanged');


}catch{
 primaryFailed=true;console.error('FAIL integrated Auth acceptance phase: '+phase);
}finally{
 for(const a of accounts){const r=await request('/auth/v1/admin/users/'+uuid(a.id),{method:'DELETE',key:status.SERVICE_ROLE_KEY});assert.ok([200,204].includes(r.status),'Synthetic account cleanup failed');}
 for(const a of accounts)for(const [table,col] of [['auth.users','id'],['auth.sessions','user_id'],['public.user_roles','user_id'],['private.account_access_state','user_id']])assert.equal(sql("select count(*) from "+table+" where "+col+"='"+a.id+"'"),'0');
 sql('drop schema if exists pkaa_ai_review cascade;drop function if exists private.lock_ai_administrator_identity();drop function if exists private.account_access_allowed();drop function if exists private.is_admin();drop table if exists private.account_access_state;drop table if exists public.user_roles;revoke usage on schema private from pkaa_ai_runtime;drop role pkaa_ai_runtime;drop role pkaa_ai_admission;'+(hadPrivate?'':'drop schema private;'));
 assert.equal(sql("select to_regnamespace('pkaa_ai_review') is null and to_regclass('public.user_roles') is null and to_regclass('private.account_access_state') is null and to_regprocedure('private.lock_ai_administrator_identity()') is null and not exists(select 1 from pg_roles where rolname in ('pkaa_ai_runtime','pkaa_ai_admission'))"),'t');
 console.log('PASS exact synthetic identities, sessions, roles and AI schema cleanup');
}
if(primaryFailed)throw Error('Integrated Auth acceptance failed; see sanitized phase above');
