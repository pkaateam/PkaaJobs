# DEV-120.10 — Migration inventory reconciliation utility

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-10-migration-inventory-audit`  
**Base:** `pk-jobs-dev-120-9-preflight-hardening`  
**Change type:** Read-only local inventory and checksum reconciliation

## Purpose

Provide a deterministic local audit for a normalized, read-only migration ledger export and a separately recovered original SQL directory. This utility does not connect to Supabase, execute SQL, modify source files, or create migration history.

## Input contract

Ledger JSON is either an array or an object with a `migrations` array. Each entry requires a 14-digit string `version` and non-empty `name`. An optional `sha256` must be a 64-character hexadecimal digest. Only an explicitly supplied ledger SHA-256 is treated as an authoritative comparison value.

Original source files must be named `<14-digit-version>_<migration-name>.sql`. The utility hashes each file's raw bytes with SHA-256.

## Run

```sh
node scripts/reconcile-migration-inventory.mjs <ledger.json> <original-sql-directory>
```

The JSON report separates missing source files, extra source files, name mismatches, checksum mismatches, unavailable ledger checksums, duplicate versions, and ledger ordering. A non-exact result exits non-zero. Missing ledger checksums are explicitly reported as unavailable; they are never inferred from the database or migration name.

## Safety and limitations

- No Supabase, Netlify, Auth, Storage, SQL, migration, policy, fixture, or production operation is performed.
- The ledger input must be exported/read by an independently authorized read-only process; this utility does not retrieve it.
- A ledger without authoritative hashes cannot establish byte-for-byte migration authenticity. The report will not mark that inventory as exact.
- Matching version/name/checksum is evidence of inventory consistency, not proof that a migration was applied successfully or that live schema is correct.
- Original migration SQL remains unrecovered in the inspected authorized GitHub repository searches. The inventory tool is prepared for use only if authentic originals are recovered.
- No production changes, deployment, merge, deletion, or additional expenditure occurred.
