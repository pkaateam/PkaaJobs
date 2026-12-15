# DEV-088 — Native vacancy workflow acceptance record

## Objective

Deliver the first PkaaJobs V1.0 employer-to-public-vacancy milestone defined by PK-JOBS-MASTER-001: an employer saves a private draft, submits it for founder review, the founder records a decision, and a signed-out candidate discovers only an approved, verified, unexpired vacancy.

## Current source baseline

- Native candidate source: `develop/ux-r20-final-acceptance`, revision `245e5fac4ca47a61d315ce8fe774bbaf0163c255`.
- Review branch for this incremental harness work: `fix/dev-088-auth-harness-cloud-import-option`.
- Latest harness revision: `7ad3f6cfb68fb4a675e27e36c16fe2a1efdd1d97`.
- PRs #4 and #5 remain draft and unmerged.
- Production remains unchanged; the site retains `noindex`.

## Implemented in this increment

Added DEV-088 synthetic acceptance coverage to the existing `tests/auth-behavior.mjs` harness. The new block extracts and executes the actual `submitCloudVacancy` adapter from `index.html`; it does not reimplement the adapter.

The tests cover:

- Employer session and owned-company gating before any Foundation request.
- Allowed `draft` and `pending` statuses; rejection of unsupported status values.
- Exact insert payload fields, authenticated `created_by`, stable per-request UUID and representation response contract.
- Ambiguous insert recovery through a read-after-write query scoped to both generated vacancy UUID and authenticated owner.
- Fail-closed behavior when the read-after-write result does not confirm exactly one matching row.
- Discarding an asynchronous completion after the authenticated session generation changes.

## Verification status

- Latest test harness revision: `7ad3f6cfb68fb4a675e27e36c16fe2a1efdd1d97`; acceptance record revision: `0315bb04e0cd157bb02fecc7a61e7c4c89ea1289`.
- GitHub Actions returned no push workflow run for this commit when checked.
- The new tests have **not** been executed in this environment. Do not interpret their presence as a pass.
- These tests use synthetic identities and a mocked Foundation transport. They do not prove live RLS, trigger behavior, private storage authorization, actual employer account acceptance, founder RPC authorization, or signed-out public discovery.

## Remaining acceptance work

1. Inspect the live Foundation schema, relevant triggers and RLS policies for `jobs`, `companies`, `user_roles`, and `review_pending_vacancy` before changing application or database code.
2. Add exact-revision tests for employer draft save, pending submission, founder-only approve/reject, duplicate/repeated decisions and audit history.
3. Verify approved public search/detail filters exclude pending, rejected, closed and expired vacancies and enforce verified-company ownership.
4. Test owner, unrelated employer, candidate, signed-out visitor and founder access against the isolated database.
5. Trace one synthetic vacancy UUID through draft → pending → approved/rejected → public discovery/denial and record environment, actor, revision and observed result.
6. Obtain a revision-bound preview and complete the live workflow checks.

## Guardrails

No production migrations, production database writes, deployment, public release, merge, payment activation, new dependencies or additional expenditure. Preserve existing branches and historical modules. Keep DEV-088 open until the full acceptance trace is reproducible.
