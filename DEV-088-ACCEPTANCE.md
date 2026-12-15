# DEV-088 — Native vacancy workflow acceptance record

## Objective

Deliver the first PkaaJobs V1.0 employer-to-public-vacancy milestone defined by PK-JOBS-MASTER-001: an employer saves a private draft, submits it for founder review, the founder records a decision, and a signed-out candidate discovers only an approved, verified, unexpired vacancy.

## Current source baseline

- Native candidate source: `develop/ux-r20-final-acceptance`, revision `245e5fac4ca47a61d315ce8fe774bbaf0163c255`.
- Review branch for this incremental harness work: `fix/dev-088-auth-harness-cloud-import-option`.
- Native behavior harness revision: `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`.
- Disposable PostgreSQL acceptance test revision: `d98d8be9d4003aeece065193ae1789f8317988a2`.
- CI workflow: `.github/workflows/dev-088-vacancy-acceptance.yml` (PostgreSQL image pinned to the verified digest used in run `49497301410`).
- PRs #4 and #5 remain draft and unmerged.
- Production remains unchanged; the site retains `noindex`.

## Implemented in this increment

Added DEV-088 synthetic acceptance coverage to the existing `tests/auth-behavior.mjs` harness. The submission block extracts and executes the actual `submitCloudVacancy` adapter from `index.html`; the moderation block extracts and executes the actual `loadAdminVacancyPage` function. The tests do not reimplement either native code path.

The tests cover:

- Employer session and owned-company gating before any Foundation request.
- Allowed `draft` and `pending` statuses; rejection of unsupported status values.
- Exact insert payload fields, authenticated `created_by`, stable per-request UUID and representation response contract.
- Ambiguous insert recovery through a read-after-write query scoped to both generated vacancy UUID and authenticated owner.
- Fail-closed behavior when the read-after-write result does not confirm exactly one matching row.
- Discarding an asynchronous completion after the authenticated session generation changes.
- Founder queue filtering to pending rows and role/session gating.
- Self-review prevention for both approval and rejection.
- Approval eligibility requires verified company ownership and an unexpired vacancy.
- Rejection requires a reason; the RPC receives the expected `updated_at` revision and exact decision.
- Fail-closed behavior when the moderation RPC does not return the exact vacancy UUID.
- Source-contract assertions for signed-out database search and shared refresh: approved status, verified company, company/creator consistency, and current expiry.

The public-discovery assertions inspect the exact native query and row-validation source; they do not execute a signed-out browser session or prove the database's RLS policy.

## Verification status

