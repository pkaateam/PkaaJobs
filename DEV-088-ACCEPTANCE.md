# DEV-088 — Native vacancy workflow acceptance record

## Objective

Deliver the first PkaaJobs V1.0 employer-to-public-vacancy milestone defined by PK-JOBS-MASTER-001: an employer saves a private draft, submits it for founder review, the founder records a decision, and a signed-out candidate discovers only an approved, verified, unexpired vacancy.

## Current source baseline

- Native candidate source: `develop/ux-r20-final-acceptance`, revision `245e5fac4ca47a61d315ce8fe774bbaf0163c255`.
- Review branch for this incremental harness work: `fix/dev-088-auth-harness-cloud-import-option`.
- Latest harness revision: `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`.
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

- Latest test harness revision: `136ab9971e2725458675d9db962bd946ea6430dd`.
- Added `.github/workflows/dev-088-vacancy-acceptance.yml`, scoped to this review branch and pull requests targeting `main`; it runs Node 22 syntax and behavior checks without secrets or database writes.
- GitHub Actions run `49494194573` completed **successfully** on 15 December 2026. The exact run includes the four DEV-088 submission assertions, four founder moderation assertions, and the public discovery source-contract assertion. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49494194573).
- The first CI attempt exposed incorrect synthetic DOM child indexes; corrected in harness revision `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`, then reran successfully.
- This is synthetic application-harness evidence only. It does not prove hosted RLS, actual RPC execution, database triggers, durable audit rows, or signed-out runtime behavior.
- These tests use synthetic identities and a mocked Foundation transport. They do not prove live RLS, trigger behavior, private storage authorization, actual employer account acceptance, founder RPC authorization, or signed-out public discovery.

## Remaining acceptance work

1. Inspect the live Foundation schema, relevant triggers and RLS policies for `jobs`, `companies`, `user_roles`, and `review_pending_vacancy` before changing application or database code.
2. Add isolated database acceptance for the exact captured vacancy moderation function, revision locking, decision idempotency and audit-evidence trigger; use a disposable database only.
3. Verify approved public search/detail and RLS behavior against an isolated database, including pending, rejected, closed and expired exclusions and verified-company ownership.
4. Test owner, unrelated employer, candidate, signed-out visitor and founder access against the isolated database.
5. Trace one synthetic vacancy UUID through draft → pending → approved/rejected → public discovery/denial and record environment, actor, revision and observed result.
6. Obtain a revision-bound preview and complete the live workflow checks.

## Guardrails

No production migrations, production database writes, deployment, public release, merge, payment activation, new dependencies or additional expenditure. Preserve existing branches and historical modules. Keep DEV-088 open until the full acceptance trace is reproducible.
