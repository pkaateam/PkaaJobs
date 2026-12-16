import test from 'node:test';
import assert from 'node:assert/strict';
import {createCandidateCloudAlerts} from '../client/proposals/candidate-alert-cloud-client.mjs';
import {createCandidateAlertWorkspace} from '../client/proposals/candidate-alert-workspace.mjs';
test('isolated alert modules expose their accepted factories',()=>{
 assert.equal(typeof createCandidateCloudAlerts,'function');
 assert.equal(typeof createCandidateAlertWorkspace,'function');
});
test('workspace requires explicit host dependencies',()=>{
 assert.throws(()=>createCandidateAlertWorkspace(),/Trusted alert workspace required/);
});
