#!/usr/bin/env node
/**
 * Read-only reconciliation of a normalized Supabase migration ledger export
 * against original SQL files. Never executes or modifies SQL.
 */
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';

const MIGRATION_FILE = /^(\d{14})_(.+)\.sql$/;

export function parseMigrationFilename(fileName) {
  const match = MIGRATION_FILE.exec(basename(fileName));
  if (!match) return null;
  return { version: match[1], name: match[2] };
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalizeLedger(input) {
  const entries = Array.isArray(input) ? input : input?.migrations;
  if (!Array.isArray(entries)) {
    throw new TypeError('Ledger JSON must be an array or an object with a migrations array.');
  }
  return entries.map((entry, index) => {
    if (!entry || typeof entry.version !== 'string' || !/^\d{14}$/.test(entry.version)
      || typeof entry.name !== 'string' || entry.name.trim() === '') {
      throw new TypeError(`Ledger entry ${index} must contain a 14-digit string version and non-empty name.`);
    }
    if (entry.sha256 !== undefined && !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
      throw new TypeError(`Ledger entry ${index} has an invalid sha256 value.`);
    }
    return { version: entry.version, name: entry.name, sha256: entry.sha256?.toLowerCase() };
  });
}

export function reconcileMigrationInventory(ledgerInput, sourceInput) {
  const ledger = normalizeLedger(ledgerInput);
  const sources = sourceInput.map((source) => {
    const parsed = parseMigrationFilename(source.fileName);
    if (!parsed) throw new TypeError(`Invalid migration SQL filename: ${source.fileName}`);
    if (!/^[a-f0-9]{64}$/i.test(source.sha256)) {
      throw new TypeError(`Invalid computed SHA-256 for ${source.fileName}`);
    }
    return { ...parsed, sha256: source.sha256.toLowerCase(), fileName: basename(source.fileName) };
  });

  const ledgerVersions = ledger.map((entry) => entry.version);
  const sourceVersions = sources.map((entry) => entry.version);
  const duplicates = (values) => [...new Set(values.filter((value, i) => values.indexOf(value) !== i))].sort();
  const duplicateLedgerVersions = duplicates(ledgerVersions);
  const duplicateSourceVersions = duplicates(sourceVersions);
  const sourceByVersion = new Map(sources.map((entry) => [entry.version, entry]));
  const ledgerByVersion = new Map(ledger.map((entry) => [entry.version, entry]));

  const missingSource = ledger.filter((entry) => !sourceByVersion.has(entry.version));
  const extraSource = sources.filter((entry) => !ledgerByVersion.has(entry.version));
  const nameMismatches = [];
  const checksumMismatches = [];
  const checksumUnavailable = [];

  for (const entry of ledger) {
    const source = sourceByVersion.get(entry.version);
    if (!source) continue;
    if (entry.name !== source.name) {
      nameMismatches.push({ version: entry.version, ledgerName: entry.name, sourceName: source.name });
    }
    if (entry.sha256) {
      if (entry.sha256 !== source.sha256) {
        checksumMismatches.push({ version: entry.version, expected: entry.sha256, actual: source.sha256 });
      }
    } else {
      checksumUnavailable.push({ version: entry.version, reason: 'Ledger export contains no authoritative SHA-256.' });
    }
  }

  const ledgerOrderValid = ledgerVersions.every((version, index) => index === 0 || ledgerVersions[index - 1] <= version);
  return {
    summary: {
      ledgerCount: ledger.length,
      sourceCount: sources.length,
      missingSourceCount: missingSource.length,
      extraSourceCount: extraSource.length,
      nameMismatchCount: nameMismatches.length,
      checksumMismatchCount: checksumMismatches.length,
      checksumUnavailableCount: checksumUnavailable.length,
      duplicateLedgerVersionCount: duplicateLedgerVersions.length,
      duplicateSourceVersionCount: duplicateSourceVersions.length,
      ledgerOrderValid,
      exactReconciliation: missingSource.length === 0 && extraSource.length === 0
        && nameMismatches.length === 0 && checksumMismatches.length === 0
        && duplicateLedgerVersions.length === 0 && duplicateSourceVersions.length === 0
        && ledgerOrderValid && checksumUnavailable.length === 0,
    },
    missingSource,
    extraSource,
    nameMismatches,
    checksumMismatches,
    checksumUnavailable,
    duplicateLedgerVersions,
    duplicateSourceVersions,
  };
}

export async function buildSourceInventory(sourceDirectory) {
  const names = await readdir(sourceDirectory);
  const inventory = [];
  for (const fileName of names.filter((name) => name.endsWith('.sql')).sort()) {
    if (!parseMigrationFilename(fileName)) {
      throw new TypeError(`Invalid migration SQL filename: ${fileName}`);
    }
    const bytes = await readFile(join(sourceDirectory, fileName));
    inventory.push({ fileName, sha256: sha256(bytes) });
  }
  return inventory;
}

async function main(args) {
  if (args.length !== 2) {
    throw new Error('Usage: node scripts/reconcile-migration-inventory.mjs <ledger.json> <original-sql-directory>');
  }
  const ledger = JSON.parse(await readFile(args[0], 'utf8'));
  const sources = await buildSourceInventory(args[1]);
  const report = reconcileMigrationInventory(ledger, sources);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.summary.exactReconciliation) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Migration inventory audit failed: ${error.message}\n`);
    process.exitCode = 2;
  });
}
