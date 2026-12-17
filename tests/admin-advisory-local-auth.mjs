// Disposable CI only. Real local Auth and PostgREST, no hosted credentials.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_ADVISORY_LOCAL_OPT_IN,'disposable-advisory-auth-only');
const [statusPath,container]=process.argv.slice(2);
assert.match(container,/^[a-f0-9]{12}$/);
const status=JSON.parse(readFileSync(statusPath,'utf8'));
const origin=new URL(status.API_URL),db=new URL(status.DB_URL);
assert.ok(['localhost','127.0.0.1'].includes(origin.hostname)&&origin.protocol==='http:'&&origin.port==='54321'&&origin.pathname==='/'&&!origin.username&&!origin.password&&!origin.search&&!origin.hash);
assert.ok(['localhost','127.0.0.1'].includes(db.hostname)&&db.protocol==='postgresql:'&&db.port==='54322'&&db.pathname==='/postgres'&&db.username==='postgres'&&!db.search&&!db.hash);
const role=k=>JSON.parse(Buffer.from(k.split('.')[1],'base64url')).role;
assert.equal(role(status.ANON_KEY),'anon');assert.equal(role(status.SERVICE_ROLE_KEY),'service_role');
// I05-E13: check the actual disposable engine before creating any fixtures.
// Inspect only the image identity fields, never container configuration or credentials.
const {requireIntegratedPostgresVersion,requireAcceptedIntegratedImage,validateIntegratedImageEvidenceRecord,requireIntegratedEnvironmentContinuity,requireArchiveToolCompatibility,requireAcceptedArchiveToolEvidence,captureDisposableArchiveIntegrity,requireDisposableArchiveIntegrity,requireDisposableRecoverySchemaContinuity,requireDisposableRecoveryColumnContinuity,clearDisposableArchiveBuffer}=await import('./admin-advisory-environment-preflight.mjs');
function preflightDocker(args) {
 const result=spawnSync('docker',args,{encoding:'utf8',timeout:30000,maxBuffer:65536});
 if(result.status!==0||result.error||result.signal)throw new Error('Disposable environment preflight command failed');
 return result.stdout.trim();
}
const preflightVersion=requireIntegratedPostgresVersion(preflightDocker(['exec',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-Atqc','SHOW server_version_num']));
const preflightImageId=preflightDocker(['inspect','--type','container','--format','{{.Image}}',container]);
const acceptedImage=validateIntegratedImageEvidenceRecord(JSON.parse(readFileSync(new URL('../database/review/admin-advisory-integrated-image-evidence.json',import.meta.url),'utf8')));
console.log('PASS integrated disposable PostgreSQL evidence record validated (development-only)');
const imageEvidence=requireAcceptedIntegratedImage(preflightImageId,JSON.parse(preflightDocker(['image','inspect','--format','{{json .RepoDigests}}',preflightImageId])),acceptedImage);
console.log('PASS integrated disposable PostgreSQL accepted image identity (verification, not pinning)');
console.log('PASS integrated disposable PostgreSQL preflight server version: '+preflightVersion);
console.log('OBSERVED integrated disposable PostgreSQL image identity (not pinned): '+JSON.stringify(imageEvidence));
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
const review=read('database/review/admin-advisory-audit.sql');
assert.match(review,/\nrollback;\s*$/);
const marker=randomUUID();
function sql(input){
 const run=spawnSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input,encoding:'utf8',timeout:30000});
 if(run.status!==0)throw Error('Disposable database assertion failed');
}
sql("DO $guard$ BEGIN IF current_database()<>'postgres' OR current_user<>'postgres' OR to_regclass('auth.users') IS NULL OR to_regclass('auth.sessions') IS NULL OR to_regclass('public.user_roles') IS NOT NULL OR to_regclass('private.account_access_state') IS NOT NULL OR to_regclass('private.admin_advisory_acknowledgments') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected database'; END IF; END $guard$;\n"+
 "CREATE SCHEMA IF NOT EXISTS private; REVOKE ALL ON SCHEMA private FROM public,anon,authenticated,service_role; GRANT USAGE ON SCHEMA private TO authenticated;\n"+
 "CREATE TABLE private.advisory_local_fixture_marker(id uuid primary key); INSERT INTO private.advisory_local_fixture_marker VALUES ('"+marker+"');\n"+
 "CREATE TABLE public.user_roles(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,role text not null check(role in ('candidate','employer','admin','moderator')),created_at timestamptz not null default now(),unique(user_id,role)); ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY; REVOKE ALL ON public.user_roles FROM public,anon,authenticated,service_role;\n"+
 helper.definition.trim()+";\nREVOKE ALL ON FUNCTION private.is_admin() FROM public,anon,authenticated,service_role; GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;\n"+gate+
 review.replace(/\nrollback;\s*$/,()=>'\ncommit;\n')+"\nNOTIFY pgrst, 'reload schema';");
function fixtureSql(body){sql("DO $guard$ BEGIN IF NOT EXISTS(SELECT 1 FROM private.advisory_local_fixture_marker WHERE id='"+marker+"') THEN RAISE EXCEPTION 'Missing fixture marker'; END IF; END $guard$;\n"+body);}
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
 const email='pkaa-advisory-'+label+'-'+suffix+'@example.invalid',password=randomBytes(32).toString('hex')+'aA1!';
 const r=await request('/auth/v1/admin/users',{method:'POST',key:status.SERVICE_ROLE_KEY,body:{email,password,email_confirm:true,user_metadata:{role:'admin'}}});
 assert.ok([200,201].includes(r.status),'Synthetic account creation failed');
 return {id:uuid(r.data.id??r.data.user?.id),email,password};
}
async function login(a){
 const r=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:a.email,password:a.password}});
 assert.equal(r.status,200,'Synthetic sign-in failed');assert.equal(r.data.user.id,a.id);
 assert.ok(r.data.access_token&&r.data.refresh_token);return r.data;
}
const rpc=(name,token,body={},key=status.ANON_KEY)=>request('/rest/v1/rpc/'+name,{method:'POST',body,token,key});
const ack=(token,scope='overview',key)=>rpc('record_admin_advisory_acknowledgment',token,{p_scope:scope},key);
const summary=token=>rpc('admin_advisory_acknowledgment_summary',token);
const deny=r=>assert.ok([401,403].includes(r.status),'Expected authorization denial, got '+r.status);
const admin=await account('admin'),candidate=await account('candidate');
fixtureSql("INSERT INTO public.user_roles(user_id,role) VALUES ('"+admin.id+"','admin'),('"+candidate.id+"','candidate');");
const a=await login(admin),c=await login(candidate);
let ready=false;
for(let i=0;i<20;i++){const r=await summary(a.access_token);if(r.status===200){ready=true;break;}if(r.data?.code!=='PGRST202')throw Error('Unexpected initial report response: '+r.status);await new Promise(r=>setTimeout(r,500));}
assert.ok(ready,'PostgREST schema reload not confirmed');
deny(await ack(status.ANON_KEY));deny(await ack(c.access_token));deny(await summary(c.access_token));
deny(await ack(status.SERVICE_ROLE_KEY,'overview',status.SERVICE_ROLE_KEY));
const parts=a.access_token.split('.');parts[2]=(parts[2][0]==='a'?'b':'a')+parts[2].slice(1);
deny(await ack(parts.join('.')));
const first=await ack(a.access_token);assert.equal(first.status,200);assert.equal(first.data,true);
const repeat=await ack(a.access_token);assert.equal(repeat.status,200);assert.equal(repeat.data,false);
const report=await summary(a.access_token);assert.equal(report.status,200);assert.deepEqual(Object.keys(report.data).sort(),['counts','window_end','window_start']);assert.deepEqual(report.data.counts,{overview:1,company:0,vacancy:0,security:0});
console.log('PASS real local JWT verification, metadata privilege denial, role-based RPC access and aggregate privacy');
fixtureSql("DELETE FROM public.user_roles WHERE user_id='"+admin.id+"' AND role='admin';");
deny(await ack(a.access_token));deny(await summary(a.access_token));
fixtureSql("INSERT INTO public.user_roles(user_id,role) VALUES ('"+admin.id+"','admin'); INSERT INTO private.account_access_state(user_id,suspended) VALUES ('"+admin.id+"',true);");
deny(await ack(a.access_token));deny(await summary(a.access_token));
fixtureSql("UPDATE private.account_access_state SET suspended=false,sessions_valid_after=clock_timestamp() WHERE user_id='"+admin.id+"';");
deny(await ack(a.access_token));deny(await summary(a.access_token));
const fresh=await login(admin);
assert.equal((await summary(fresh.access_token)).status,200);
const refresh=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:fresh.refresh_token}});
assert.equal(refresh.status,200);assert.ok(refresh.data.access_token&&refresh.data.refresh_token);
assert.equal((await summary(refresh.data.access_token)).status,200);
const logout=await request('/auth/v1/logout?scope=global',{method:'POST',token:refresh.data.access_token});
assert.ok([200,204].includes(logout.status));
const revoked=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:refresh.data.refresh_token}});
assert.ok([400,401,403].includes(revoked.status),'Revoked refresh token accepted');
deny(await summary(refresh.data.access_token));deny(await ack(refresh.data.access_token));
console.log('PASS real local role revocation, suspension, restoration cutoff, refresh and logout lifecycle');
// Use the same disposable stack and synthetic accounts for browser acceptance.
const {verifyAuthenticatedAdvisoryBrowser}=await import('./admin-advisory-authenticated-browser.mjs');
// Temporary reference-backed incident summary for the native manual advisor.
const incidentRef=JSON.parse(read('database/reference/foundation-current-functions-public.json')).functions.find(f=>f.function_name==='admin_security_incident_summary'&&f.arguments==='');
assert.equal(incidentRef.fingerprint,'75535722c91e1761642d6dd872c8c3cf');
assert.equal(createHash('md5').update(incidentRef.definition).digest('hex'),incidentRef.fingerprint);
const incidentId=randomUUID();
fixtureSql("DO $g$ BEGIN IF to_regclass('public.security_incidents') IS NOT NULL OR to_regprocedure('public.admin_security_incident_summary()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected incident fixture state'; END IF; END $g$; "+
 "CREATE TABLE public.security_incidents(id uuid PRIMARY KEY, category text NOT NULL, severity text NOT NULL, title text NOT NULL, status text NOT NULL, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT statement_timestamp(), updated_at timestamptz NOT NULL DEFAULT statement_timestamp()); "+
 "ALTER TABLE public.security_incidents ENABLE ROW LEVEL SECURITY; REVOKE ALL ON public.security_incidents FROM public,anon,authenticated,service_role; GRANT SELECT ON public.security_incidents TO authenticated; CREATE POLICY security_incidents_admin_read ON public.security_incidents FOR SELECT TO authenticated USING ((SELECT private.is_admin())); "+
 incidentRef.definition.trim()+"; REVOKE ALL ON FUNCTION public.admin_security_incident_summary() FROM public,anon,authenticated,service_role; GRANT EXECUTE ON FUNCTION public.admin_security_incident_summary() TO authenticated; "+
 "INSERT INTO public.security_incidents(id,category,severity,title,status,created_by) VALUES ('"+incidentId+"','authentication','critical','Synthetic advisory incident','open','"+uuid(admin.id)+"'); NOTIFY pgrst, 'reload schema';");
