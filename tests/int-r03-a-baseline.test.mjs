import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = name => JSON.parse(readFileSync(new URL('../docs/' + name, import.meta.url), 'utf8'));
const prior = read('int-r01-master-integration-readiness.json');
const current = read('int-r03-a-integration-baseline.json');

test('exact master identities and open dispositions are preserved', () => {
  assert.equal(prior.milestones.length, 101);
  assert.equal(current.milestones.length, 101);
  assert.equal(new Set(current.milestones.map(x => x.id)).size, 101);
  assert.deepEqual(current.milestones.map(x => [x.id,x.requirement,x.group,x.priorDisposition,x.disposition]),
    prior.milestones.map(x => [x.id,x.requirement,x.group,x.disposition,x.disposition]));
  assert.ok(current.milestones.every(x => x.disposition.includes('open')));
});

test('all captured scoped jobs match their pinned revision and pass', () => {
  const expected = {'INT-R01':1,AUTH:5,UX:6,AI:6,'ADM-Advisor':3,'ADM-Dispute':2,'CAN-Alerts':5,Telegram:1};
  assert.deepEqual(Object.fromEntries(current.evidence.map(x=>[x.label,x.jobs.length])), expected);
  const ids = current.evidence.flatMap(x=>x.jobs.map(j=>j.id));
  assert.equal(ids.length, 29);
  assert.equal(new Set(ids).size, ids.length);
  for (const x of current.evidence) {
    assert.match(x.sha, /^[0-9a-f]{40}$/);
    assert.equal(x.pass,x.jobs.length);
    assert.ok(x.jobs.every(j=>j.head===x.sha && j.conclusion==='success'));
    assert.ok(x.jobs.every(j=>x.runIds.includes(j.run)));
  }
});

test('UX evidence and safe ancestry deduplication are not overstated', () => {
  const x=current.uxR58;
  const ux=current.evidence.find(e=>e.label==='UX');
  assert.equal(x.revision,ux.sha);
  assert.equal(x.scenarios,144);
  assert.equal(x.committedInputHashes,52);
  assert.ok(ux.jobs.some(j=>j.id===x.integratedJob));
  assert.ok(ux.jobs.some(j=>j.id===x.runtimeJob));
  assert.equal(x.manifestScope,'offline component and reconstructed host only');
  const delta=current.pairComparisons.find(p=>p.label==='UX');
  assert.equal(delta.status,'ahead');
  assert.equal(delta.ahead,18);
  assert.equal(delta.behind,0);
  assert.equal(delta.mergeBase,x.revision);
  assert.equal(current.combinedRuntimeVerified,false);
  assert.equal(current.status,'scoped-baseline-reconciliation-only');
});

test('production and MDM gates remain closed', () => {
  assert.equal(current.authoritativeMdmVerified,false);
  for(const key of Object.keys(prior.gate)) assert.equal(current.gate[key],false,key);
  assert.equal(current.gate.combinedRuntimeVerified,false);
  assert.equal(current.gate.crossProductReleaseReady,false);
  assert.equal(current.branch,'develop/int-r03-cross-branch-integration');
  assert.equal(current.baseRevision,current.sourceRegisterRevision);
  assert.equal(current.mainAtSnapshot,prior.main);
  assert.equal(current.acceptedAiBaseline,prior.baseline);
});
