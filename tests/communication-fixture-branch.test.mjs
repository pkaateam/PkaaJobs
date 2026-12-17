import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDisposableCommunicationBranch} from './communication-fixture-psql.mjs';
test('only exact isolated candidate and administrator branches are accepted',()=>{
 for(const ref of ['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'])assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref));
 for(const ref of [undefined,'refs/heads/main','refs/heads/develop/adm-r01-control-center-other','refs/pull/1/merge','refs/tags/develop/adm-r01-control-center'])assert.throws(()=>assertDisposableCommunicationBranch(ref),/Unapproved disposable communication branch/);
});

test('UX-R58 recovery requires the exact repository, push, runtime workflow and job',()=>{
 const ref='refs/heads/develop/ux-r58-int-r01-authoritative-recovery';
 const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'pkaateam/PkaaJobs',GITHUB_EVENT_NAME:'push',GITHUB_REF:ref,GITHUB_WORKFLOW_REF:'pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@'+ref,GITHUB_JOB:'runtime'};
 assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref,env));
 for(const key of Object.keys(env)){
  assert.throws(()=>assertDisposableCommunicationBranch(ref,{...env,[key]:'wrong'}),/Unapproved disposable communication branch/);
 }
 for(const bad of ['refs/heads/main',ref+'-other',ref+'/other','refs/pull/1/merge']){
  assert.throws(()=>assertDisposableCommunicationBranch(bad,env),/Unapproved disposable communication branch/);
 }
});

import {isA02DisposableRuntime} from './ux-r20-disposable-branch.mjs';
test('A02 exact runtime admission rejects foreign execution contexts',()=>{
 const ref='refs/heads/develop/riwa-r01-e01-a02-runtime-optimization';
 const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'pkaateam/PkaaJobs',GITHUB_EVENT_NAME:'push',GITHUB_REF:ref,GITHUB_WORKFLOW_REF:'pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@'+ref,GITHUB_JOB:'runtime'};
 assert.equal(isA02DisposableRuntime(ref,env),true);
 assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref,env));
 for(const key of Object.keys(env))assert.throws(()=>assertDisposableCommunicationBranch(ref,{...env,[key]:'invalid'}));
 for(const key of Object.keys(env))assert.equal(isA02DisposableRuntime(ref,{...env,[key]:'invalid'}),false);
 assert.equal(isA02DisposableRuntime(ref+'/other',env),false);
});
