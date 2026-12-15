# DEV-120.12 — Recovered migration source checksum verification

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-12-source-checksum-verification`  
**Base:** `pk-jobs-dev-120-11-ledger-snapshot-evidence`  
**Scope:** Local/read-only source-package verification. No SQL execution or database writes.

## Deliverables

- `scripts/verify-migration-checksums.mjs` validates a strict manifest schema and compares SHA-256 digests against recovered SQL files.
- `tests/verify-migration-checksums.test.mjs` covers manifest validation, raw-byte hashing, missing/unexpected sources, duplicate/conflicting versions, invalid names, filesystem boundaries and CLI exit behavior.

## Manifest format (version 1)

A manifest contains exactly these top-level keys:

```json
{
  "schema": "pkaajobs.migration-checksum-manifest",
  "schema_version": 1,
  "algorithm": "sha256",
  "provenance": {
    "source": "independent archive register",
    "captured_at": "2026-12-15T12:00:00Z",
    "verification_method": "operator-verified source package"
  },
  "entries": [
    {
      "version": "20261201000000",
      "sha256": "<64 lowercase hexadecimal characters>"
    }
  ]
}
```

The example digest is intentionally a placeholder, not a trusted checksum. Do not generate a manifest from the same recovered package and then use it to claim that package is authentic. Populate entries only from a separately governed source whose custody and issuer have been independently established. This implementation validates format and comparison; it does not cryptographically authenticate the issuer, provenance claims, or chain of custody.

## Run

```sh
node scripts/verify-migration-checksums.mjs <manifest.json> <recovered-migrations-directory>
node --test tests/verify-migration-checksums.test.mjs
```

Exit status is nonzero for missing or unexpected sources, duplicate source versions, checksum mismatches, invalid migration filenames, or a validation/filesystem error. Original SQL files are read as bytes and never rewritten. Hidden entries, symlinks and non-regular filesystem objects fail closed rather than being silently skipped.

## Verification evidence

- Local Node test run: **9 passed, 0 failed** against the newly authored local source files in `/tmp/pkaajobs-dev12012/`.
- This is not a byte-for-byte checkout test of a fetched Git commit and is not a GitHub Actions run.
- No trusted checksum manifest or recovered original SQL package was available at implementation time. Therefore no real migration source was authenticated or checksum-accepted.
- DEV-120.11 ledger snapshot records 63 applied migration metadata entries and zero recovered SQL files. The ledger remains metadata, not SQL source.
- No SQL was executed; no Supabase schema, migration ledger, Auth, Storage, RLS, production, deployment, merge or spending operation was performed.
- RLS acceptance remains blocked until an authorized disposable database branch is available.

## Next gate

Obtain an original migration archive and an independently trusted checksum manifest with documented custody. Preserve source bytes, record package-level hashes, run this verifier, investigate every mismatch or duplicate, and only then prepare isolated RLS acceptance. Do not reconstruct missing SQL from migration names or the live schema.
