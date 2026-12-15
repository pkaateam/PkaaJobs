import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMigrationFilename, reconcileMigrationInventory } from '../scripts/reconcile-migration-inventory.mjs';

const hashA = 'a'.repeat(64);
const hashB = 'b'.repeat(64);
const v1 = '20261128234722';
const v2 = '20261202023709';

test('parses timestamped SQL migration filenames only', () => {
  assert.deepEqual(parseMigrationFilename(`${v1}_initial_backend.sql`), { version: v1, name: 'initial_backend' });
  assert.equal(parseMigrationFilename('initial_backend.sql'), null);
});
test('reports exact match only when ledger names and checksums are present and match', () => {
  const report = reconcileMigrationInventory(
    [{ version: v1, name: 'initial_backend', sha256: hashA }],
    [{ fileName: `${v1}_initial_backend.sql`, sha256: hashA }],
  );
  assert.equal(report.summary.exactReconciliation, true);
});
test('reports missing and extra source migrations separately', () => {
  const report = reconcileMigrationInventory(
    [{ version: v1, name: 'initial_backend' }],
    [{ fileName: `${v2}_atomic_review.sql`, sha256: hashB }],
  );
  assert.equal(report.missingSource[0].version, v1);
  assert.equal(report.extraSource[0].version, v2);
  assert.equal(report.summary.exactReconciliation, false);
});
test('detects name and checksum mismatches', () => {
  const report = reconcileMigrationInventory(
    [{ version: v1, name: 'expected_name', sha256: hashA }],
    [{ fileName: `${v1}_actual_name.sql`, sha256: hashB }],
  );
  assert.equal(report.nameMismatches.length, 1);
  assert.equal(report.checksumMismatches.length, 1);
});
test('does not claim checksum verification when ledger has no hash', () => {
  const report = reconcileMigrationInventory(
    [{ version: v1, name: 'initial_backend' }],
    [{ fileName: `${v1}_initial_backend.sql`, sha256: hashA }],
  );
  assert.equal(report.checksumUnavailable.length, 1);
  assert.equal(report.summary.exactReconciliation, false);
});
test('flags duplicate versions and out-of-order ledger entries', () => {
  const report = reconcileMigrationInventory(
    [{ version: v2, name: 'second' }, { version: v1, name: 'first' }, { version: v1, name: 'duplicate' }],
    [
      { fileName: `${v1}_first.sql`, sha256: hashA },
      { fileName: `${v2}_second.sql`, sha256: hashB },
    ],
  );
  assert.equal(report.summary.duplicateLedgerVersionCount, 1);
  assert.equal(report.summary.ledgerOrderValid, false);
});
test('rejects malformed ledger and SQL source entries', () => {
  assert.throws(() => reconcileMigrationInventory([{ version: 'bad', name: 'x' }], []), /Ledger entry/);
  assert.throws(() => reconcileMigrationInventory([], [{ fileName: 'bad.sql', sha256: hashA }]), /Invalid migration SQL filename/);
});