try{
 const incidentSession=await login(admin);let incidentReady=false;
 for(let i=0;i<20;i++){const r=await request('/rest/v1/rpc/admin_security_incident_summary',{method:'POST',token:incidentSession.access_token,body:{}});if(r.status===200){assert.equal(r.data.active_critical,1);assert.equal(r.data.open,1);incidentReady=true;break;}if(r.data?.code!=='PGRST202')throw Error('Unexpected incident reference response');await new Promise(r=>setTimeout(r,500));}
 assert.ok(incidentReady,'Incident RPC schema reload not confirmed');
 await request('/auth/v1/logout?scope=global',{method:'POST',token:incidentSession.access_token});
 await verifyAuthenticatedAdvisoryBrowser({anonKey:status.ANON_KEY,admin,candidate});
}finally{
 fixtureSql("DO $g$ BEGIN IF (SELECT count(*) FROM public.security_incidents)<>1 OR NOT EXISTS(SELECT 1 FROM public.security_incidents WHERE id='"+incidentId+"' AND created_by='"+uuid(admin.id)+"') THEN RAISE EXCEPTION 'Unexpected incident fixture rows'; END IF; END $g$; DELETE FROM public.security_incidents WHERE id='"+incidentId+"'; DROP FUNCTION public.admin_security_incident_summary(); DROP TABLE public.security_incidents; NOTIFY pgrst, 'reload schema';");
 fixtureSql("DO $g$ BEGIN IF to_regclass('public.security_incidents') IS NOT NULL OR to_regprocedure('public.admin_security_incident_summary()') IS NOT NULL THEN RAISE EXCEPTION 'Incident fixture residue'; END IF; END $g$;");
 console.log('PASS native advisory incident fixture exact cleanup');
}
// I04-B: scoped physical backup/restore in a separate disposable database.
fixtureSql("DO $check$ BEGIN IF (SELECT count(*) FROM private.admin_advisory_acknowledgments)<>2 THEN RAISE EXCEPTION 'Unexpected recovery fixture'; END IF; END $check$;");
const recoveryDb='advisory_restore_'+randomUUID().replaceAll('-','');
assert.match(recoveryDb,/^advisory_restore_[a-f0-9]{32}$/);
const dock=(args,input)=>{
 const result=spawnSync('docker',['exec','-i',container,...args],{input,timeout:60000,maxBuffer:4*1024*1024});
 if(result.status!==0)throw Error('Disposable advisory recovery command failed: '+args[0]);
 return result.stdout;
};
const query=(database,statement)=>dock(['psql','-X','-U','postgres','-d',database,'-v','ON_ERROR_STOP=1','-Atqc',statement]).toString('utf8').trim();
const integratedServerVersion=query('postgres','SHOW server_version_num');
if(!/^[1-9][0-9]{5}$/.test(integratedServerVersion))throw new Error('Invalid disposable PostgreSQL server version number');
if(integratedServerVersion!=='170011')throw new Error('Unexpected disposable PostgreSQL server version number');
console.log('PASS integrated disposable PostgreSQL server version number: '+integratedServerVersion);
const initialEnvironment={version:preflightVersion,imageId:imageEvidence.imageId,repoDigests:imageEvidence.repoDigests};
function verifyEnvironmentContinuity(version,phase){
 const imageId=preflightDocker(['inspect','--type','container','--format','{{.Image}}',container]);
 const repoDigests=JSON.parse(preflightDocker(['image','inspect','--format','{{json .RepoDigests}}',imageId]));
 requireIntegratedEnvironmentContinuity(initialEnvironment,{version,imageId,repoDigests},acceptedImage);
 console.log('PASS integrated disposable PostgreSQL environment continuity: '+phase);
}
verifyEnvironmentContinuity(integratedServerVersion,'before physical archive recovery');
const archiveToolEvidence=requireArchiveToolCompatibility(integratedServerVersion,{
 pg_dump:dock(['pg_dump','--version']).toString('utf8').trim(),
 pg_restore:dock(['pg_restore','--version']).toString('utf8').trim()
});
console.log('PASS integrated disposable PostgreSQL archive tool compatibility: '+JSON.stringify(archiveToolEvidence));
const acceptedArchive=JSON.parse(readFileSync(new URL('../database/review/admin-advisory-archive-tool-evidence.json',import.meta.url),'utf8'));
requireAcceptedArchiveToolEvidence(archiveToolEvidence,acceptedArchive);
console.log('PASS integrated disposable PostgreSQL exact accepted archive tool versions: 17.11');

