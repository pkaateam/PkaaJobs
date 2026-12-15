# DEV-120.8 — Isolated RLS target preflight

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-8-isolated-rls-preflight`  
**Base:** `pk-jobs-dev-120-7-migration-recovery-gate`  
**Change type:** Local-tested, fail-closed preflight utility; no database connectivity

## Purpose

Add a safety gate that future RLS acceptance automation must pass before it can be extended to connect to a database or create fixtures. The utility validates only caller-supplied/provider-derived target metadata. It does not discover or authenticate a Supabase target and does not connect to any service.

## Gate requirements

The preflight passes only when all conditions hold:

- `SUPABASE_PROJECT_REF` is non-empty and is not the known shared Foundation main project ref `oqpnpmlhmkrdrncczjgp`.
- `SUPABASE_BRANCH_ID` is non-empty and supplied from provider branch metadata.
- `SUPABASE_BRANCH_NAME` is non-empty and is not `main` (case-insensitive).
- `SUPABASE_BRANCH_IS_DEFAULT` is exactly `false`.
- `PKJOBS_RLS_TEST_TARGET` is exactly `isolated` as an explicit operator opt-in.

Missing, malformed or ambiguous metadata fails closed. The script prints validation errors only; it never prints credentials or environment contents.

## Files

- `scripts/assert-isolated-supabase-target.mjs` — pure metadata validator and CLI entry point.
- `tests/assert-isolated-supabase-target.test.mjs` — Node built-in test suite.

## Local evidence

Executed with Node.js v22.16.0:

`node --test tests/assert-isolated-supabase-target.test.mjs`

Result: **8 passed, 0 failed**.

Executed the CLI with an empty environment. It exited with status 1 and listed all five missing isolation requirements. This confirms the default/incomplete configuration is blocked.

## Limitations and safety boundary

- This is unit-tested validation logic, not a Supabase connection test or RLS acceptance test.
- Metadata is not cryptographically attested by this script. The operator must obtain the project ref, branch ID, branch name and default-branch status from the provider immediately before execution.
- The script does not validate migration checksums, schema parity, database role grants, RLS policies, storage policies or fixture cleanup.
- The original migration SQL package remains unrecovered.
- Foundation currently has only its shared `main` branch; therefore no safe live RLS target is available and the RLS matrix remains unexecuted.
- Do not add credentials, database clients, fixture creation, migrations, policy changes or remote execution until a genuinely disposable target and authoritative migration sources are available.

## Change statement

No Supabase or Netlify calls were made by this utility. No SQL, Auth, Storage, production website, deployment, merge, deletion or expenditure occurred. The change is isolated to a new development branch and local Node tests.
