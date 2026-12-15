# DEV-120.13 — Original migration package recovery and provenance validation

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-13-migration-provenance-recovery`  
**Base commit:** `d9dd747dccb84f8b21b402d8a7d0e5a9e0f5612b`  
**Scope:** Read-only source discovery and evidence recording. No SQL execution, database writes, deployment, merge, or spending.

## Objective

Recover the original PkaaJobs migration SQL package and an independently governed checksum or archive record. Preserve any recovered source byte-for-byte, establish its custody, and only then compare it with the applied migration ledger using the DEV-120.12 verifier.

Do not reconstruct SQL from migration names, database objects, function definitions, policy descriptions, or the live schema. Do not create a checksum manifest from the same recovered package and treat that as independent authenticity evidence.

## DEV-120.12 baseline recheck

The DEV-120.12 branch exists and compares as 7 commits ahead and 0 behind `pk-jobs-dev-120-11-ledger-snapshot-evidence`. The three added files were fetched from the branch:

- `scripts/verify-migration-checksums.mjs`
- `tests/verify-migration-checksums.test.mjs`
- `docs/dev-120-12-source-checksum-verification.md`

The final test fixture correction is present in commit `d9dd747dccb84f8b21b402d8a7d0e5a9e0f5612b`: the test now contains actual CRLF and LF byte fixtures rather than literal backslash sequences. The verifier hashes raw bytes and reports `UNVERIFIED_EXTERNAL_PROVENANCE`.

**Test limitation:** the prior 9/9 Node run was performed against local files before the final committed escape correction. The final fetched commit has not yet been run byte-for-byte in a local checkout. No GitHub Actions run or status check was returned for that commit. Do not describe the final committed source as test-passed until it is rerun from an exact checkout.

## Recovery searches performed

Searches were run against the GitHub-connected repository index and commit search:

| Search | Scope | Result |
|---|---|---|
| `review_pending_vacancy_atomic` | `pkaateam/PkaaJobs` code search | No matching files returned |
| `20261202023709_build_010_atomic_vacancy_review` | `pkaateam/PkaaJobs` code search | No matching files returned |
| `20261202073855_build_009_atomic_vacancy_review_audit` | `pkaateam/PkaaJobs` code search | No matching files returned |
| `20261202092103_build_009_idempotent_security_incident_creation` | `pkaateam/PkaaJobs` code search | No matching files returned |
| `pkaajobs migration archive` | `pkaateam/PkaaJobs` code search | No matching files returned |
| `supabase migrations` | `pkaateam` organization code search | No matching files returned |
| `pkaajobs` | `pkaateam` organization code search | One README result on the historical main commit; no migration package result |
| `20261202023709` | `pkaateam` commit search | No matching commits returned |
| `review_pending_vacancy_atomic` | `pkaateam` commit search | No matching commits returned |

The connected GitHub account lists three repositories: `pkaateam/PkaaJobs`, `pkaateam/PkaaCV`, and `pkaateam/PkaaHR`. Code search indexing is enabled for PkaaJobs, but not for the two private repositories. Therefore, the organization-wide search is incomplete and does **not** establish that no archive exists in PkaaCV, PkaaHR, an unindexed branch, a release asset, a local backup, or an external archive.

Earlier DEV-120.7 recovery work also recorded no source package in the supplied recovery directory and a 404 for attempted `supabase/migrations` paths on that development branch. These are bounded negative findings, not proof that original migration files never existed.

## Read-only Foundation snapshot

Rechecked the Foundation project `oqpnpmlhmkrdrncczjgp`:

- Status: `ACTIVE_HEALTHY`
- PostgreSQL: 17.12
- Applied migration ledger: 63 entries
- Latest ledger entry: `20261202092103_build_009_idempotent_security_incident_creation`
- Supabase branches: `main` only
- Disposable database branch: none available

The ledger supplies version/name metadata only. It does not provide the original SQL bytes, a package archive, or independent checksums. No SQL was executed and no schema, migration ledger, Auth, Storage, RLS, or production data was changed.

## Recovery disposition

**Status: BLOCKED — original source package and independent provenance evidence not located in the searchable sources available in this pass.**

No SQL files were recovered. No checksum manifest was created. No authenticity claim can be made. Do not proceed to migration replay or isolated RLS acceptance until the source and an independent provenance record are available.

## Required next evidence

1. Locate the original migration ZIP/repository export or the original individual SQL files from the authoritative source or backup.
2. Obtain a separately governed checksum manifest, signed release record, trusted archive digest, or other independently verifiable custody evidence.
3. Record the source location, custodian, retrieval time, original archive filename, archive byte length, package SHA-256, and any signature verification result.
4. Preserve the archive unchanged; extract to a new read-only working copy and record hashes before any normalization or editing.
5. Run the DEV-120.12 verifier against the independently trusted manifest and recovered SQL directory. Investigate every missing, unexpected, duplicate, invalid-name, or checksum-mismatch result.
6. Rerun DEV-120.12 tests from an exact local checkout of commit `d9dd747dccb84f8b21b402d8a7d0e5a9e0f5612b`; retain command output and runtime version.
7. Only after provenance validation, request an authorized disposable Supabase database branch for isolated RLS acceptance.

## Safety boundary

No migration SQL, DDL, DML, RPC, Auth, Storage, RLS, or production write was performed. No deployment, merge, destructive action, or additional expenditure was authorized or attempted.
