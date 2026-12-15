# DEV-120.6 — RLS acceptance readiness and migration-source recovery

## Status

- Repository preparation: completed on an isolated development branch.
- Authoritative migration source recovery: not completed; no matching source files were returned by the available GitHub code searches.
- Disposable database branch: unavailable; Foundation currently exposes only `main`.
- RLS acceptance execution: blocked and intentionally not run.
- Database, Auth, Storage, policy, function, frontend and deployment changes: none.
- Founder policy decisions: none made.

Inspection date: 15 December 2026.
Repository: `pkaateam/PkaaJobs`.
Parent branch: `pk-jobs-dev-120-5-rls-inspection`.
Foundation project: `oqpnpmlhmkrdrncczjgp`.

## Revalidated baseline

- DEV-120.5 exists and compares to `main` as 27 commits ahead, 0 behind.
- DEV-120.5 remains additive: 15 files added relative to `main`; no production frontend file changed.
- Foundation project status: `ACTIVE_HEALTHY`; PostgreSQL 17.12.
- Supabase branch inventory: only `main`. No isolated target is available.
- Migration ledger includes the initial backend migration and subsequent vacancy, application, CV, verification, audit and security migrations. Latest version: `20261202092103` (`build_009_idempotent_security_incident_creation`).
- No migration history or schema was changed.

## Migration-source recovery attempts

The following searches were made against GitHub content accessible under the PkaaTeam organization:

1. Search for `review_pending_vacancy_atomic`.
2. Search for `build_010_atomic_vacancy_review`.
3. Search for `pkaajobs_initial_backend`.
4. Search repositories for `PkaaJobs`.

The repository search returned the existing `pkaateam/PkaaJobs` repository. The three content searches returned no matching files. This is a negative search result, not proof that no source archive exists elsewhere. Earlier direct fetch attempts for vacancy migration files under `supabase/migrations/` on the inspected branch returned 404.

### Recovery disposition

- Preserve the live migration ledger and catalog inspection as separate evidence sources.
- Do not reconstruct historical migration SQL from live catalog definitions and label it original.
- Continue searching any founder-supplied archive or other authorized repository/storage location when made accessible.
- For each recovered migration, record original path, commit/archive provenance, byte length and SHA-256 before inspection.
- Do not apply recovered migrations to Foundation `main`.

## RLS acceptance execution gate

The 18-case matrix in DEV-120.5 remains the authoritative scenario list. It is not executed in this milestone.

Execution requires all of the following:

1. A newly provisioned disposable Supabase database branch or isolated local Supabase stack, with no production data or production credentials.
2. Confirmation that the target is not project `oqpnpmlhmkrdrncczjgp` / branch `main`.
3. Synthetic Auth identities for two employers, one candidate and one administrator, created only in that isolated target.
4. Synthetic verified and unverified companies plus draft, pending, approved, rejected and expired vacancy fixtures.
5. A reproducible setup and teardown/discard procedure.
6. Captured SQL role, JWT subject, query, expected result, actual result and evidence reference for each case.

Do not substitute a service-role or table-owner session for a real authenticated-user RLS test. Do not invoke the private atomic review function from an employer browser context.

## Founder decision remains open

The product plan proposes (pending founder approval) allowing an unverified employer to save a private draft but requiring company verification before submission to the founder review queue. The inspected live policy permits pending insertion/update without a verified-company predicate, while approval requires a verified company.

No policy or adapter change is authorized by this report. The current behavior must be recorded as observed; do not silently convert the proposal into an approved rule.

## Next safe action

Obtain an authorized disposable database target without additional expenditure, or use an already available local isolated Supabase environment. Recover the original migration package from its authoritative source. Then implement and run the RLS acceptance harness against that isolated target, preserving raw test output. If neither prerequisite is available, keep execution blocked rather than writing fixtures to `main`.

## Change record

This milestone adds this readiness and source-recovery report only. No migration, SQL write, Auth identity, fixture, Storage object, policy/function change, production frontend change, Netlify change, deployment, merge or expenditure occurred.
