import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDisposableCommunicationBranch} from './communication-fixture-psql.mjs';
test('only exact isolated candidate and administrator branches are accepted',()=>{
 for(const ref of ['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'])assert.doesNotThrow(()=>assertDisposableCommunicationBranch(ref));
 for(const ref of [undefined,'refs/heads/main','refs/heads/develop/adm-r01-control-center-other','refs/pull/1/merge','refs/tags/develop/adm-r01-control-center'])assert.throws(()=>assertDisposableCommunicationBranch(ref),/Unapproved disposable communication branch/);
});
