import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDisposableCommunicationBranch} from './communication-fixture-psql.mjs';
test('only exact isolated candidate and administrator branches are accepted',()=>{
 for(const ref of ['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'])assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref));
 for(const ref of [undefined,'refs/heads/main','refs/heads/develop/adm-r01-control-center-other','refs/pull/1/merge','refs/tags/develop/adm-r01-control-center'])assert.throws(()=>assertDisposableCommunicationBranch(ref),/Unapproved disposable communication branch/);
});

test('AUTH-R16 permits only the exact approved disposable runtime job',()=>{
 const ref='refs/heads/develop/auth-r16-integrated-acceptance';
 const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'pkaateam/PkaaJobs',GITHUB_EVENT_NAME:'push',GITHUB_REF:ref,GITHUB_WORKFLOW_REF:'pkaateam/PkaaJobs/.github/workflows/auth-r16-integrated-acceptance.yml@'+ref,GITHUB_JOB:'runtime'};
 assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref,env));
 for(const key of Object.keys(env))assert.throws(()=>assertDisposableCommunicationBranch(ref,{...env,[key]:'wrong'}),/Unapproved disposable communication branch/);
 for(const bad of [ref+'-other',ref+'/other','refs/heads/main','refs/pull/1/merge'])assert.throws(()=>assertDisposableCommunicationBranch(bad,env),/Unapproved disposable communication branch/);
});
