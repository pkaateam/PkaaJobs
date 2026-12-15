# DEV-120.5 — Foundation RLS policy inspection and isolated acceptance preparation

## Status

**Source inspection:** completed, read-only.  
**Isolated PostgreSQL acceptance:** blocked; no disposable database branch was available.  
**Database changes:** none.  
**Production/frontend changes:** none.  
**Founder policy decisions:** none made.

Inspection date: 15 December 2026.  
Repository baseline: `pk-jobs-dev-120-4-vacancy-boundary-tests`.  
Foundation project: existing PkaaJobs Foundation project; catalog inspection only.

## Revalidated environment

- Repository branch `pk-jobs-dev-120-4-vacancy-boundary-tests` exists.
- GitHub comparison reports 26 commits ahead of `main`, 0 behind, 14 added files. The changes are additive docs, adapter modules and tests; no production frontend file appears in the comparison.
- Foundation project is `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- The database branch inventory contains only `main`; there is no disposable branch for synthetic identities and fixtures.
- The migration ledger contains 54 migrations, latest recorded version `20261202092103` (`build_009_idempotent_security_incident_creation`).
- Attempts to fetch the two vacancy migration source files from `supabase/migrations/` on the inspected GitHub branch returned 404. The repository branch therefore did not provide those migration source files at those paths. This report treats the live PostgreSQL catalog as the observed state, not as a reconstruction of every historical migration.
- All SQL used for this inspection was read-only catalog SELECT. No records or schema objects were changed.

## Policy matrix observed in PostgreSQL

| Table | Operation | Observed authorization rule | Implication |
|---|---|---|---|
| `companies` | SELECT | Owner can read own rows; anon/authenticated can read verified rows. | Employer list can filter owner; public company visibility is verification-gated. |
| `companies` | INSERT | Authenticated caller must have employer role, be `owner_id`, and create with `unverified` status. | Company self-verification is blocked by policy and trigger guard. |
| `companies` | UPDATE | Owner plus employer role in USING and WITH CHECK. | Owner cannot transfer the row to another owner through this policy. Review trigger blocks direct verification-status changes; identity guard locks identity while pending/verified. |
| `user_roles` | SELECT | Own role rows or admin. | Adapter can confirm its own employer role. No authenticated INSERT/UPDATE policy was observed. |
| `jobs` | INSERT | Authenticated employer; `created_by=auth.uid()`; owned non-null company; status draft or pending; not sponsored; title/description valid; expiry null or future. | The current policy permits direct pending insertion. It does **not** require the company to be verified for pending status. |
| `jobs` | SELECT | Public rows must be approved, unexpired, linked to a company owned by the job creator and verified. Owner can read own rows. A separate helper permits own application history. | Public discovery is narrower than owner reads; draft/pending records are not public. |
| `jobs` | UPDATE | Owner/employer can target own draft, pending or rejected rows. WITH CHECK permits only draft or pending, non-sponsored, owned company and valid content/expiry. | Direct owner edits cannot produce approved/closed status; a rejected row may be resubmitted to pending through this policy if other checks pass. |
| `applications` | SELECT | Applicant, owner of the linked company, or admin. | Participant read boundary exists in policy. |
| `applications` | INSERT | Candidate caller; own applicant ID; draft/submitted; approved unexpired job at verified company owned by job creator. | Application creation is gated by the published vacancy graph. |
| `applications` | UPDATE | Candidate withdrawal policy and employer status policy; employer policy requires ownership of the linked company. Column grants observed for authenticated UPDATE are limited to `status` and `updated_at`. | The employer update surface is column-limited; actual stage transitions still need isolated tests. |

RLS was enabled on all six inspected tables: `companies`, `jobs`, `user_roles`, `employer_verifications`, `applications`, and `saved_jobs`. FORCE ROW LEVEL SECURITY was false on these tables. Do not use table-owner or service-role sessions as substitutes for real authenticated-user tests.

## Vacancy review and trigger controls

The live catalog exposes these relevant controls:

- `private.guard_vacancy_review_revision()` blocks self-review and requires an administrator, a verified company owned by the vacancy creator, valid title/description and a non-expired vacancy before approval.
- `public.guard_review_fields()` blocks non-admin direct status changes to approved or closed. Employer changes are limited to draft, pending or rejected states.
- `private.require_atomic_vacancy_decision()` requires the audited review operation for approval/rejection.
- `private.review_pending_vacancy_atomic(uuid,timestamptz,text,text)` is SECURITY DEFINER, checks authenticated admin identity, rejects self-review, locks the expected pending row, requires verified company on approval, and records a `job_review_events` row.
- `private.is_admin()` is SECURITY DEFINER and derives admin status from `public.user_roles` for `auth.uid()`.
- The inspected function ACLs deny anon EXECUTE and grant authenticated EXECUTE for the admin check and atomic review functions. The `private` schema has no USAGE for anon and has USAGE for authenticated. The vacancy adapter does not call the private review function.

These function definitions and ACLs were read from the live catalog. No function was invoked.

## DEV-120.4 adapter comparison

The committed `src/services/foundation-vacancies.mjs` was fetched from the inspected branch and compared with the live policy expressions:

1. `listEmployerCompanies` checks the signed-in user's employer role and filters companies by `owner_id`. This is consistent with the owner-read boundary. RLS remains authoritative.
2. Unverified owned companies are returned for employer drafting. This is compatible with company creation and private drafting.
3. `createEmployerDraft` sets `created_by` from Auth and forces `status='draft'`; the DB insert policy independently checks employer role and ownership.
4. `updateEmployerDraft` filters by job ID, creator and draft status. Its allowlist omits workflow status and creator fields. The DB update policy is an additional boundary.
5. `listEmployerDrafts` filters creator and draft status. RLS owner-read policy is broader, so the adapter's draft filter is a UI/query contract rather than the only security control.
6. `listPublicVacancies` filters approved jobs and verified companies. RLS additionally enforces expiry and company-owner/creator consistency.

No adapter behavior was changed in this milestone.

## Confirmed policy gap requiring founder decision

The official product plan proposes, subject to founder approval, that a private draft may be created before company verification but that a verified company is required before the vacancy enters the founder review queue.

The current database policies observed here permit an employer to insert a job directly as `pending`, and permit an owned rejected job to be updated to `pending`, without a verified-company predicate in those pending-state checks. The approval function does require a verified company.

Therefore:

- The current database policy does **not** enforce the proposed “verified before founder queue” rule.
- DEV-120.4's adapter does not currently expose a submit-to-review operation; it only creates/updates private drafts.
- Do not change the policy or add a submit operation until the founder decides whether unverified employers may submit to the queue.
- This is a policy mismatch against a proposed rule, not proof of an exploit or proof that the founder has approved that rule.

## Isolated acceptance matrix — prepared, not executed

Use only a newly created disposable Foundation database branch with synthetic Auth identities and synthetic company/job fixtures. Never run these tests against `main` or the production project.

| ID | Actor / fixture | Action | Expected result to verify |
|---|---|---|---|
| RLS-01 | Employer A; owned verified company A | Read companies | Only company A among owner-private rows; verified public rows may also be visible through the separate verified policy. |
| RLS-02 | Employer A; foreign company B | Insert job referencing B | Denied by company-owner predicate. |
| RLS-03 | Candidate A | Insert company or job | Denied without employer role. |
| RLS-04 | Employer A; owned unverified company A | Insert draft | Allowed when all other constraints are valid. |
| RLS-05 | Employer A; owned unverified company A | Attempt pending insert | Record current behavior in the disposable branch; policy inspection predicts it may pass. Do not change the expected result until founder policy is decided. |
| RLS-06 | Employer A; own draft | Update content and retain draft | Allowed; creator/company ownership preserved. |
| RLS-07 | Employer A; own draft | Forge creator, company owner or approved status | Denied by policy/trigger/constraints. |
| RLS-08 | Employer B | Read/update Employer A's private draft | Not visible / no row updated. |
| RLS-09 | Signed-out visitor | Read draft, pending, rejected, expired or unverified-company job | Not visible through public SELECT. |
| RLS-10 | Signed-out visitor | Read approved, unexpired job linked to verified company owned by creator | Visible. |
| RLS-11 | Employer A | Call atomic vacancy review function | Denied as non-admin. |
| RLS-12 | Admin A | Approve pending job with unverified company | Denied; no public publication or review event. |
| RLS-13 | Admin A | Approve valid pending job for verified company | Allowed once; published timestamp and review event recorded. |
| RLS-14 | Job creator who is also admin | Review own pending job | Denied as self-review. |
| RLS-15 | Admin A | Review with stale `updated_at` or retry after decision | Denied as changed/not pending; no duplicate decision event. |
| RLS-16 | Candidate A / Employer B | Read each other's unrelated applications | Denied unless the account is the applicant, linked hiring-company owner or admin. |
| RLS-17 | Employer A | Update application stage for own vacancy | Only allowed columns and permitted status values; status history records the change. |
| RLS-18 | Employer B | Update application for Employer A's vacancy | Denied / no row updated. |

Before execution, seed two employers, one candidate, one admin, two companies (verified and unverified), and jobs in draft/pending/approved/rejected/expired states. Create Auth identities through supported Auth setup in the disposable branch. Keep all fixture IDs synthetic and retain a cleanup/branch-discard plan. Capture SQL role, JWT subject, query, expected result, actual result and evidence. Do not create production identities.

## Remaining blockers and next safe step

1. No disposable database branch exists. Do not execute the matrix on the only `main` branch.
2. Migration source files were not found at the expected repository paths; recover the authoritative migration package or continue using catalog snapshots plus migration ledger.
3. Founder decision is required for the unverified-company-to-review-queue rule.
4. After an isolated branch is available and policy decision is recorded, execute RLS-01 through RLS-18 with synthetic identities and preserve query output.
5. Only after those checks pass should a separate milestone wire a real submit-to-review workflow. The private atomic review function must remain server/admin-only; do not expose it as an employer browser action.

## Change record

- Added this inspection and acceptance-preparation document only.
- No migrations, SQL writes, Auth users, fixture records, Storage writes, policy/function changes, Netlify changes, deployment, merge or expenditure.