- Native behavior harness revision: `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`.
- Added `.github/workflows/dev-088-vacancy-acceptance.yml`, scoped to this review branch and pull requests targeting `main`; it runs Node 22 syntax and behavior checks without secrets or database writes.
- GitHub Actions run `49494194573` completed **successfully** on 15 December 2026. The exact run includes the four DEV-088 submission assertions, four founder moderation assertions, and the public discovery source-contract assertion. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49494194573).
- The first CI attempt exposed incorrect synthetic DOM child indexes; corrected in harness revision `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`, then reran successfully.
- An earlier database-fixture attempt exposed missing SQL statement separators between captured function definitions; the fixture was corrected before acceptance.
- GitHub Actions run `49495368014` completed **successfully** for the first disposable PostgreSQL function/trigger fixture.
- Expanded RLS and ACL acceptance passed in GitHub Actions run `49496607737` on 15 December 2026. It uses the 3 December 2026 captured policy/privilege catalog and checks signed-out public visibility and owner isolation. [Expanded database acceptance run](https://github.com/pkaateam/PkaaJobs/actions/runs/49496607737).
- The disposable database checks approval, rejection reason retention, compare-and-set replay rejection, non-admin denial, self-review denial, unverified/expired/company-owner-mismatch rejection, direct authenticated status-update denial, revision advancement and exact audit-evidence reconciliation. It also installs the captured `jobs`/`companies` SELECT and INSERT RLS policies plus the administrator ALL policies, verifies RPC/trigger function ACL boundaries, checks employer-owned pending insertion, rejects unrelated-employer/candidate insertion, and confirms signed-out/candidate public visibility versus employer-owned private rows.
- This fixture is **not a live Foundation connection**. The source catalog is explicitly marked reference-only and not approved executable restoration. The fixture does not prove that the currently hosted project has these exact definitions, current RLS policies, grants, triggers or data.
- The Node UI tests use synthetic identities and a mocked Foundation transport; the disposable SQL fixture exercises the captured reference definitions. Neither establishes that the hosted Foundation environment currently matches the snapshot, nor proves live RLS, live grants, private storage authorization, actual employer account acceptance or signed-out browser discovery.

### Latest CI regression and correction — 15 December 2026

- Workflow run `49495275397` (attempt 9) passed the Node native behavior harness and syntax checks but failed while PostgreSQL parsed the combined captured-function installation batch (`syntax error at or near CREATE`, at the second function definition).
- Corrected `tests/dev-088-vacancy-db.mjs` in commit `2f2794aeddf20a416595bcc789d2a7e9498c403e`: each fingerprint-captured function is now installed in its own `psql` invocation, with an explicit assertion that the definition ends at its `$function# DEV-088 — Native vacancy workflow acceptance record

## Objective

Deliver the first PkaaJobs V1.0 employer-to-public-vacancy milestone defined by PK-JOBS-MASTER-001: an employer saves a private draft, submits it for founder review, the founder records a decision, and a signed-out candidate discovers only an approved, verified, unexpired vacancy.

## Current source baseline

- Native candidate source: `develop/ux-r20-final-acceptance`, revision `245e5fac4ca47a61d315ce8fe774bbaf0163c255`.
- Review branch for this incremental harness work: `fix/dev-088-auth-harness-cloud-import-option`.
- Native behavior harness revision: `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`.
- Disposable PostgreSQL acceptance test revision: `d98d8be9d4003aeece065193ae1789f8317988a2`.
- CI workflow revision: `b306db808842fdc4f2160a98a5ad7745924b9a74`.
- PRs #4 and #5 remain draft and unmerged.
- Production remains unchanged; the site retains `noindex`.

## Implemented in this increment

Added DEV-088 synthetic acceptance coverage to the existing `tests/auth-behavior.mjs` harness. The submission block extracts and executes the actual `submitCloudVacancy` adapter from `index.html`; the moderation block extracts and executes the actual `loadAdminVacancyPage` function. The tests do not reimplement either native code path.

The tests cover:

- Employer session and owned-company gating before any Foundation request.
- Allowed `draft` and `pending` statuses; rejection of unsupported status values.
- Exact insert payload fields, authenticated `created_by`, stable per-request UUID and representation response contract.
- Ambiguous insert recovery through a read-after-write query scoped to both generated vacancy UUID and authenticated owner.
- Fail-closed behavior when the read-after-write result does not confirm exactly one matching row.
- Discarding an asynchronous completion after the authenticated session generation changes.
- Founder queue filtering to pending rows and role/session gating.
- Self-review prevention for both approval and rejection.
- Approval eligibility requires verified company ownership and an unexpired vacancy.
- Rejection requires a reason; the RPC receives the expected `updated_at` revision and exact decision.
- Fail-closed behavior when the moderation RPC does not return the exact vacancy UUID.
- Source-contract assertions for signed-out database search and shared refresh: approved status, verified company, company/creator consistency, and current expiry.

The public-discovery assertions inspect the exact native query and row-validation source; they do not execute a signed-out browser session or prove the database's RLS policy.

## Verification status

- Native behavior harness revision: `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`.
- Added `.github/workflows/dev-088-vacancy-acceptance.yml`, scoped to this review branch and pull requests targeting `main`; it runs Node 22 syntax and behavior checks without secrets or database writes.
- GitHub Actions run `49494194573` completed **successfully** on 15 December 2026. The exact run includes the four DEV-088 submission assertions, four founder moderation assertions, and the public discovery source-contract assertion. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49494194573).
- The first CI attempt exposed incorrect synthetic DOM child indexes; corrected in harness revision `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`, then reran successfully.
- An earlier database-fixture attempt exposed missing SQL statement separators between captured function definitions; the fixture was corrected before acceptance.
- GitHub Actions run `49495368014` completed **successfully** for the first disposable PostgreSQL function/trigger fixture.
- Expanded RLS and ACL acceptance passed in GitHub Actions run `49496607737` on 15 December 2026. It uses the 3 December 2026 captured policy/privilege catalog and checks signed-out public visibility and owner isolation. [Expanded database acceptance run](https://github.com/pkaateam/PkaaJobs/actions/runs/49496607737).
- The disposable database checks approval, rejection reason retention, compare-and-set replay rejection, non-admin denial, self-review denial, unverified/expired/company-owner-mismatch rejection, direct authenticated status-update denial, revision advancement and exact audit-evidence reconciliation. It also installs the captured `jobs`/`companies` SELECT and INSERT RLS policies plus the administrator ALL policies, verifies RPC/trigger function ACL boundaries, checks employer-owned pending insertion, rejects unrelated-employer/candidate insertion, and confirms signed-out/candidate public visibility versus employer-owned private rows.
- This fixture is **not a live Foundation connection**. The source catalog is explicitly marked reference-only and not approved executable restoration. The fixture does not prove that the currently hosted project has these exact definitions, current RLS policies, grants, triggers or data.
- The Node UI tests use synthetic identities and a mocked Foundation transport; the disposable SQL fixture exercises the captured reference definitions. Neither establishes that the hosted Foundation environment currently matches the snapshot, nor proves live RLS, live grants, private storage authorization, actual employer account acceptance or signed-out browser discovery.

 delimiter. Trigger/policy setup follows only after all functions install.
- - Corrected run `49497301410` completed **successfully**: all native behavior, syntax, disposable PostgreSQL startup, moderation/audit database acceptance and cleanup steps passed. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49497301410).
- Removed the now-unused combined SQL assembly variable; each captured function remains installed separately. The workflow now pins the PostgreSQL 16 image to the digest actually pulled by the successful run, reducing mutable-tag drift.

### Reproducibility hardening — 15 December 2026

- Pinned the disposable PostgreSQL 16 container to the exact image digest observed in the successful isolated run (`sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a`). No application dependency or hosted service was added.
- Removed the obsolete combined SQL-definition assembly variable; the fixture now installs each reference function in a separate `psql` invocation.
- The first workflow attempt after the pin was cancelled by branch concurrency while the next commit arrived. A subsequent run is required to verify the pinned image and cleanup path together; the prior unpinned run `49497301410` remains the last completed green result.

## Remaining acceptance work

1. Inspect the live Foundation schema, relevant triggers and RLS policies for `jobs`, `companies`, `user_roles`, and `review_pending_vacancy` before changing application or database code.
2. Reconcile the 3 December reference snapshot with a fresh, authorized read-only Foundation schema capture; then run the same acceptance against the confirmed isolated environment.
3. Reconcile the reference-policy fixture with a fresh authorized isolated Foundation capture, then test actual PostgREST signed-out search/detail and cross-account reads; the current RLS test still uses captured policies, not a live environment.
4. Test owner, unrelated employer, candidate, signed-out visitor and founder access against the isolated database.
5. Trace one synthetic vacancy UUID through draft → pending → approved/rejected → public discovery/denial and record environment, actor, revision and observed result.
6. Obtain a revision-bound preview and complete the live workflow checks.

## Guardrails

No production migrations, production database writes, deployment, public release, merge, payment activation, new dependencies or additional expenditure. Preserve existing branches and historical modules. Keep DEV-088 open until the full acceptance trace is reproducible.
