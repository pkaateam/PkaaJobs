import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collectOriginalSqlFiles, validateChecksumManifest, verifyMigrationChecksums } from '../scripts/verify-migration-checksums.mjs';

const bytes = Buffer.from('select 1;\\r\\n', 'utf8');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const version = '20261201000000';
const manifest = (entries = [{ version, sha256: digest(bytes) }]) => ({
  schema: 'pkaajobs.migration-checksum-manifest',
  schema_version: 1,
  algorithm: 'sha256',
  provenance: { source: 'independent archive register', captured_at: '2026-12-15T12:00:00Z', verification_method: 'operator-verified source package' },
  entries,
});

test('accepts the strict version 1 manifest shape', () => assert.equal(validateChecksumManifest(manifest()).entries.length, 1));
test('rejects unknown schema versions and unknown fields', () => {
  assert.throws(() => validateChecksumManifest({ ...manifest(), schema_version: 2 }), /Unsupported/);
  assert.throws(() => validateChecksumManifest({ ...manifest(), unexpected: true }), /exactly/);
});
test('rejects malformed digests, versions and duplicate manifest versions', () => {
  assert.throws(() => validateChecksumManifest(manifest([{ version, sha256: 'ABC' }])), /lowercase SHA-256/);
  assert.throws(() => validateChecksumManifest(manifest([{ version: '123', sha256: digest(bytes) }])), /14-digit/);
  assert.throws(() => validateChecksumManifest(manifest([{ version, sha256: digest(bytes) }, { version, sha256: digest(bytes) }])), /Duplicate/);
});
test('compares SHA-256 against original bytes without newline normalization', () => {
  const result = verifyMigrationChecksums({ manifest: manifest(), sourceFiles: [{ path: `${version}_first.sql`, content: bytes }] });
  assert.equal(result.summary.checksumMismatchCount, 0);
  assert.equal(result.trustStatus, 'UNVERIFIED_EXTERNAL_PROVENANCE');
  const changed = verifyMigrationChecksums({ manifest: manifest(), sourceFiles: [{ path: `${version}_first.sql`, content: Buffer.from('select 1;\\n') }] });
  assert.equal(changed.summary.checksumMismatchCount, 1);
});
test('reports missing and unexpected source versions', () => {
  const result = verifyMigrationChecksums({ manifest: manifest(), sourceFiles: [{ path: '20261202000000_extra.sql', content: bytes }] });
  assert.equal(result.summary.missingSourceCount, 1);
  assert.equal(result.summary.unexpectedSourceCount, 1);
});
test('reports duplicate and conflicting source versions', () => {
  const result = verifyMigrationChecksums({ manifest: manifest(), sourceFiles: [
    { path: `${version}_first.sql`, content: bytes },
    { path: `${version}_renamed.sql`, content: Buffer.from('different') },
  ] });
  assert.equal(result.summary.duplicateSourceVersionCount, 1);
  assert.equal(result.summary.conflictingSourceVersionCount, 1);
});
test('reports invalid migration filenames', () => {
  const result = verifyMigrationChecksums({ manifest: manifest([]), sourceFiles: [{ path: 'bad-name.sql', content: bytes }] });
  assert.equal(result.summary.invalidFilenameCount, 1);
});
test('collector reads nested SQL as bytes and ignores no hidden or symlinked entries', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pkaajobs-checksums-'));
  try {
    await mkdir(path.join(root, 'nested'));
    await writeFile(path.join(root, 'nested', `${version}_first.sql`), bytes);
    const files = await collectOriginalSqlFiles(root);
    assert.equal(Buffer.isBuffer(files[0].content), true);
    assert.deepEqual(files[0].content, bytes);
    await writeFile(path.join(root, '.hidden.sql'), bytes);
    await assert.rejects(() => collectOriginalSqlFiles(root), /Hidden filesystem entry/);
    await rm(path.join(root, '.hidden.sql'));
    await symlink(path.join(root, 'nested'), path.join(root, 'linked'));
    await assert.rejects(() => collectOriginalSqlFiles(root), /Symbolic links/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test('CLI emits an unverified trust status and exits nonzero on mismatch', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pkaajobs-checksum-cli-'));
  try {
    const dir = path.join(root, 'sql'); await mkdir(dir);
    const manifestPath = path.join(root, 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(manifest()));
    await writeFile(path.join(dir, `${version}_first.sql`), 'altered');
    const script = fileURLToPath(new URL('../scripts/verify-migration-checksums.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [script, manifestPath, dir], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.equal(JSON.parse(run.stdout).trustStatus, 'UNVERIFIED_EXTERNAL_PROVENANCE');
    assert.match(JSON.parse(run.stdout).checksumMismatches[0].actual, /^[a-f0-9]{64}$/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
