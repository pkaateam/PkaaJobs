# DEV-120.10 — Read-only migration inventory reconciliation

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-10-migration-inventory-reconciliation`  
**Base:** `pk-jobs-dev-120-9-preflight-hardening`  
**Change type:** Local-only migration inventory utility and synthetic tests

## Purpose

Provide a safe way to compare a read-only Supabase migration-ledger export with recovered original SQL files. This does not recover source files, infer SQL from the live schema, or execute migrations.

## Recovery search evidence

The authorized GitHub account exposed three PkaaTeam repositories in the current repository inventory: PkaaJobs (public and code-search indexed), PkaaCV (private and not code-search indexed), and PkaaHR (private and not code-search indexed). Searches of the indexed organization scope for the exact initial migration filename, exact atomic vacancy-review migration filename, `review_pending_vacancy_atomic`, `supabase/migrations`, and the PkaaJobs historical archive terms returned no matches.

This is a bounded search result, not proof that no founder archive, local archive, unindexed private repository content, or external backup exists. The exact initial and atomic vacancy-review migration paths were also probed directly on the accessible PkaaCV and PkaaHR default branches; all four content requests returned GitHub 404. This establishes only that those exact paths were not available there, not that the repositories contain no other archive paths. The exact original SQL package remains unrecovered in the sources inspected.

## Utility

`scripts/reconcile-migration-inventory.mjs` accepts:
- a JSON array of ledger entries with string `version` and `name` fields;
- a directory containing recovered `.sql` files named `<14-digit-version>_<name>.sql`;
- optionally, an independent JSON object mapping versions to trusted SHA-256 checksums.

It reports missing source files, untracked SQL files, invalid filenames, version/name mismatches, duplicate versions, ledger/source ordering differences, source SHA-256 hashes, and mismatches against independently supplied checksums. It is read-only.

Example:

```sh
node scripts/reconcile-migration-inventory.mjs ledger.json ./recovered-migrations checksums.json
```

The ledger itself has no SQL checksum field in the data available for this task. Hashes computed from recovered files therefore identify those bytes; they do not prove those bytes are the originals unless compared with a separately trusted manifest.

## Verification

```sh
node --test tests/reconcile-migration-inventory.test.mjs
```

The test suite uses synthetic SQL strings and synthetic ledger records only. No real migration SQL is included.

## Current environment boundary

The current Supabase project check reports Foundation `oqpnpmlhmkrdrncczjgp` as `ACTIVE_HEALTHY`, PostgreSQL 17.12. The current branch inventory contains only the default `main` branch (ID `07a36198-aa29-4640-aa8f-3b8537f5749c`). The migration ledger contains 63 entries, from `20261128234722_pkaajobs_initial_backend` through `20261202092103_build_009_idempotent_security_incident_creation`.

There is no confirmed disposable database branch. Do not run RLS acceptance, apply migrations, create fixtures, or write to shared main. The 18-case RLS matrix remains unexecuted.

No SQL, Auth, Storage, production website, Netlify, deployment, merge, deletion, additional project, or expenditure occurred.
