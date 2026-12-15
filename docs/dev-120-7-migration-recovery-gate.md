# DEV-120.7 — Migration-source recovery gate

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-7-migration-recovery-gate`  
**Base:** `pk-jobs-dev-120-6-rls-acceptance-readiness`  
**Date:** 15 December 2026  
**Change type:** Documentation-only evidence update

## 1. Objective

Continue the DEV-120 RLS acceptance readiness sequence without changing the shared Foundation database, production website, existing migration ledger, or prior development branches. Establish whether the authoritative SQL migration source can be recovered and whether isolated RLS execution is currently safe.

## 2. Foundation state rechecked

Read-only project inspection returned:

- Project: `oqpnpmlhmkrdrncczjgp` (Foundation).
- Status: `ACTIVE_HEALTHY`.
- PostgreSQL: 17.12.
- Development database branches: only `main` (default).
- No disposable database branch was available at the time of this check.

The migration ledger returned **63 entries**. Its first entry is:

- `20261128234722_pkaajobs_initial_backend`

Its latest entry is:

- `20261202092103_build_009_idempotent_security_incident_creation`

Relevant recorded entries include:

- `20261202023709_build_010_atomic_vacancy_review`
- `20261202073855_build_009_atomic_vacancy_review_audit`

These ledger names and versions establish that the migrations are recorded in the live database history. They do not provide the original SQL source or prove that a matching source package has been recovered.

## 3. Source recovery attempts and results

The following read-only GitHub searches were performed against the accessible `pkaateam` organization and/or `pkaateam/PkaaJobs` repository:

- Search repository files for `review_pending_vacancy_atomic`: no matching files returned.
- Search organization files for `build_010_atomic_vacancy_review`: no matching files returned.
- Search organization files for `pkaajobs migration archive`: no matching files returned.
- Search organization files for `20261202023709`: no matching files returned.
- Search organization files for `pkaajobs_initial_backend`: no matching files returned.
- Search repository commits for `atomic vacancy review`, `pkaajobs initial backend`, and `20261202023709`: no matching commits returned.
- Attempt to fetch `supabase/migrations/20261202023709_build_010_atomic_vacancy_review.sql` from the DEV-120.6 branch: HTTP 404.
- Attempt to fetch `supabase/migrations/20261128234722_pkaajobs_initial_backend.sql` from the DEV-120.6 branch: HTTP 404.

The accessible GitHub organization listing included PkaaJobs, PkaaCV and PkaaHR. PkaaJobs is indexed for code search; the other two listed repositories were not indexed in this check. No conclusion is made about inaccessible storage, unindexed repositories, local founder archives, or other repositories not returned by the available account listing.

**Disposition:** Original migration SQL package remains unrecovered. Do not reconstruct or fabricate migration source from the live schema or migration names.

## 4. RLS acceptance execution gate

RLS acceptance remains **not executed**. The only available Foundation branch is the shared `main` database. No disposable database exists on which to create synthetic identities, companies, vacancies, applications, storage objects or negative-access fixtures safely.

Do not run fixture creation, role changes, storage writes, migration replay, policy changes, or destructive cleanup against the shared `main` project as a substitute for isolation.

The 18-case acceptance matrix prepared in DEV-120.5 remains a test plan, not an executed result. DEV-120.4's eight query-contract tests remain separate from actual PostgreSQL RLS acceptance.

## 5. Founder decision remains open

The official product plan proposes allowing an employer to save a private draft but requiring a verified company before the vacancy enters the founder review queue. That proposal remains pending founder approval.

The inspected database policy permits an owned-company pending vacancy without a verified-company condition, while the approval path requires a verified company. This is a policy/design discrepancy to resolve through an explicit founder decision and reviewed migration—not authority to change the policy or adapter.

No submit-to-review operation or frontend workflow is added in this milestone.

## 6. Safe next actions

1. Obtain the original migration package from an authorized source supplied or identified by the founder; preserve the original bytes and calculate SHA-256 before inspection.
2. Compare recovered migration files with all 63 ledger entries, recording missing, extra, reordered and checksum-mismatched items. Do not replay them against Foundation main.
3. Obtain a genuinely disposable Supabase database branch or another authorized isolated PostgreSQL environment.
4. Build the executable 18-case RLS suite against the recovered, reviewed schema in that isolated environment.
5. Capture SQL, fixture identifiers, actor identities (synthetic only), expected/observed outcomes and cleanup evidence.
6. Only after founder policy decisions, prepare any proposed migration separately for review.

## 7. Change and safety statement

This milestone changes documentation only. No SQL was executed for writes; no migration was applied; no Auth identities or fixtures were created; no Storage objects, RLS policies, triggers or functions were changed; no production frontend or Netlify configuration was changed; no deployment, merge, deletion, or expenditure occurred. Existing branches and packages remain preserved.

## 8. Acceptance status

- Foundation project health and migration ledger rechecked: **verified read-only**.
- 63 ledger entries counted: **verified**.
- Original migration SQL package: **not recovered**.
- Disposable database: **unavailable**.
- Executable RLS acceptance suite: **not yet implemented or run**.
- Live PostgreSQL RLS acceptance: **blocked**.
- Founder decision on verification-before-review: **pending**.
