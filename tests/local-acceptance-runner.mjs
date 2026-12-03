// Orchestrate local-only synthetic Auth, role, REST and Storage acceptance.
// No account creation or dependency import occurs unless explicitly invoked.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {acceptanceOrigin,assertPublishableKey} from './acceptance-origin.mjs';
import {withLocalFixtures} from './local-fixture-provisioning.mjs';
import {createLocalSupabaseAuthAdapter} from './local-supabase-auth-adapter.mjs';
import {createLocalDatabaseRoleAdapter} from './local-database-role-adapter.mjs';
import {preflightLocalSchema} from './local-schema-preflight.mjs';
const exec=promisify(execFile);
const kinds=['admin','candidate','employer','storage-owner','storage-other'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function preflight(env){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321','Local runner only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(env.PK_LOCAL_RUN_OPT_IN,'run-admin-and-storage-acceptance','Explicit integrated acceptance opt-in required');
 assertPublishableKey(env.PK_TEST_PUBLISHABLE_KEY);
}
async function runChild(name,env){
 const path=fileURLToPath(new URL('./'+name,import.meta.url));
 // Suppress child output and exception objects; they may contain credentials.
 // The child receives only the necessary test credentials and OS essentials.
 try{await exec(process.execPath,[path],{env,timeout:180000,maxBuffer:1024*1024,windowsHide:true});}
 catch{throw Error(name+' failed; inspect isolated acceptance with redacted diagnostics');}
 console.log('PASS '+name+' (local HTTP)');
}
export async function runFixtureHarnesses({env,fixtures,execute=runChild,osEnv=process.env}){
 preflight(env);
 assert.ok(kinds.every(k=>uuid.test(fixtures[k]?.id||'')&&typeof fixtures[k]?.token==='string'&&fixtures[k].token.length>0),'Five synthetic identities required');
 assert.equal(new Set(kinds.map(k=>fixtures[k].id)).size,5,'Distinct identities required');
 assert.equal(new Set(kinds.map(k=>fixtures[k].token)).size,5,'Distinct sessions required');
 const base=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','TMPDIR','HOME','USERPROFILE'].filter(k=>typeof osEnv[k]==='string').map(k=>[k,osEnv[k]]));
 Object.assign(base,{PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY});
 const adminEnv={...base,PK_ADMIN_TEST_OPT_IN:'dedicated-test-accounts-only'};
 for(const role of ['admin','candidate','employer']){
  adminEnv['PK_ADMIN_TEST_'+role.toUpperCase()+'_ID']=fixtures[role].id;
  adminEnv['PK_ADMIN_TEST_'+role.toUpperCase()+'_TOKEN']=fixtures[role].token;
 }
 const storageEnv={...base,PK_STORAGE_TEST_OPT_IN:'dedicated-test-accounts-only',PK_TEST_OWNER_ID:fixtures['storage-owner'].id,PK_TEST_OWNER_TOKEN:fixtures['storage-owner'].token,PK_TEST_OTHER_ID:fixtures['storage-other'].id,PK_TEST_OTHER_TOKEN:fixtures['storage-other'].token};
 try{
  await execute('admin-http-acceptance.mjs',adminEnv);
  await execute('storage-http-acceptance.mjs',storageEnv);
 }finally{
  for(const e of [adminEnv,storageEnv])for(const k of Object.keys(e))if(k.endsWith('_TOKEN'))delete e[k];
 }
}
export async function runLocalAcceptance({env,createClient,Client,execute=runChild}){
 preflight(env);
 const schema=await preflightLocalSchema({env,Client});
 console.log('PASS reviewed local schema preflight: '+schema.fingerprints+' fingerprints, '+schema.rlsRelations+' RLS relations');
 const database=createLocalDatabaseRoleAdapter({env,Client});
 const adapter=createLocalSupabaseAuthAdapter({env,createClient,database});
 await withLocalFixtures({env,adapter,work:fixtures=>runFixtureHarnesses({env,fixtures,execute})});
 console.log('PASS local integrated acceptance and synthetic identity cleanup');
}
async function selfTest(){
 const env={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_LOCAL_PROVISION_OPT_IN:'fresh-synthetic-accounts-only',PK_LOCAL_DB_OPT_IN:'reviewed-local-schema-only',PK_LOCAL_RUN_OPT_IN:'run-admin-and-storage-acceptance',PK_TEST_PUBLISHABLE_KEY:'sb_publishable_fixture',PK_LOCAL_SERVICE_ROLE_KEY:'never-forward',PK_LOCAL_DB_PASSWORD:'never-forward'};
 const fixtures=Object.fromEntries(kinds.map((k,i)=>[k,{id:'10000000-0000-4000-8000-00000000000'+(i+1),token:'token-'+i}]));
 const calls=[];
 const execute=async(name,e)=>{
  assert.equal(e.PK_TEST_SUPABASE_URL,env.PK_TEST_SUPABASE_URL);
  assert.ok(!Object.keys(e).some(k=>/SERVICE_ROLE|PASSWORD|NODE_OPTIONS|PROXY/.test(k)));
  calls.push({name,env:{...e},reference:e});
 };
 await runFixtureHarnesses({env,fixtures,execute,osEnv:{NODE_OPTIONS:'bad',HTTPS_PROXY:'bad',SECRET:'bad'}});
 assert.deepEqual(calls.map(x=>x.name),['admin-http-acceptance.mjs','storage-http-acceptance.mjs']);
 assert.equal(calls[0].env.PK_ADMIN_TEST_ADMIN_TOKEN,'token-0');
 assert.equal(calls[1].env.PK_TEST_OWNER_TOKEN,'token-3');
 assert.ok(!('PK_TEST_OWNER_TOKEN' in calls[0].env)&&!('PK_ADMIN_TEST_ADMIN_TOKEN' in calls[1].env));
 assert.ok(calls.every(x=>!Object.keys(x.reference).some(k=>k.endsWith('_TOKEN'))));
 await assert.rejects(runFixtureHarnesses({env:{...env,PK_TEST_TARGET_MODE:'hosted',PK_TEST_SUPABASE_URL:'https://fixture.supabase.co'},fixtures,execute}),/Local runner only/);
 await assert.rejects(runFixtureHarnesses({env:{...env,PK_LOCAL_RUN_OPT_IN:''},fixtures,execute}),/Explicit integrated/);
 await assert.rejects(runFixtureHarnesses({env,fixtures:{...fixtures,employer:fixtures.admin},execute}),/Distinct identities/);
 let attempts=0;
 await assert.rejects(runFixtureHarnesses({env,fixtures,execute:async()=>{attempts++;throw Error('synthetic failure');}}),/synthetic failure/);
 assert.equal(attempts,1,'Storage must not run after failed administrator acceptance');
 const failedEnvs=[];
 await assert.rejects(runFixtureHarnesses({env,fixtures,execute:async(name,e)=>{failedEnvs.push(e);if(name==='storage-http-acceptance.mjs')throw Error('storage failure');}}),/storage failure/);
 assert.equal(failedEnvs.length,2);
 assert.ok(failedEnvs.every(e=>!Object.keys(e).some(k=>k.endsWith('_TOKEN'))),'Tokens must be cleared even after storage failure');
 await assert.rejects(runFixtureHarnesses({env,fixtures:{...fixtures,employer:{...fixtures.employer,token:fixtures.admin.token}},execute}),/Distinct sessions/);
 await assert.rejects(runFixtureHarnesses({env,fixtures:{...fixtures,candidate:{...fixtures.candidate,token:''}},execute}),/Five synthetic identities/);
 console.log('PASS integrated runner environment isolation, distinct identities, fail-fast and cleanup (mock only)');
}
if(process.argv.includes('--self-test'))await selfTest();
else if(process.argv.includes('--run-local')){
 try{
  preflight(process.env);
  const {createClient}=await import('@supabase/supabase-js');
  const {Client}=await import('pg');
  await runLocalAcceptance({env:process.env,createClient,Client});
 }catch{
  console.error('Local acceptance did not complete. Verify reviewed isolated schema, dependencies, credentials and cleanup; no secrets printed.');
  process.exitCode=1;
 }
}
