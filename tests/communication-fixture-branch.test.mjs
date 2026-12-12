import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertDisposableCommunicationBranch} from './communication-fixture-psql.mjs';
test('only exact isolated candidate and administrator branches are accepted',()=>{
 for(const ref of ['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'])assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref));
 for(const ref of [undefined,'refs/heads/main','refs/heads/develop/adm-r01-control-center-other','refs/pull/1/merge','refs/tags/develop/adm-r01-control-center'])assert.throws(()=>assertDisposableCommunicationBranch(ref),/Unapproved disposable communication branch/);
});

test('disposable backup guard accepts only the two workflow branches with CI and fixture marker',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pkaa-backup-branch-'));
 try {
  // A private PATH contains only a non-operational Docker sentinel. No database
  // commands or network operations can run, even for accepted inputs.
  writeFileSync(join(dir,'docker'),"#!/bin/sh\nprintf '%s\\n' 'DISPOSABLE_DOCKER_BOUNDARY' >&2\nexit 79\n",{mode:0o700});
  const script=fileURLToPath(new URL('./local-backup-restore.sh',import.meta.url));
  const marker='00000000-0000-4000-8000-000000000001';
  const run=(ref,actions='true',fixture=marker)=>{
   const env={PATH:dir,GITHUB_ACTIONS:actions,PK_LOCAL_DB_MARKER:fixture};
   if(ref!==undefined)env.GITHUB_REF=ref;
   return spawnSync('/bin/bash',[script],{env,encoding:'utf8',timeout:5000});
  };
  for(const ref of ['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center']){
   const result=run(ref);
   assert.ok(!result.error&&!result.signal);
   assert.equal(result.status,79);
   assert.equal(result.stderr.trim(),'DISPOSABLE_DOCKER_BOUNDARY');
  }
  for(const args of [[undefined],['refs/heads/main'],['refs/heads/develop/adm-r01-control-center-other'],['refs/pull/1/merge'],['refs/tags/develop/adm-r01-control-center'],['refs/heads/develop/adm-r06-ai-advisor'],['refs/heads/develop/adm-r01-control-center','false'],['refs/heads/develop/adm-r01-control-center','true',''],['refs/heads/develop/adm-r01-control-center','true','invalid']]){
   const result=run(...args);
   assert.ok(!result.error&&!result.signal);
   assert.equal(result.status,1);
   assert.equal(result.stderr,'');
  }
 } finally {
  rmSync(dir,{recursive:true,force:true});
 }
});
