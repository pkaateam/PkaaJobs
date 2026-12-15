# DEV-120.11 — Foundation migration ledger snapshot

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-11-ledger-snapshot-evidence`  
**Base:** `pk-jobs-dev-120-10-migration-inventory-reconciliation`  
**Capture time:** 15 December 2026, 15:21 Asia/Phnom_Penh  
**Source:** Read-only Supabase migration ledger listing for Foundation `oqpnpmlhmkrdrncczjgp`

## Snapshot result

The live ledger returned **63 entries**. The snapshot is stored at `docs/evidence/foundation-migration-ledger-2026-12-15.json` with version and name fields exactly as returned. This is database metadata, not original migration SQL and not a trusted SQL checksum manifest.

- First entry: `20261128234722_pkaajobs_initial_backend`
- Latest entry: `20261202092103_build_009_idempotent_security_incident_creation`
- Entries with SQL source recovered by this work: **0**
- Disposable database branches: **0** (only default `main` is available)
- Reconciliation CLI: **PASS** against the 63-entry snapshot and an empty recovered-SQL directory; output reported 63 missing SQL sources, 0 recovered SQL files, 0 untracked files, 0 duplicate versions, 0 name mismatches, and no ordering mismatch.
- Local Node.js v22.16.0 verification: **10 passed, 0 failed** using a local mirror of the committed reconciliation logic and equivalent test cases, including CLI envelope integration with synthetic data. This was not a byte-for-byte checkout test and no GitHub Actions run was available for the commit.
- RLS acceptance: **not run**

## Safe use

Feed the `migrations` array from this snapshot to the read-only reconciliation utility alongside any later recovered original SQL package. Do not treat a name/version match as proof of provenance. Compute SHA-256 on original recovered bytes before inspection and compare only against an independently trusted manifest when one is available.

## Environment boundary

Foundation is `ACTIVE_HEALTHY`, PostgreSQL 17.12. The branch inventory contains only default `main` (ID `07a36198-aa29-4640-aa8f-3b8537f5749c`). No migration, SQL, Auth, Storage, fixture, RLS policy, production, deployment, merge, or spend operation was performed.
