// CAN-R07-C02: real loopback PostgREST; existing disposable identities only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {acceptanceOrigin,acceptanceURL,assertPublishableKey} from './acceptance-origin.mjs';
import {createCandidateCloudAlerts} from '../client/proposals/candidate-alert-cloud-client.mjs';
import {runAuthenticatedBrowser} from './local-authenticated-browser.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const table='/rest/v1/candidate_job_alerts';
const fields='id,user_id,keyword,industry,location,experience,frequency,paused';
export async function verifyCandidateAlertCloudRuntime({env,fixtures,adapter,lifecycle}){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.match(env.PK_LOCAL_DB_MARKER,uuid);
 assertPublishableKey(env.PK_TEST_PUBLISHABLE_KEY);
 const a=fixtures.candidate,b=fixtures['storage-other'],employer=fixtures.employer;
 for(const f of [a,b,employer]){assert.match(f.id,uuid);assert.ok(typeof f.token==='string'&&f.token.length>0);}
 assert.equal(new Set([a.id,b.id,employer.id]).size,3);
 for(const f of [a,b])assert.deepEqual(await adapter.readRoles(f.id,f.token),['candidate']);
 assert.deepEqual(await adapter.readRoles(employer.id,employer.token),['employer']);
 const dockerEnv={PATH:process.env.PATH,HOME:process.env.HOME};
 const container=execFileSync('docker',['ps','--filter','network=pkaa-runtime','--filter','name=supabase_db_','--format','{{.ID}}'],{env:dockerEnv,encoding:'utf8',timeout:5000}).trim();
 assert.match(container,/^[a-f0-9]{12}$/);
 const guard="IF current_database()<>'postgres' OR current_user<>'postgres' OR NOT EXISTS (SELECT 1 FROM private.pkaajobs_local_acceptance_marker WHERE singleton AND marker='"+env.PK_LOCAL_DB_MARKER+"'::uuid) THEN RAISE EXCEPTION 'Local marker mismatch'; END IF;";
 const runSql=sql=>{try{execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:sql,env:dockerEnv,stdio:['pipe','pipe','pipe'],timeout:20000});}catch{throw Error('Disposable alert SQL failed');}};
 const check=(body='')=>'DO $local_alert$ BEGIN '+guard+body+' END $local_alert$;\n';
 // Only the fixture database-name guard changes; policies, grants and quota
 // invariants are identical to the already tested review SQL.
 const original=readFileSync(new URL('../database/review/smart-job-alerts.sql',import.meta.url),'utf8');
 const old="if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then\n  raise exception 'Smart Job Alerts review requires disposable fixture';\n end if;";
 assert.equal(original.split(old).length,2);
 const install=original.replace(old,guard+" IF to_regclass('public.candidate_job_alerts') IS NOT NULL OR to_regprocedure('public.assign_candidate_job_alert_slot()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing alert schema'; END IF;");
 const response=async(f,path,method='GET',body,prefer)=>{
  assert.equal(path.split('?')[0],table);
  return fetch(acceptanceURL(origin,path),{method,headers:{apikey:env.PK_TEST_PUBLISHABLE_KEY,...(f?{Authorization:'Bearer '+f.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...(prefer?{Prefer:prefer}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
 };
 const request=async(f,path,method='GET',body,prefer)=>{
  const r=await response(f,path,method,body,prefer);
  if(!r.ok)throw Error('Alert HTTP rejected status='+r.status);
  return r.json();
 };
 const path=(extra={})=>table+'?'+new URLSearchParams({select:fields,...extra});
 function device(f){
  let session={owner:f.id,role:'candidate',generation:1,verified:true};
  const client=createCandidateCloudAlerts({enabled:true,getSession:()=>session,newId:randomUUID,request:(...args)=>request(f,...args)});
  return {client,logout(){session=null;client.clear();}};
 }
 const values={keyword:'វិស្វករ Engineer',industry:'Construction',location:'Phnom Penh',experience:'',frequency:'daily',paused:true};
 let installed=false,phase='install';
 try{
  runSql(install);installed=true;
  runSql('BEGIN;\n'+check()+"NOTIFY pgrst, 'reload schema';\nCOMMIT;");
  phase='schema-cache';
  let ready=false;
  for(let n=0;n<20;n++){
   const r=await response(a,path({user_id:'eq.'+a.id}));
   if(r.ok){assert.deepEqual(await r.json(),[]);ready=true;break;}
   if(r.status!==404)throw Error('Unexpected schema readiness status');
   assert.equal((await r.json()).code,'PGRST205');
   await delay(250);
  }
  assert.ok(ready,'Alert schema cache not ready');
  phase='owner-and-cross-device';
  const first=device(a),second=device(a),other=device(b);
  assert.deepEqual(await first.client.list(),[]);
  const created=await first.client.create(values);
  assert.deepEqual(await second.client.list(),[created]);
  assert.deepEqual(await other.client.list(),[]);
  const unrelated=await other.client.create(values);
  await first.client.list();
  const resumed=await second.client.update(created.id,{...values,paused:false},true);
  assert.equal(resumed.paused,false);
  await assert.rejects(()=>first.client.update(created.id,{...values,frequency:'weekly'},true),/not confirmed/);
  await assert.rejects(()=>first.client.remove(created.id,true),/Refresh/);
  assert.deepEqual(await first.client.list(),[resumed]);
  phase='denial';
  const foreign=path({user_id:'eq.'+a.id,id:'eq.'+created.id});
  assert.deepEqual(await request(b,foreign),[]);
  assert.deepEqual(await request(b,foreign,'PATCH',{paused:true},'return=representation'),[]);
  assert.deepEqual(await request(b,foreign,'DELETE',undefined,'return=representation'),[]);
  assert.equal((await response(b,path(),'POST',{id:randomUUID(),user_id:a.id,...values},'return=representation')).status,403);
  assert.deepEqual(await request(employer,path()),[]);
  assert.equal((await response(employer,path(),'POST',{id:randomUUID(),user_id:employer.id,...values},'return=representation')).status,403);
  assert.ok([401,403].includes((await response(null,path())).status),'Anonymous access not denied');
  assert.deepEqual(await first.client.list(),[resumed]);
  assert.deepEqual(await other.client.list(),[unrelated]);
  phase='quota';
  for(let n=1;n<=29;n++){
   const result=await request(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Synthetic quota '+n},'return=representation');
   assert.equal(result.length,1);
  }
  assert.equal((await first.client.list()).length,30);
  await assert.rejects(()=>first.client.create({...values,keyword:'Overflow'}),/quota/);
  const overflow=await response(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Overflow'},'return=representation');
  assert.equal(overflow.status,400);assert.equal((await overflow.json()).code,'23514');
  phase='delete-and-client-logout';
  await first.client.remove(created.id,true);
  assert.equal((await second.client.list()).length,29);
  first.logout();
  await assert.rejects(()=>first.client.list(),/unavailable/);
  assert.deepEqual(await other.client.list(),[unrelated]);
  await request(a,path({user_id:'eq.'+a.id}),'DELETE',undefined,'return=representation');
  await request(b,path({user_id:'eq.'+b.id}),'DELETE',undefined,'return=representation');
  assert.deepEqual(await second.client.list(),[]);
  assert.deepEqual(await other.client.list(),[]);
  console.log('PASS candidate cloud alerts: real provider owner CRUD, independent client synchronization, stale writes, cross-account/role/anonymous denial, quota and local logout');
  phase='real-browser-workspace';
  assert.equal(env.PK_LOCAL_BROWSER_OPT_IN,'real-disposable-browser-only');
  assert.equal(typeof lifecycle?.runParticipantBrowser,'function');
  const sentinel=await request(a,path(),'POST',{id:randomUUID(),user_id:a.id,...values,keyword:'Synthetic foreign owner alert'},'return=representation');
  assert.equal(sentinel.length,1);
  const browserEnv={PK_TEST_TARGET_MODE:env.PK_TEST_TARGET_MODE,PK_LOCAL_TEST_OPT_IN:env.PK_LOCAL_TEST_OPT_IN,PK_TEST_SUPABASE_URL:env.PK_TEST_SUPABASE_URL,PK_TEST_PUBLISHABLE_KEY:env.PK_TEST_PUBLISHABLE_KEY};
  await lifecycle.runParticipantBrowser('storage-other',async identity=>{
   assert.equal(identity.id,b.id);
   await runAuthenticatedBrowser({env:browserEnv,identity,viewport:'1440,900',cloudAlerts:'create'});
   await runAuthenticatedBrowser({env:browserEnv,identity,viewport:'390,844',cloudAlerts:'verify'});
  });
  assert.deepEqual(await request(b,path({user_id:'eq.'+b.id})),[]);
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),sentinel);
  await request(a,path({user_id:'eq.'+a.id}),'DELETE',undefined,'return=representation');
  assert.deepEqual(await request(a,path({user_id:'eq.'+a.id})),[]);
  console.log('PASS real candidate cloud workspace: independent desktop and mobile browser profiles, explicit confirmation, persistence, locale, owner isolation, deletion, close and logout cleanup');
 }catch{
  console.error('Candidate cloud alert runtime failed phase='+phase);
  throw Error('Disposable candidate cloud alert acceptance failed');
 }finally{
  if(installed){
   runSql('BEGIN;\n'+check("IF EXISTS (SELECT 1 FROM public.candidate_job_alerts WHERE user_id NOT IN ('"+a.id+"'::uuid,'"+b.id+"'::uuid)) THEN RAISE EXCEPTION 'Unexpected alert owner'; END IF;")+"DROP TABLE public.candidate_job_alerts;\nDROP FUNCTION public.assign_candidate_job_alert_slot();\nNOTIFY pgrst, 'reload schema';\n"+check("IF to_regclass('public.candidate_job_alerts') IS NOT NULL OR to_regprocedure('public.assign_candidate_job_alert_slot()') IS NOT NULL THEN RAISE EXCEPTION 'Alert cleanup unconfirmed'; END IF;")+"COMMIT;");
   console.log('PASS disposable candidate cloud alert schema cleanup');
  }
 }
}
