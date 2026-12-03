// Disposable CI runner. No npm dependencies, remote database connections or hosted credentials.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {acceptanceOrigin} from './acceptance-origin.mjs';
import {nativeAuthClient} from './local-native-auth.mjs';
import {createLocalSupabaseAuthAdapter} from './local-supabase-auth-adapter.mjs';
import {withLocalFixtures} from './local-fixture-provisioning.mjs';
import {runFixtureHarnesses} from './local-acceptance-runner.mjs';
import {runAuthenticatedBrowser} from './local-authenticated-browser.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emails=/^pkaajobs-(?:admin-test-(?:admin|candidate|employer)|storage-test-storage-(?:owner|other))-[0-9a-f-]{36}@example\.invalid$/;
function database(env){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.match(env.PK_LOCAL_DB_MARKER,uuid);
 const dockerEnv={PATH:process.env.PATH,HOME:process.env.HOME};
 const container=execFileSync('docker',['ps','--filter','network=pkaa-runtime','--filter','name=supabase_db_','--format','{{.ID}}'],{env:dockerEnv,encoding:'utf8',timeout:5000}).trim();
 assert.match(container,/^[a-f0-9]{12}$/);
 const guard="IF current_database()<>'postgres' OR current_user<>'postgres' OR NOT EXISTS (SELECT 1 FROM private.pkaajobs_local_acceptance_marker WHERE singleton AND marker='"+env.PK_LOCAL_DB_MARKER+"'::uuid) THEN RAISE EXCEPTION 'Local marker mismatch'; END IF;";
 function sql(body){
  try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'BEGIN; SET LOCAL statement_timeout=10000; DO $fixture$ BEGIN '+guard+body+' END $fixture$; COMMIT;',env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:15000});}
  catch{throw Error('Disposable database transaction failed');}
 }
 let verified=false;
 return {
  async assertIsolated(url){assert.equal(url,origin.origin);sql('');verified=true;return true;},
  async assignRole({id,email,role}){
   assert.ok(verified);assert.match(id,uuid);assert.match(email,emails);
   assert.equal(role,email.includes('admin-test-admin-')?'admin':email.includes('admin-test-employer-')?'employer':'candidate');
   const u="'"+id+"'::uuid",e="'"+email+"'",r="'"+role+"'";
   sql("PERFORM 1 FROM auth.users WHERE id="+u+" AND email="+e+" AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic identity missing'; END IF; "+
   "PERFORM 1 FROM public.user_roles WHERE user_id="+u+" FOR UPDATE; IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id="+u+" AND role NOT IN ('candidate','employer')) THEN RAISE EXCEPTION 'Protected role'; END IF; "+
   "DELETE FROM public.user_roles WHERE user_id="+u+" AND role IN ('candidate','employer') AND role<>"+r+"; INSERT INTO public.user_roles(user_id,role) VALUES("+u+","+r+") ON CONFLICT(user_id,role) DO NOTHING; "+
   "IF (SELECT count(*) FROM public.user_roles WHERE user_id="+u+")<>1 OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id="+u+" AND role="+r+") THEN RAISE EXCEPTION 'Role assignment failed'; END IF;");
  }
 };
}
async function main(){
 assert.equal(process.argv[2],'--run-disposable-ci');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/develop/build-006-authentication');
 const s=JSON.parse(readFileSync(process.argv[3],'utf8'));
 const api=new URL(s.API_URL),db=new URL(s.DB_URL);
 assert.ok(['localhost','127.0.0.1'].includes(api.hostname)&&api.protocol==='http:'&&api.port==='54321'&&api.pathname==='/'&&!api.username&&!api.password&&!api.search&&!api.hash);
 assert.ok(['localhost','127.0.0.1'].includes(db.hostname)&&db.protocol==='postgresql:'&&db.port==='54322'&&db.username==='postgres'&&db.pathname==='/postgres'&&!db.search&&!db.hash);
 const env={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_LOCAL_PROVISION_OPT_IN:'fresh-synthetic-accounts-only',PK_LOCAL_DB_OPT_IN:'reviewed-local-schema-only',PK_LOCAL_RUN_OPT_IN:'run-admin-and-storage-acceptance',PK_TEST_PUBLISHABLE_KEY:s.ANON_KEY,PK_LOCAL_SERVICE_ROLE_KEY:s.SERVICE_ROLE_KEY,PK_LOCAL_DB_MARKER:process.env.PK_LOCAL_DB_MARKER};
 const adapter=createLocalSupabaseAuthAdapter({env,createClient:nativeAuthClient(env),database:database(env)});
 const browserWork=process.env.PK_LOCAL_BROWSER_OPT_IN==='real-disposable-browser-only'?async identity=>{
  const browserEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
  for(const viewport of ['1440,900','390,844'])await runAuthenticatedBrowser({env:browserEnv,identity,viewport});
 }:undefined;
 if(browserWork)env.PK_LOCAL_BROWSER_OPT_IN='real-disposable-browser-only';
 await withLocalFixtures({env,adapter,browserWork,work:async fixtures=>{console.log('PASS five synthetic identities, login and exact role verification');await runFixtureHarnesses({env,fixtures});}});
 console.log('PASS real local Auth, administrator REST, private CV Storage and synthetic cleanup');
}
try{await main();}catch{console.error('Disposable integrated acceptance failed; credentials and raw responses withheld.');process.exitCode=1;}
