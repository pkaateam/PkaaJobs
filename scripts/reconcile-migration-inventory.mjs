import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATION_FILE = /^(\d{14})_(.+)\.sql$/;

function sha256(content) {
  return createHash('sha256').update(content).digest('hex');
}

function indexByVersion(items, key) {
  const index = new Map();
  for (const item of items) {
    const version = item.version;
    if (!index.has(version)) index.set(version, []);
    index.get(version).push(item[key]);
  }
  return index;
}

/**
 * Reconcile a read-only migration ledger snapshot against recovered SQL files.
 * A ledger entry is metadata, not proof of the corresponding SQL source.
 */
export function reconcileMigrationInventory({ ledger, sourceFiles, expectedChecksums = {} }) {
  if (!Array.isArray(ledger) || !Array.isArray(sourceFiles)) {
    throw new TypeError('ledger and sourceFiles must both be arrays.');
  }

  const normalizedLedger = ledger.map((entry) => {
    if (!entry || typeof entry.version !== 'string' || typeof entry.name !== 'string') {
      throw new TypeError('Each ledger entry must contain string version and name fields.');
    }
    return { version: entry.version, name: entry.name };
  });

  const normalizedSources = sourceFiles.map((file) => {
    if (!file || typeof file.path !== 'string' || !(typeof file.content === 'string' || Buffer.isBuffer(file.content))) {
      throw new TypeError('Each source file must contain a path and string or Buffer content.');
    }
    const basename = path.basename(file.path);
    const match = basename.match(MIGRATION_FILE);
    if (!match) {
      return { path: file.path, version: null, name: null, sha256: sha256(file.content), invalidFilename: true };
    }
    return {
      path: file.path,
      version: match[1],
      name: match[2],
      sha256: sha256(file.content),
      invalidFilename: false,
    };
  });

  const ledgerIndex = indexByVersion(normalizedLedger, 'name');
  const sourceIndex = indexByVersion(normalizedSources.filter((f) => f.version), 'name');
  const duplicateLedgerVersions = [...ledgerIndex.entries()].filter(([, values]) => values.length > 1)
    .map(([version, names]) => ({ version, names }));
  const duplicateSourceVersions = [...sourceIndex.entries()].filter(([, values]) => values.length > 1)
    .map(([version, names]) => ({ version, names }));

  const ledgerVersions = new Set(ledgerIndex.keys());
  const sourceVersions = new Set(sourceIndex.keys());
  const ledgerOrder = normalizedLedger.map((entry) => entry.version);
  const sourceOrder = normalizedSources.filter((file) => file.version).map((file) => file.version);
  const sortedLedgerOrder = [...ledgerOrder].sort();
  const sortedSourceOrder = [...sourceOrder].sort();
  const orderMismatches = {
    ledger: ledgerOrder.some((version, index) => version !== sortedLedgerOrder[index])
      ? { actual: ledgerOrder, expected: sortedLedgerOrder } : null,
    source: sourceOrder.some((version, index) => version !== sortedSourceOrder[index])
      ? { actual: sourceOrder, expected: sortedSourceOrder } : null,
  };

  const missingSource = normalizedLedger
    .filter((entry) => !sourceVersions.has(entry.version))
    .map(({ version, name }) => ({ version, name }));
  const untrackedSource = normalizedSources
    .filter((file) => file.version && !ledgerVersions.has(file.version))
    .map(({ path: filePath, version, name, sha256: digest }) => ({ path: filePath, version, name, sha256: digest }));

  const nameMismatches = [];
  for (const entry of normalizedLedger) {
    const sourceNames = sourceIndex.get(entry.version);
    if (sourceNames && !sourceNames.includes(entry.name)) {
      nameMismatches.push({ version: entry.version, ledgerName: entry.name, sourceNames });
    }
  }

  const checksumMismatches = [];
  for (const file of normalizedSources) {
    if (!file.version || !Object.hasOwn(expectedChecksums, file.version)) continue;
    const expected = expectedChecksums[file.version];
    if (expected !== file.sha256) {
      checksumMismatches.push({ version: file.version, path: file.path, expected, actual: file.sha256 });
    }
  }

  return {
    summary: {
      ledgerEntries: normalizedLedger.length,
      sourceSqlFiles: normalizedSources.filter((file) => file.version).length,
      invalidFilenameCount: normalizedSources.filter((file) => file.invalidFilename).length,
      missingSourceCount: missingSource.length,
      untrackedSourceCount: untrackedSource.length,
      nameMismatchCount: nameMismatches.length,
      duplicateLedgerVersionCount: duplicateLedgerVersions.length,
      duplicateSourceVersionCount: duplicateSourceVersions.length,
      checksumMismatchCount: checksumMismatches.length,
      ledgerOrderMismatch: Boolean(orderMismatches.ledger),
      sourceOrderMismatch: Boolean(orderMismatches.source),
    },
    missingSource,
    untrackedSource,
    invalidFilenames: normalizedSources.filter((file) => file.invalidFilename).map(({ path: filePath, sha256: digest }) => ({ path: filePath, sha256: digest })),
    nameMismatches,
    duplicateLedgerVersions,
    duplicateSourceVersions,
    checksumMismatches,
    orderMismatches,
    sourceHashes: normalizedSources.filter((file) => file.version).map(({ path: filePath, version, name, sha256: digest }) => ({
      path: filePath, version, name, sha256: digest,
    })),
    note: 'Matching names and hashes do not establish provenance or authenticity. The database ledger does not contain original migration SQL.',
  };
}

async function collectSqlFiles(root, current = root) {
  const entries = await readdir(current, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(current, entry.name);
    if (entry.isDirectory()) files.push(...await collectSqlFiles(root, fullPath));
    else if (entry.isFile() && entry.name.endsWith('.sql')) {
      files.push({ path: path.relative(root, fullPath), content: await readFile(fullPath) });
    }
  }
  return files.sort((a, b) => path.basename(a.path).localeCompare(path.basename(b.path)));
}

async function main() {
  const [ledgerPath, migrationsDirectory, checksumsPath] = process.argv.slice(2);
  if (!ledgerPath || !migrationsDirectory) {
    process.stderr.write('Usage: node scripts/reconcile-migration-inventory.mjs <ledger.json> <migrations-directory> [checksums.json]\n');
    process.exitCode = 2;
    return;
  }
  const ledgerInput = JSON.parse(await readFile(ledgerPath, 'utf8'));
  const ledger = Array.isArray(ledgerInput) ? ledgerInput : ledgerInput?.migrations;
  if (!Array.isArray(ledger)) throw new TypeError('Ledger JSON must be an array or an object containing a migrations array.');
  const sourceFiles = await collectSqlFiles(migrationsDirectory);
  const expectedChecksums = checksumsPath ? JSON.parse(await readFile(checksumsPath, 'utf8')) : {};
  const result = reconcileMigrationInventory({ ledger, sourceFiles, expectedChecksums });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  main().catch((error) => {
    process.stderr.write('Migration inventory reconciliation failed: ' + error.message + '\n');
    process.exitCode = 1;
  });
}
