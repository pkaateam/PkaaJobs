# DEV-088 — Native vacancy workflow acceptance record

## Objective

Deliver the first PkaaJobs V1.0 employer-to-public-vacancy milestone defined by PK-JOBS-MASTER-001: an employer saves a private draft, submits it for founder review, the founder records a decision, and a signed-out candidate discovers only an approved, verified, unexpired vacancy.

## Current source baseline

- Native candidate source: `develop/ux-r20-final-acceptance`, revision `245e5fac4ca47a61d315ce8fe774bbaf0163c255`.
- Review branch for this incremental harness work: `fix/dev-088-auth-harness-cloud-import-option`.
- Native behavior harness revision: `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`.
- Disposable PostgreSQL acceptance test revision: `41f584f6ce18ad0d7a57e1f8f20f5071ec44b32a`.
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
- GitHub Actions run `49495368014` completed **successfully**. It ran the behavior harness and a disposable PostgreSQL fixture that loads the exact captured `review_pending_vacancy_atomic`, wrapper, revision guard, atomic-decision guard, audit-capture trigger and `is_admin` definitions from the 3 December 2026 Foundation reference snapshot. [Database acceptance run](https://github.com/pkaateam/PkaaJobs/actions/runs/49495368014).
- The disposable database checks approval, rejection reason retention, compare-and-set replay rejection, non-admin denial, self-review denial, unverified/expired/company-owner-mismatch rejection, direct authenticated status-update denial, revision advancement and exact audit-evidence reconciliation.
- This fixture is **not a live Foundation connection**. The source catalog is explicitly marked reference-only and not approved executable restoration. The fixture does not prove that the currently hosted project has these exact definitions, current RLS policies, grants, triggers or data.
- The Node UI tests use synthetic identities and a mocked Foundation transport; the disposable SQL fixture exercises the captured reference definitions. Neither establishes that the hosted Foundation environment currently matches the snapshot, nor proves live RLS, live grants, private storage authorization, actual employer account acceptance or signed-out browser discovery.

## Remaining acceptance work

1. Inspect the live Foundation schema, relevant triggers and RLS policies for `jobs`, `companies`, `user_roles`, and `review_pending_vacancy` before changing application or database code.
2. Reconcile the 3 December reference snapshot with a fresh, authorized read-only Foundation schema capture; then run the same acceptance against the confirmed isolated environment.
3. Add database RLS and signed-out public search/detail acceptance against the confirmed isolated environment, including pending, rejected, closed and expired exclusions and verified-company ownership.
4. Test owner, unrelated employer, candidate, signed-out visitor and founder access against the isolated database.
5. Trace one synthetic vacancy UUID through draft → pending → approved/rejected → public discovery/denial and record environment, actor, revision and observed result.
6. Obtain a revision-bound preview and complete the live workflow checks.

## Guardrails

No production migrations, production database writes, deployment, public release, merge, payment activation, new dependencies or additional expenditure. Preserve existing branches and historical modules. Keep DEV-088 open until the full acceptance trace is reproducible.
