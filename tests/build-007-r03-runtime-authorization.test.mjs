// Build-007-R03.03: offline policy regression, not authenticated runtime proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertDisposableRuntimeCI, originSelfTest} from './acceptance-origin.mjs';

const approvedBranches = [
 'develop/build-006-authentication',
 'develop/integration',
 'develop/consolidation-validation',
 'develop/build-007-r03-foundation-contract'
];
const r03 = 'refs/heads/develop/build-007-r03-foundation-contract';
const ci = {GITHUB_ACTIONS:'true', GITHUB_EVENT_NAME:'push', GITHUB_REF:r03};
const denied = (env, message) => assert.throws(
 () => assertDisposableRuntimeCI(env), {code:'ERR_ASSERTION', message}
);

for (const event of ['push', 'workflow_dispatch']) {
 for (const branch of approvedBranches) {
  test(`allows exact ${event} branch ${branch}`, () => {
   assert.doesNotThrow(() => assertDisposableRuntimeCI({
    ...ci, GITHUB_EVENT_NAME:event, GITHUB_REF:'refs/heads/'+branch
   }));
  });
 }
 for (const ref of [
  'refs/heads/main', 'refs/heads/production', 'refs/heads/develop/other',
  'refs/tags/develop/build-007-r03-foundation-contract',
  'develop/build-007-r03-foundation-contract', r03+'-extra', r03+'/extra',
  r03+' ', r03.replace('develop/', 'Develop/'), 'refs/pull/23/merge', '', undefined
 ]) {
  test(`denies ${event} ref ${JSON.stringify(ref)}`, () => {
   denied({...ci, GITHUB_EVENT_NAME:event, GITHUB_REF:ref}, /Unapproved disposable acceptance branch/);
  });
 }
}

for (const event of ['pull_request_target', 'workflow_run', 'schedule', '', undefined]) {
 test(`denies unsupported event ${JSON.stringify(event)}`, () => {
  denied({...ci, GITHUB_EVENT_NAME:event}, /Unapproved disposable acceptance event/);
 });
}
for (const actions of ['false', 'TRUE', '', true, undefined]) {
 test(`requires exact GitHub Actions marker ${JSON.stringify(actions)}`, () => {
  denied({...ci, GITHUB_ACTIONS:actions}, /requires GitHub Actions/);
 });
}

const pr = {...ci, GITHUB_EVENT_NAME:'pull_request', GITHUB_BASE_REF:'develop/integration', GITHUB_REF:'refs/pull/23/merge'};
test('preserves the approved integration PR merge-ref path', () => {
 assert.doesNotThrow(() => assertDisposableRuntimeCI(pr));
});
for (const base of ['main', 'production', '', undefined]) {
 test(`denies PR base ${JSON.stringify(base)}`, () => {
  denied({...pr, GITHUB_BASE_REF:base}, /Unapproved disposable acceptance base/);
 });
}
for (const ref of ['', 'refs/heads/main', 'refs/pull/0/merge', 'refs/pull/23/head', 'refs/pull/23/merge-extra']) {
 test(`denies PR ref ${JSON.stringify(ref)}`, () => {
  denied({...pr, GITHUB_REF:ref}, /Unapproved disposable acceptance ref/);
 });
}

test('preserves existing origin, URL confinement, opt-in and key-type self-tests', () => {
 originSelfTest();
});

const workflow = readFileSync(new URL('../.github/workflows/local-acceptance-runtime.yml', import.meta.url), 'utf8');
test('workflow branch triggers and job refs match the tested explicit allowlist', () => {
 // These assertions deliberately recognize the reviewed block-style YAML only.
 // A workflow format change needs review; do not silently skip a parity check.
 const push = workflow.match(/^  push:\n    branches:\n((?:      - [^\n]+\n)+)/m);
 assert.ok(push, 'Expected explicit push branch list');
 const branches = [...push[1].matchAll(/^      - ([^\n]+)$/gm)].map(m => m[1]);
 assert.deepEqual(branches, approvedBranches);
 const condition = workflow.match(/^    if: >-\n([\s\S]*?)^    runs-on:/m);
 assert.ok(condition, 'Expected runtime job condition');
 const refs = [...condition[1].matchAll(/github\.ref == '(refs\/heads\/[^']+)'/g)].map(m => m[1]);
 assert.deepEqual(refs, approvedBranches.map(b => 'refs/heads/'+b));
 assert.ok(condition[1].includes("github.event_name == 'pull_request' && github.base_ref == 'develop/integration' &&"));
 assert.ok(condition[1].includes('github.event.pull_request.head.repo.full_name == github.repository'), 'Same-repository PR restriction must remain');
});

test('authorization validation precedes provider setup and preserves later guard and cleanup', () => {
 const start = workflow.indexOf('      - name: Validate disposable runtime authorization\n');
 const setup = workflow.indexOf('      - uses: supabase/setup-cli@');
 const stack = workflow.indexOf('      - name: Start fresh loopback-only stack\n');
 assert.ok(start >= 0 && start < setup && setup < stack, 'Authorization must precede provider setup and startup');
 const step = workflow.slice(start).split(/\n      - /)[0];
 assert.ok(step.includes('set -euo pipefail'));
 assert.ok(step.includes('node --test tests/build-007-r03-runtime-authorization.test.mjs'));
 const guard = "node --input-type=module -e \"import {assertDisposableRuntimeCI} from './tests/acceptance-origin.mjs'; assertDisposableRuntimeCI(process.env)\"";
 assert.ok(step.includes(guard), 'Validate the real CI environment, not just synthetic fixtures');
 assert.ok(workflow.slice(workflow.indexOf('      - name: Enforce Foundation structural preflight')).includes(guard), 'Keep the later defense-in-depth guard');
 assert.ok(workflow.includes('node --test tests/foundation-auth.test.mjs'));
 assert.ok(workflow.includes('permissions:\n  contents: read\n'));
 assert.ok(workflow.includes('persist-credentials: false'));
 assert.ok(workflow.includes('      - name: Stop disposable stack\n        if: always()'));
 assert.ok(!workflow.includes('continue-on-error:'), 'Do not turn failed acceptance into success');
});