const table='private.admin_advisory_acknowledgments';
const digest=database=>query(database,"select md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by actor_id,scope,event_day),'')) from "+table+" t");
const schema=database=>query(database,"select jsonb_build_object('rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,'owner',pg_get_userbyid(c.relowner),'acl',(select jsonb_agg(jsonb_build_array(x.grantor,x.grantee,x.privilege_type,x.is_grantable) order by x.grantor,x.grantee,x.privilege_type,x.is_grantable) from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x),'constraints',(select jsonb_agg(pg_get_constraintdef(k.oid) order by k.conname) from pg_constraint k where k.conrelid=c.oid),'indexes',(select jsonb_agg(pg_get_indexdef(i.indexrelid) order by i.indexrelid::regclass::text) from pg_index i where i.indrelid=c.oid)) from pg_class c where c.oid='"+table+"'::regclass");
const original=digest('postgres'),originalSchema=schema('postgres');
const columns=database=>query(database,"select coalesce(jsonb_agg(jsonb_build_object('position',a.attnum,'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,'identity',a.attidentity,'generated',a.attgenerated,'defaultExpression',pg_get_expr(d.adbin,d.adrelid)) order by a.attnum),'[]'::jsonb) from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid='"+table+"'::regclass and a.attnum>0 and not a.attisdropped");
const originalSchemaObservation=JSON.parse(originalSchema);
const originalColumnObservation=JSON.parse(columns('postgres'));
function verifySourceSchemaContinuity(phase){
 requireDisposableRecoverySchemaContinuity(originalSchemaObservation,JSON.parse(schema('postgres')));
 requireDisposableRecoveryColumnContinuity(originalColumnObservation,JSON.parse(columns('postgres')));
 console.log('PASS disposable source column metadata continuity: '+phase);
 console.log('PASS disposable source schema continuity including FORCE RLS: '+phase);
}
verifySourceSchemaContinuity('before backup');
assert.match(original,/^[a-f0-9]{32}$/);
const archive=dock(['pg_dump','-U','postgres','-d','postgres','-Fc','-t',table]);
try {
assert.ok(archive.length>0&&archive.length<4*1024*1024);
const archiveIntegrity=captureDisposableArchiveIntegrity(archive);
function verifyArchiveIntegrityAndTools(phase){
 requireDisposableArchiveIntegrity(archive,archiveIntegrity);
 const current=requireArchiveToolCompatibility(query('postgres','SHOW server_version_num'),{
  pg_dump:dock(['pg_dump','--version']).toString('utf8').trim(),
  pg_restore:dock(['pg_restore','--version']).toString('utf8').trim()
 });
 requireAcceptedArchiveToolEvidence(current,acceptedArchive);
 console.log('PASS disposable archive byte integrity and exact archive tool versions: '+phase);
}

let created=false;
try{
 dock(['createdb','-U','postgres',recoveryDb]);created=true;
 query(recoveryDb,'create schema private; revoke all on schema private from public;');
 // I04-C: malformed archive must fail without creating a partial relation.
 const restoreArgs=['pg_restore','-U','postgres','-d',recoveryDb,'--exit-on-error','--single-transaction'];
 const invalid=Buffer.from(archive);
 try {
  invalid.fill(0,0,Math.min(16,invalid.length));
  const rejected=spawnSync('docker',['exec','-i',container,...restoreArgs],{input:invalid,timeout:60000,maxBuffer:4*1024*1024});
  assert.ok(Number.isInteger(rejected.status)&&rejected.status!==0&&!rejected.error&&!rejected.signal,'Invalid archive must be rejected by restore');
 } finally {
  clearDisposableArchiveBuffer(invalid);
 }
 console.log('PASS owned malformed disposable archive buffer cleared');
 assert.equal(query(recoveryDb,"select to_regclass('"+table+"') is null"),'t');
 assert.equal(digest('postgres'),original);
 verifySourceSchemaContinuity('after malformed archive rejection');
 console.log('PASS malformed advisory archive rejected without partial relation or source change');
 verifyArchiveIntegrityAndTools('after malformed archive rejection, before valid restore');
 dock(restoreArgs,archive);
 verifyArchiveIntegrityAndTools('after valid restore');
 assert.equal(digest(recoveryDb),original);
 assert.deepEqual(JSON.parse(schema(recoveryDb)),JSON.parse(originalSchema));
 requireDisposableRecoveryColumnContinuity(originalColumnObservation,JSON.parse(columns(recoveryDb)));
 console.log('PASS disposable restored column metadata matches source');
 assert.equal(query(recoveryDb,"select count(*) from "+table),'2');
 for(const roleName of ['anon','authenticated','service_role']){
  assert.equal(query(recoveryDb,"select has_table_privilege('"+roleName+"','"+table+"','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')"),'f');
  assert.equal(query(recoveryDb,"select has_any_column_privilege('"+roleName+"','"+table+"','SELECT,INSERT,UPDATE,REFERENCES')"),'f');
 }
 assert.equal(digest('postgres'),original);
 verifySourceSchemaContinuity('after valid restore');
 console.log('PASS scoped advisory physical archive restore: exact rows, RLS, ACL, constraints, indexes and source integrity');
}finally{
 if(created)dock(['dropdb','-U','postgres',recoveryDb]);
}
assert.equal(query('postgres',"select count(*) from pg_database where datname='"+recoveryDb+"'"),'0');
console.log('PASS advisory recovery database removed; retention and hosted recovery remain unapproved');
// I04-E: verify exact synthetic account and advisory data cleanup, independently of stack destruction.
const fixtureIds="'"+uuid(admin.id)+"','"+uuid(candidate.id)+"'";
fixtureSql("DO $guard$ BEGIN IF (SELECT count(*) FROM auth.users WHERE id IN ("+fixtureIds+"))<>2 OR (SELECT count(*) FROM "+table+" WHERE actor_id IN ("+fixtureIds+"))<>2 OR EXISTS(SELECT 1 FROM "+table+" WHERE actor_id NOT IN ("+fixtureIds+")) THEN RAISE EXCEPTION 'Unexpected advisory cleanup scope'; END IF; END $guard$;");
for(const identity of [admin,candidate]){
 const removed=await request('/auth/v1/admin/users/'+uuid(identity.id),{method:'DELETE',key:status.SERVICE_ROLE_KEY});
 assert.ok([200,204].includes(removed.status),'Synthetic identity deletion failed');
}
fixtureSql("DELETE FROM "+table+" WHERE actor_id IN ("+fixtureIds+");");
for(const [relation,column] of [['auth.users','id'],['auth.sessions','user_id'],['public.user_roles','user_id'],['private.account_access_state','user_id'],[table,'actor_id']]){
 assert.equal(query('postgres',"select count(*) from "+relation+" where "+column+" in ("+fixtureIds+")"),'0','Residual synthetic fixture state');
}
assert.equal(query('postgres',"select count(*) from "+table),'0');
console.log('PASS exact synthetic identities, sessions, roles, access state and advisory rows removed');
verifyEnvironmentContinuity(query('postgres','SHOW server_version_num'),'after exact synthetic cleanup');
verifyArchiveIntegrityAndTools('after exact synthetic cleanup');
verifySourceSchemaContinuity('after exact synthetic cleanup');
} finally {
 clearDisposableArchiveBuffer(archive);
}
console.log('PASS owned original disposable archive buffer cleared');
// The enclosing disposable stack is still destroyed by the mandatory workflow cleanup.

