import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertDisposableCommunicationBranch,connectFixturePsql} from './communication-fixture-psql.mjs';
import {isCanR07IntegratedRuntime} from './can-r07-runtime-context.mjs';
test('existing isolated authentication and administrator branches remain accepted',()=>{
 for(const ref of ['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'])assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref));
 for(const ref of [undefined,'refs/heads/main','refs/heads/develop/adm-r01-control-center-other','refs/pull/1/merge','refs/tags/develop/adm-r01-control-center'])assert.throws(()=>assertDisposableCommunicationBranch(ref),/Unapproved disposable communication branch/);
});

test('UX-R58 recovery requires the exact repository, push, runtime workflow and job',()=>{
 const ref='refs/heads/staging/unified-acceptance';
 const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'pkaateam/PkaaJobs',GITHUB_EVENT_NAME:'push',GITHUB_REF:ref,GITHUB_WORKFLOW_REF:'pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@'+ref,GITHUB_JOB:'runtime'};
 assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref,env));
 for(const key of Object.keys(env)){
  assert.throws(()=>assertDisposableCommunicationBranch(ref,{...env,[key]:'wrong'}),/Unapproved disposable communication branch/);
 }
 for(const bad of ['refs/heads/main',ref+'-other',ref+'/other','refs/pull/1/merge']){
  assert.throws(()=>assertDisposableCommunicationBranch(bad,env),/Unapproved disposable communication branch/);
 }
});
const branch='refs/heads/staging/unified-acceptance';
const exact={
 GITHUB_ACTIONS:'true',
 GITHUB_REPOSITORY:'pkaateam/PkaaJobs',
 GITHUB_EVENT_NAME:'push',
 GITHUB_REF:branch,
 GITHUB_WORKFLOW_REF:'pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@'+branch,
 GITHUB_JOB:'runtime'
};
test('CAN-R07 is accepted only for the exact isolated runtime context',()=>{
 assert.equal(isCanR07IntegratedRuntime(branch,exact),true);
 assert.doesNotThrow(()=>assertDisposableCommunicationBranch(branch,exact));
 for(const key of Object.keys(exact)){
  for(const value of [undefined,'unexpected']){
   const context={...exact,[key]:value};
   assert.equal(isCanR07IntegratedRuntime(branch,context),false,key);
   assert.throws(()=>assertDisposableCommunicationBranch(branch,context),/Unapproved disposable communication branch/,key);
  }
 }
 for(const ref of [undefined,'refs/heads/main',branch+'-other','refs/pull/1/merge','refs/tags/staging/unified-acceptance']){
  assert.equal(isCanR07IntegratedRuntime(ref,exact),false);
  assert.throws(()=>assertDisposableCommunicationBranch(ref,exact),/Unapproved disposable communication branch/);
 }
});
test('CAN-R07 cannot bypass local marker, dedicated credential or standalone-only scope',async()=>{
 const saved=Object.fromEntries([...Object.keys(exact),'PK_LOCAL_DB_MARKER'].map(k=>[k,process.env[k]]));
 const marker='00000000-0000-4000-8000-000000000001';
 try{
  Object.assign(process.env,exact,{PK_LOCAL_DB_MARKER:marker});
  const container='aaaaaaaaaaaa', localPassword='a'.repeat(64);
  await assert.rejects(connectFixturePsql(container,'telegramAccount',{localMarker:'00000000-0000-4000-8000-000000000002',localPassword}));
  await assert.rejects(connectFixturePsql(container,'telegramAccount',{localMarker:marker}),/Dedicated disposable login required/);
  await assert.rejects(connectFixturePsql(container,'authorityRevoke',{localMarker:marker,localPassword}),/Authority fixtures are standalone only/);
  process.env.GITHUB_EVENT_NAME='pull_request';
  await assert.rejects(connectFixturePsql(container,'telegramAccount',{localMarker:marker,localPassword}),/Unapproved disposable communication branch/);
 }finally{
  for(const [key,value] of Object.entries(saved)){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
});

test('backup drill rejects wrong workflow contexts before Docker and retains marker verification',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pkaa-recovery-guard-'));
 try{
  // A stub proves only guard admission; it never starts a database.
  writeFileSync(join(dir,'docker'),'#!/bin/sh\nprintf "DISPOSABLE_DOCKER_GUARD_REACHED\\n" >&2\nexit 71\n',{mode:0o700});
  const base={PATH:dir+':'+process.env.PATH,PK_LOCAL_DB_MARKER:'00000000-0000-4000-8000-000000000001'};
  const run=context=>spawnSync('bash',['tests/local-backup-restore.sh'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...base,...context},encoding:'utf8'});
  const reached=result=>result.stderr.includes('DISPOSABLE_DOCKER_GUARD_REACHED');
  const allowed=run(exact);
  assert.equal(allowed.status,71);assert.equal(reached(allowed),true);
  const legacy=run({GITHUB_ACTIONS:'true',GITHUB_REF:'refs/heads/develop/build-006-authentication'});
  assert.equal(legacy.status,71);assert.equal(reached(legacy),true);
  for(const key of Object.keys(exact)){
   const denied=run({...exact,[key]:'unexpected'});
   assert.notEqual(denied.status,0);assert.equal(reached(denied),false,key);
  }
  const missingMarker=run({...exact,PK_LOCAL_DB_MARKER:''});
  assert.notEqual(missingMarker.status,0);assert.equal(reached(missingMarker),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
