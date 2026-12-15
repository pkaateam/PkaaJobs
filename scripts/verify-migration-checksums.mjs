import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MANIFEST_SCHEMA = 'pkaajobs.migration-checksum-manifest';
const MIGRATION_FILE = /^(\d{14})_(.+)\.sql$/;
const SHA256 = /^[a-f0-9]{64}$/;
const VERSION = /^\d{14}$/;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function exactKeys(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be an object.`);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new TypeError(`${label} must contain exactly: ${expected.join(', ')}.`);
  }
}

/** Validate a versioned checksum manifest. Validation does not establish trust. */
export function validateChecksumManifest(manifest) {
  exactKeys(manifest, ['schema', 'schema_version', 'algorithm', 'provenance', 'entries'], 'Manifest');
  if (manifest.schema !== MANIFEST_SCHEMA || manifest.schema_version !== 1 || manifest.algorithm !== 'sha256') {
    throw new TypeError('Unsupported checksum manifest schema, version, or algorithm.');
  }
  exactKeys(manifest.provenance, ['source', 'captured_at', 'verification_method'], 'Manifest provenance');
  for (const field of ['source', 'verification_method']) {
    if (typeof manifest.provenance[field] !== 'string' || !manifest.provenance[field].trim()) {
      throw new TypeError(`Manifest provenance ${field} must be a non-empty string.`);
    }
  }
  if (typeof manifest.provenance.captured_at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T/.test(manifest.provenance.captured_at) ||
      Number.isNaN(Date.parse(manifest.provenance.captured_at))) {
    throw new TypeError('Manifest provenance captured_at must be a valid ISO-8601 timestamp.');
  }
  if (!Array.isArray(manifest.entries)) throw new TypeError('Manifest entries must be an array.');
  const seen = new Set();
  for (const entry of manifest.entries) {
    exactKeys(entry, ['version', 'sha256'], 'Manifest entry');
    if (typeof entry.version !== 'string' || !VERSION.test(entry.version)) {
      throw new TypeError('Manifest entry version must be a 14-digit string.');
    }
    if (typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256)) {
      throw new TypeError(`Manifest entry ${entry.version} must contain a lowercase SHA-256 hex digest.`);
    }
    if (seen.has(entry.version)) throw new TypeError(`Duplicate manifest version: ${entry.version}.`);
    seen.add(entry.version);
  }
  return manifest;
}

/** Hash original bytes; no normalization, decoding, or file rewriting occurs. */
export function verifyMigrationChecksums({ manifest, sourceFiles }) {
  validateChecksumManifest(manifest);
  if (!Array.isArray(sourceFiles)) throw new TypeError('sourceFiles must be an array.');
  const sources = sourceFiles.map((file) => {
    if (!file || typeof file.path !== 'string' || !(Buffer.isBuffer(file.content) || file.content instanceof Uint8Array)) {
      throw new TypeError('Each source file must contain a path and raw Buffer/Uint8Array content.');
    }
    const basename = path.posix.basename(file.path.replaceAll('\\\\', '/'));
    const match = basename.match(MIGRATION_FILE);
    return { path: file.path, version: match?.[1] ?? null, name: match?.[2] ?? null,
      sha256: sha256(file.content), invalidFilename: !match };
  });
  const byVersion = new Map();
  for (const source of sources) {
    if (!source.version) continue;
    if (!byVersion.has(source.version)) byVersion.set(source.version, []);
    byVersion.get(source.version).push(source);
  }
  const manifestByVersion = new Map(manifest.entries.map((entry) => [entry.version, entry.sha256]));
  const duplicateSourceVersions = [...byVersion.entries()].filter(([, items]) => items.length > 1)
    .map(([version, items]) => ({
      version, paths: items.map((item) => item.path), names: items.map((item) => item.name),
      hashes: items.map((item) => item.sha256),
      conflicting: new Set(items.map((item) => `${item.name}\0${item.sha256}`)).size > 1,
    }));
  const missingSources = manifest.entries.filter((entry) => !byVersion.has(entry.version))
    .map(({ version, sha256: expected }) => ({ version, expected }));
  const unexpectedSources = sources.filter((source) => source.version && !manifestByVersion.has(source.version))
    .map(({ path: sourcePath, version, name, sha256: actual }) => ({ path: sourcePath, version, name, actual }));
  const checksumMismatches = [];
  for (const source of sources) {
    if (!source.version || !manifestByVersion.has(source.version)) continue;
    const expected = manifestByVersion.get(source.version);
    if (source.sha256 !== expected) checksumMismatches.push({ version: source.version, path: source.path, expected, actual: source.sha256 });
  }
  const invalidFilenames = sources.filter((source) => source.invalidFilename)
    .map(({ path: sourcePath, sha256: digest }) => ({ path: sourcePath, sha256: digest }));
  const summary = {
    manifestEntries: manifest.entries.length,
    recoveredSqlFiles: sources.filter((source) => source.version).length,
    missingSourceCount: missingSources.length,
    unexpectedSourceCount: unexpectedSources.length,
    duplicateSourceVersionCount: duplicateSourceVersions.length,
    conflictingSourceVersionCount: duplicateSourceVersions.filter((item) => item.conflicting).length,
    checksumMismatchCount: checksumMismatches.length,
    invalidFilenameCount: invalidFilenames.length,
  };
  return {
    summary, missingSources, unexpectedSources, duplicateSourceVersions, checksumMismatches, invalidFilenames,
    sourceHashes: sources.filter((source) => source.version)
      .map(({ path: sourcePath, version, name, sha256: digest }) => ({ path: sourcePath, version, name, sha256: digest })),
    manifestProvenance: { ...manifest.provenance },
    trustStatus: 'UNVERIFIED_EXTERNAL_PROVENANCE',
    note: 'This tool validates manifest structure and compares raw-byte hashes. It cannot authenticate the issuer, capture process, or chain of custody. Establish manifest trust independently before treating matches as authenticity evidence.',
  };
}

/** Fail closed on hidden entries, symlinks, and non-regular filesystem objects. */
export async function collectOriginalSqlFiles(root, current = root) {
  const entries = await readdir(current, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) throw new Error(`Hidden filesystem entry is not allowed: ${path.relative(root, path.join(current, entry.name))}`);
    const fullPath = path.join(current, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${path.relative(root, fullPath)}`);
    if (entry.isDirectory()) files.push(...await collectOriginalSqlFiles(root, fullPath));
    else if (entry.isFile() && entry.name.endsWith('.sql')) files.push({ path: path.relative(root, fullPath), content: await readFile(fullPath) });
    else if (!entry.isFile()) throw new Error(`Non-regular filesystem entry is not allowed: ${path.relative(root, fullPath)}`);
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function main() {
  const [manifestPath, migrationsDirectory] = process.argv.slice(2);
  if (!manifestPath || !migrationsDirectory) {
    process.stderr.write('Usage: node scripts/verify-migration-checksums.mjs <manifest.json> <recovered-migrations-directory>\\n');
    process.exitCode = 2; return;
  }
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const sourceFiles = await collectOriginalSqlFiles(migrationsDirectory);
  const result = verifyMigrationChecksums({ manifest, sourceFiles });
  process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
  if (result.summary.missingSourceCount || result.summary.unexpectedSourceCount ||
      result.summary.duplicateSourceVersionCount || result.summary.checksumMismatchCount ||
      result.summary.invalidFilenameCount) process.exitCode = 1;
}
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  main().catch((error) => {
    process.stderr.write('Migration checksum verification failed: ' + error.message + '\\n');
    process.exitCode = 1;
  });
}
