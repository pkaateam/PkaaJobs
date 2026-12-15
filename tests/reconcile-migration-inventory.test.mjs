import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reconcileMigrationInventory } from '../scripts/reconcile-migration-inventory.mjs';

const sqlA = 'select 1;\n';
const sqlB = 'select 2;\n';
const hash = (value) => createHash('sha256').update(value).digest('hex');

test('matches ledger entries to exact versioned source filenames', () => {
  const result = reconcileMigrationInventory({
    ledger: [{ version: '20261201000000', name: 'first' }],
    sourceFiles: [{ path: '20261201000000_first.sql', content: sqlA }],
  });
  assert.equal(result.summary.missingSourceCount, 0);
  assert.equal(result.summary.untrackedSourceCount, 0);
  assert.equal(result.summary.nameMismatchCount, 0);
  assert.equal(result.sourceHashes[0].sha256, hash(sqlA));
});
test('reports ledger entries with no recovered SQL source', () => {
  const result = reconcileMigrationInventory({
    ledger: [{ version: '20261201000000', name: 'first' }],
    sourceFiles: [],
  });
  assert.deepEqual(result.missingSource, [{ version: '20261201000000', name: 'first' }]);
});
test('reports SQL files absent from the ledger', () => {
  const result = reconcileMigrationInventory({
    ledger: [],
    sourceFiles: [{ path: '20261201000000_orphan.sql', content: sqlA }],
  });
  assert.equal(result.summary.untrackedSourceCount, 1);
});
test('reports a name mismatch for a matching version', () => {
  const result = reconcileMigrationInventory({
    ledger: [{ version: '20261201000000', name: 'ledger_name' }],
    sourceFiles: [{ path: '20261201000000_different_name.sql', content: sqlA }],
  });
  assert.deepEqual(result.nameMismatches, [{
    version: '20261201000000', ledgerName: 'ledger_name', sourceNames: ['different_name'],
  }]);
});
test('detects duplicate versions in the ledger and recovered source set', () => {
  const result = reconcileMigrationInventory({
    ledger: [
      { version: '20261201000000', name: 'first' },
      { version: '20261201000000', name: 'second' },
    ],
    sourceFiles: [
      { path: '20261201000000_first.sql', content: sqlA },
      { path: '20261201000000_second.sql', content: sqlB },
    ],
  });
  assert.equal(result.summary.duplicateLedgerVersionCount, 1);
  assert.equal(result.summary.duplicateSourceVersionCount, 1);
});
test('flags invalid SQL filenames without treating them as ledger matches', () => {
  const result = reconcileMigrationInventory({
    ledger: [],
    sourceFiles: [{ path: 'not-a-migration.sql', content: sqlA }],
  });
  assert.equal(result.summary.invalidFilenameCount, 1);
  assert.equal(result.summary.sourceSqlFiles, 0);
});
test('compares hashes only when an independent expected checksum is supplied', () => {
  const result = reconcileMigrationInventory({
    ledger: [{ version: '20261201000000', name: 'first' }],
    sourceFiles: [{ path: '20261201000000_first.sql', content: sqlA }],
    expectedChecksums: { '20261201000000': hash(sqlB) },
  });
  assert.equal(result.summary.checksumMismatchCount, 1);
});
test('reports ledger and source ordering differences', () => {
  const result = reconcileMigrationInventory({
    ledger: [
      { version: '20261202000000', name: 'second' },
      { version: '20261201000000', name: 'first' },
    ],
    sourceFiles: [
      { path: '20261202000000_second.sql', content: sqlB },
      { path: '20261201000000_first.sql', content: sqlA },
    ],
  });
  assert.equal(result.summary.ledgerOrderMismatch, true);
  assert.equal(result.summary.sourceOrderMismatch, true);
  assert.deepEqual(result.orderMismatches.ledger.expected, ['20261201000000', '20261202000000']);
  assert.deepEqual(result.orderMismatches.source.expected, ['20261201000000', '20261202000000']);
});
test('rejects malformed ledger and source input', () => {
  assert.throws(() => reconcileMigrationInventory({ ledger: {}, sourceFiles: [] }), /arrays/);
  assert.throws(() => reconcileMigrationInventory({ ledger: [{ version: 1, name: 'x' }], sourceFiles: [] }), /string version and name/);
  assert.throws(() => reconcileMigrationInventory({ ledger: [], sourceFiles: [{ path: 'x.sql' }] }), /content/);
});

test('CLI accepts the committed snapshot envelope and reports absent source files', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pkaajobs-ledger-'));
  try {
    const ledgerPath = path.join(root, 'ledger.json');
    const migrationsDir = path.join(root, 'migrations');
    await mkdir(migrationsDir);
    await writeFile(ledgerPath, JSON.stringify({
      captured_at: '2026-12-15T15:21:00+07:00',
      migrations: [{ version: '20261201000000', name: 'first' }],
    }));
    const scriptPath = fileURLToPath(new URL('../scripts/reconcile-migration-inventory.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [scriptPath, ledgerPath, migrationsDir], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const output = JSON.parse(run.stdout);
    assert.equal(output.summary.ledgerEntries, 1);
    assert.equal(output.summary.missingSourceCount, 1);
    assert.equal(output.summary.sourceSqlFiles, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
