// Disposable CI-only C17 persistence, access isolation and physical archive recovery.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {runC17Browser} from './int-r03-c17-native-preferences.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_REF,'refs/heads/develop/int-r03-c17-persistent-recruitment-alerts');
assert.equal(process.env.PK_C17_AUTH_OPT_IN,'disposable-c17-preferences-only');
const [statusPath,container]=process.argv.slice(2);
assert.match(container,/^[a-f0-9]{12}$/);
const status=JSON.parse(readFileSync(statusPath,'utf8'));
const origin=new URL(status.API_URL),db=new URL(status.DB_URL);
assert.ok(['localhost','127.0.0.1'].includes(origin.hostname)&&origin.protocol==='http:'&&origin.port==='54321'&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash);
assert.ok(['localhost','127.0.0.1'].includes(db.hostname)&&db.protocol==='postgresql:'&&db.port==='54322'&&db.pathname==='/postgres'&&db.username==='postgres'&&!db.search&&!db.hash);
const role=k=>JSON.parse(Buffer.from(k.split('.')[1],'base64url')).role;
assert.equal(role(status.ANON_KEY),'anon');assert.equal(role(status.SERVICE_ROLE_KEY),'service_role');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const table=JSON.parse(read('database/reference/foundation-current-tables.json')).tables.find(t=>t.table_name==='notification_preferences'&&t.schema_name==='public');
const policy=JSON.parse(read('database/reference/foundation-current-policies.json')).policies.find(p=>p.policyname==='notification_preferences_own_all'&&p.tablename==='notification_preferences');
const privileges=JSON.parse(read('database/reference/foundation-current-privileges.json')).objects.find(p=>p.object_name==='notification_preferences'&&p.schema_name==='public');
assert.equal(table.rls,true);
assert.deepEqual(table.columns.map(c=>[c.name,c.type,c.not_null,c.default]),[['user_id','uuid',true,null],['email_enabled','boolean',true,'true'],['push_enabled','boolean',true,'false'],['in_app_enabled','boolean',true,'true'],['updated_at','timestamp with time zone',true,'now()']]);
assert.deepEqual(table.constraints.map(c=>c.definition).sort(),['FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE','PRIMARY KEY (user_id)']);
assert.deepEqual([policy.roles,policy.cmd,policy.qual,policy.with_check],['{authenticated}','ALL','(user_id = ( SELECT auth.uid() AS uid))','(user_id = ( SELECT auth.uid() AS uid))']);
assert.deepEqual(privileges.grants.filter(g=>g.grantee==='authenticated').map(g=>g.privilege).sort(),['DELETE','INSERT','SELECT','UPDATE']);
assert.ok(!privileges.grants.some(g=>g.grantee==='anon'));
const proposal=read('database/proposals/account-access-gate.sql');
const start=proposal.indexOf('create table private.account_access_state ('),end=proposal.indexOf('-- Restrictive policies intersect',start);
assert.ok(start>=0&&end>start&&proposal.includes("'public.notification_preferences'"));
const gate=proposal.slice(start,end);assert.doesNotMatch(gate,/create policy|cron\.schedule/i);
const run=(args,input)=>execFileSync('docker',['exec','-i',container,...args],{input,timeout:30000,maxBuffer:4*1024*1024,stdio:['pipe','pipe','pipe']});
const sql=q=>run(['psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],q).toString().trim();
assert.equal(sql("select current_database(),current_user,to_regclass('auth.users') is not null,to_regclass('auth.sessions') is not null,to_regclass('public.user_roles') is null,to_regclass('public.notification_preferences') is null,to_regclass('private.account_access_state') is null,to_regprocedure('private.account_access_allowed()') is null,to_regnamespace('pkaa_c17_review') is null"),'postgres|postgres|t|t|t|t|t|t|t');
assert.equal(sql('show server_version_num'),'170011');
const hadPrivate=sql("select to_regnamespace('private') is not null")==='t';
const hadUsage=hadPrivate&&sql("select has_schema_privilege('authenticated','private','USAGE')")==='t';
const marker=randomUUID(),accounts=[];
const uuid=x=>{assert.match(x,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);return x;};
const literal=x=>"'"+uuid(x)+"'::uuid";
const owned=()=>assert.equal(sql("select count(*) from pkaa_c17_review.marker where id="+literal(marker)),'1');
async function request(path,{method='GET',body,key=status.ANON_KEY,token=key,prefer}={}){
 assert.match(path,/^\/(?:auth|rest)\/v1\//);
 const target=new URL(path,'http://127.0.0.1:54321');assert.equal(target.origin,'http://127.0.0.1:54321');
 const res=await fetch(target,{method,headers:{apikey:key,Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{}),...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const raw=await res.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch{}
 return {status:res.status,data};
}
async function account(label){
 const email='pkaa-ai-'+label+'-'+marker+'@example.invalid',password=randomBytes(32).toString('hex')+'aA1!';
 const r=await request('/auth/v1/admin/users',{method:'POST',key:status.SERVICE_ROLE_KEY,body:{email,password,email_confirm:true,user_metadata:{role:'admin'}}});
 assert.ok([200,201].includes(r.status));const a={id:uuid(r.data.id??r.data.user?.id),email,password};accounts.push(a);return a;
}
async function login(a){
 const r=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:a.email,password:a.password}});
 assert.equal(r.status,200);assert.equal(r.data.user.id,a.id);assert.ok(r.data.access_token);return r.data.access_token;
}
async function logout(token){const r=await request('/auth/v1/logout?scope=global',{method:'POST',token});assert.ok([200,204].includes(r.status));}
const prefs=id=>'/rest/v1/notification_preferences?user_id=eq.'+uuid(id)+'&select=user_id,email_enabled,push_enabled,in_app_enabled';
const snapshot=()=>sql("select coalesce(json_agg(row_to_json(p) order by user_id),'[]'::json) from public.notification_preferences p");
const bytesHash=b=>createHash('sha256').update(b).digest('hex');
const schemaSnapshot=()=>sql("select jsonb_build_object('owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'force',c.relforcerowsecurity,'acl',(select jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable) order by a.grantor,a.grantee,a.privilege_type,a.is_grantable) from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a),'constraints',(select jsonb_agg(pg_get_constraintdef(k.oid) order by k.conname) from pg_constraint k where k.conrelid=c.oid),'policies',(select jsonb_agg(to_jsonb(p) order by p.policyname) from pg_policies p where p.schemaname='public' and p.tablename='notification_preferences')) from pg_class c where c.oid='public.notification_preferences'::regclass");
const safeFailure=e=>{
 if(e?.code==='ERR_ASSERTION')return 'assertion';
 if(e?.code==='ETIMEDOUT')return 'timeout';
 const stderr=String(e?.stderr??'');
 for(const [pattern,category] of [[/permission denied|must be owner/i,'permission'],[/already exists/i,'duplicate object'],[/does not exist|undefined/i,'missing dependency'],[/syntax error/i,'syntax'],[/unsupported version|invalid archive|input file/i,'archive format'],[/violates|constraint/i,'constraint'],[/could not execute query/i,'restore SQL']])if(pattern.test(stderr))return category;
 return Number.isInteger(e?.status)?'subprocess exit '+e.status:'unexpected exception';
};
function verifyStructure(){
 assert.equal(sql("select relrowsecurity from pg_class where oid='public.notification_preferences'::regclass"),'t');
 assert.equal(sql("select count(*) from pg_policies where schemaname='public' and tablename='notification_preferences' and ((policyname='notification_preferences_own_all' and permissive='PERMISSIVE' and cmd='ALL' and roles=ARRAY['authenticated']::name[]) or (policyname='account_active_gate' and permissive='RESTRICTIVE' and cmd='ALL' and roles=ARRAY['authenticated']::name[]))"),'2');
 assert.equal(sql("select count(*) from pg_constraint where conrelid='public.notification_preferences'::regclass and convalidated and contype in ('p','f')"),'2');
 assert.equal(sql("select not has_table_privilege('anon','public.notification_preferences','SELECT,INSERT,UPDATE,DELETE') and has_table_privilege('authenticated','public.notification_preferences','SELECT') and has_table_privilege('authenticated','public.notification_preferences','UPDATE') and not has_table_privilege('authenticated','public.notification_preferences','TRUNCATE,REFERENCES,TRIGGER')"),'t');
}
async function verifyRls(a,b){
 const token=await login(a);try{
  const own=await request(prefs(a.id),{token});assert.equal(own.status,200);assert.equal(own.data.length,1);assert.equal(own.data[0].user_id,a.id);
  const denied=await request(prefs(b.id),{token});assert.equal(denied.status,200);assert.deepEqual(denied.data,[]);
  const deniedPatch=await request(prefs(b.id),{token,method:'PATCH',body:{email_enabled:false},prefer:'return=representation'});assert.equal(deniedPatch.status,200);assert.deepEqual(deniedPatch.data,[]);
  sql('insert into private.account_access_state(user_id,suspended) values ('+literal(a.id)+',true) on conflict(user_id) do update set suspended=true');
  const suspended=await request(prefs(a.id),{token});assert.equal(suspended.status,200);assert.deepEqual(suspended.data,[]);
  const suspendedWrite=await request(prefs(a.id),{token,method:'PATCH',body:{email_enabled:false},prefer:'return=representation'});assert.equal(suspendedWrite.status,200);assert.deepEqual(suspendedWrite.data,[]);
  sql('delete from private.account_access_state where user_id='+literal(a.id));
 }finally{await logout(token);}
}
let phase='fixture setup',created=false,failed=false,archive;
try{
 sql("begin;create schema pkaa_c17_review;revoke all on schema pkaa_c17_review from public,anon,authenticated,service_role;create table pkaa_c17_review.marker(id uuid primary key);insert into pkaa_c17_review.marker values ("+literal(marker)+");create schema if not exists private;grant usage on schema private to authenticated;"+gate+
 "create table public.user_roles(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,role text not null check(role in ('candidate','employer','admin','moderator')),unique(user_id,role));alter table public.user_roles enable row level security;revoke all on public.user_roles from public,anon,authenticated,service_role;grant select(user_id,role) on public.user_roles to authenticated;create policy c17_own_role on public.user_roles for select to authenticated using ((select auth.uid())=user_id);"+
 "create table public.notification_preferences(user_id uuid primary key references auth.users(id) on delete cascade,email_enabled boolean not null default true,push_enabled boolean not null default false,in_app_enabled boolean not null default true,updated_at timestamptz not null default now());alter table public.notification_preferences enable row level security;revoke all on public.notification_preferences from public,anon,authenticated,service_role;grant select,insert,update,delete on public.notification_preferences to authenticated;grant select,insert,update,delete,maintain,references,trigger,truncate on public.notification_preferences to service_role;create policy notification_preferences_own_all on public.notification_preferences for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);"+
 "create policy account_active_gate on public.notification_preferences as restrictive for all to authenticated using ((select private.account_access_allowed())) with check ((select private.account_access_allowed()));create policy account_active_gate on public.user_roles as restrictive for all to authenticated using ((select private.account_access_allowed())) with check ((select private.account_access_allowed()));notify pgrst,'reload schema';commit;");
 created=true;owned();verifyStructure();
 phase='synthetic candidate creation';
 const first=await account('candidate'),second=await account('candidate-second');
 sql("insert into public.user_roles(user_id,role) values ("+literal(first.id)+",'candidate'),("+literal(second.id)+",'candidate');insert into public.notification_preferences(user_id) values ("+literal(first.id)+"),("+literal(second.id)+");update public.notification_preferences set push_enabled=true,in_app_enabled=false where user_id="+literal(second.id));
 phase='PostgREST schema readiness';
 for(let i=0;i<30;i++){const r=await request(prefs(first.id),{key:status.SERVICE_ROLE_KEY});if(r.status===200){assert.equal(r.data.length,1);break;}if(i===29)throw Error('Schema not ready');await new Promise(r=>setTimeout(r,200));}
 phase='actual account and restrictive gate isolation';
 const anonymous=await request(prefs(first.id));assert.ok([401,403].includes(anonymous.status));
 const initial=snapshot();await verifyRls(first,second);assert.equal(snapshot(),initial);
 console.log('PASS C17 actual Auth, owner-only preferences, cross-account write denial and suspended account denial');
 phase='native candidate browser persistence';
 await runC17Browser({key:status.ANON_KEY,first,second});
 const state=JSON.parse(snapshot());assert.equal(state.length,2);
 for(const [a,expected] of [[first,[false,false,false]],[second,[true,true,false]]]){const row=state.find(r=>r.user_id===a.id);assert.deepEqual([row.email_enabled,row.push_enabled,row.in_app_enabled],expected);assert.equal(sql('select count(*) from auth.sessions where user_id='+literal(a.id)),'0');}
 console.log('PASS C17 native preferences persisted in actual PostgreSQL and synthetic sessions ended');
 phase='physical archive source verification';
 owned();const before=snapshot(),beforeSchema=schemaSnapshot();
 assert.equal(JSON.parse(before).length,2);assert.ok(beforeSchema);
 for(const tool of ['pg_dump','pg_restore'])assert.match(run([tool,'--version']).toString(),/17\.11(?:\s|$)/);
 phase='physical archive creation';
 archive=run(['pg_dump','-U','postgres','-d','postgres','-Fc','-t','public.notification_preferences']);
 assert.ok(archive.length>128);assert.equal(archive.subarray(0,5).toString(),'PGDMP');const checksum=bytesHash(archive);
 phase='physical archive validation';
 const toc=run(['pg_restore','--list'],archive).toString();
 assert.match(toc,/TABLE public notification_preferences /);assert.match(toc,/TABLE DATA public notification_preferences /);
 const tampered=Buffer.from(archive);try{
  tampered.fill(0,0,Math.min(16,tampered.length));assert.notEqual(bytesHash(tampered),checksum);
  assert.throws(()=>run(['pg_restore','--list'],tampered),e=>Number.isInteger(e.status)&&e.status!==0);
 }finally{tampered.fill(0);}
 assert.equal(bytesHash(archive),checksum);assert.equal(snapshot(),before);assert.equal(schemaSnapshot(),beforeSchema);
 phase='physical archive remove exact synthetic table';
 sql('drop table public.notification_preferences;');assert.equal(sql("select to_regclass('public.notification_preferences') is null"),'t');
 phase='physical archive restore command';
 assert.equal(bytesHash(archive),checksum);run(['pg_restore','-U','postgres','-d','postgres','--exit-on-error','--single-transaction'],archive);
 phase='physical archive restored structural comparison';
 const sourceStructure=JSON.parse(beforeSchema),restoredStructure=JSON.parse(schemaSnapshot());
 const differences=Object.keys(sourceStructure).filter(key=>JSON.stringify(sourceStructure[key])!==JSON.stringify(restoredStructure[key]));
 console.log('C17 restored structural difference fields: '+(differences.join(',')||'none'));
 // A selective archive can inherit destination default table grants. Restore
 // the exact fixture grants explicitly only when ACL is the sole difference.
 // All other metadata must agree before this recovery step is permitted.
 if(differences.length===1&&differences[0]==='acl'){
  phase='physical archive exact ACL reconciliation';
  owned();
  sql('revoke all on public.notification_preferences from public,anon,authenticated,service_role;grant select,insert,update,delete on public.notification_preferences to authenticated;grant select,insert,update,delete,maintain,references,trigger,truncate on public.notification_preferences to service_role;');
  assert.equal(schemaSnapshot(),beforeSchema);
  console.log('PASS C17 destination ACL reconciled to exact captured source structure');
 }
 phase='physical archive restored structural verification';
 assert.equal(schemaSnapshot(),beforeSchema);verifyStructure();
 phase='physical archive restored row verification';
 assert.equal(snapshot(),before);sql("notify pgrst,'reload schema';");
 phase='physical archive restored PostgREST schema readiness';
 for(let i=0;i<30;i++){const r=await request(prefs(first.id),{key:status.SERVICE_ROLE_KEY});if(r.status===200){assert.equal(r.data.length,1);break;}if(i===29)throw Error('Restored schema not ready');await new Promise(r=>setTimeout(r,200));}
 phase='physical archive restored actual RLS';
 await verifyRls(first,second);assert.equal(snapshot(),before);
 console.log('PASS C17 archive integrity, exact preference rows, restored RLS/ACL, foreign key and post-restore denial');
}catch(e){failed=true;console.error('FAIL C17 isolated preference acceptance stage: '+phase+'; category: '+safeFailure(e));}
finally{
 archive?.fill(0);
 if(created){
  owned();
  for(const a of accounts){const r=await request('/auth/v1/admin/users/'+uuid(a.id),{method:'DELETE',key:status.SERVICE_ROLE_KEY});assert.ok([200,204].includes(r.status));}
  for(const a of accounts)for(const [table,col] of [['auth.users','id'],['auth.sessions','user_id'],['public.user_roles','user_id'],['private.account_access_state','user_id']])assert.equal(sql('select count(*) from '+table+' where '+col+'='+literal(a.id)),'0');
  if(sql("select to_regclass('public.notification_preferences') is not null")==='t')assert.equal(sql('select count(*) from public.notification_preferences'),'0');
  sql("drop table if exists public.notification_preferences;drop table public.user_roles;drop function private.account_access_allowed();drop table private.account_access_state;"+(!hadUsage?'revoke usage on schema private from authenticated;':'')+(!hadPrivate?'drop schema private;':'')+"drop schema pkaa_c17_review cascade;notify pgrst,'reload schema';");
  assert.equal(sql("select to_regclass('public.notification_preferences') is null and to_regclass('public.user_roles') is null and to_regclass('private.account_access_state') is null and to_regprocedure('private.account_access_allowed()') is null and to_regnamespace('pkaa_c17_review') is null"),'t');
  console.log('PASS C17 exact synthetic account, session, role, preference, gate and fixture cleanup');
 }
}
if(failed)throw Error('C17 isolated preference acceptance failed');
