# DEV-088 — Native vacancy workflow acceptance record

## Objective

Deliver the first PkaaJobs V1.0 employer-to-public-vacancy milestone defined by PK-JOBS-MASTER-001: an employer saves a private draft, submits it for founder review, the founder records a decision, and a signed-out candidate discovers only an approved, verified, unexpired vacancy.

## Current source baseline

- Native candidate source: `develop/ux-r20-final-acceptance`, revision `245e5fac4ca47a61d315ce8fe774bbaf0163c255`.
- Review branch: `fix/dev-088-auth-harness-cloud-import-option`.
- Native behavior harness revision: `c45adcf8eab3ec4892891d83f021f3fc42b1d03d`.
- Disposable PostgreSQL acceptance test revision: `d98d8be9d4003aeece065193ae1789f8317988a2`.
- Current CI workflow revision: `766ae1a3b17060fafbb10039289247ee33f71c5b`.
- PRs #4 and #5 remain draft and unmerged.
- Production remains unchanged; the site retains `noindex`.

## Implemented coverage

The Node harness extracts and executes the actual `submitCloudVacancy` adapter and `loadAdminVacancyPage` function from `index.html`, using synthetic identities and mocked Foundation transport. It covers employer session/company ownership gating, allowed draft/pending statuses, exact insert payload and authenticated creator, stable UUID, ambiguous insert recovery scoped to UUID and owner, fail-closed recovery, stale-session completion discard, founder-only pending queue, self-review prevention, verified company/unexpired vacancy eligibility, rejection reason, expected revision passed to the moderation RPC, and exact returned vacancy UUID.

Public discovery checks assert the native query/validation contract (approved status, verified company, company/creator consistency and expiry). They do not execute a real signed-out browser session or prove hosted RLS.

The disposable PostgreSQL fixture exercises captured reference functions, triggers, RLS policies and ACLs. It checks approval/rejection, rejection reason retention, compare-and-set replay rejection, non-admin and self-review denial, unverified/expired/company-owner-mismatch rejection, direct authenticated status-update denial, revision advancement, audit evidence, employer-owned pending insertion, unrelated-employer/candidate insert denial, and signed-out/candidate visibility versus employer-private rows.

## CI evidence

- Run `49494194573`: native behavior harness passed.
- Run `49495368014`: initial disposable PostgreSQL function/trigger fixture passed.
- Run `49496607737`: expanded captured-policy RLS/ACL fixture passed.
- Run `49497301410`: corrected SQL function installation, native tests, syntax, PostgreSQL startup, moderation/audit acceptance and cleanup all passed.
- Run `49497540974`, attempt 2: **success**. The pinned PostgreSQL 16 image was pulled and its digest matched `sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a`. All 11 job steps completed successfully, including native tests, syntax checks, disposable database startup, moderation/audit acceptance and container cleanup. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49497540974).

The SQL installation regression was fixed by installing each captured function in a separate `psql` invocation rather than concatenating multiple function definitions into one SQL string. The obsolete combined SQL assembly variable was removed. The PostgreSQL image is pinned by digest.

## CI concurrency hardening

The workflow previously used `cancel-in-progress: true`, which cancelled a run when another commit arrived during rapid iteration. On 15 December 2026, the setting was changed to `false` in commit `766ae1a3b17060fafbb10039289247ee33f71c5b`, so each queued acceptance run can complete rather than being superseded by a newer push. Workflow-only revision `766ae1a3b17060fafbb10039289247ee33f71c5b` was verified by run `49498098177`, which completed successfully with all 11 job steps (including cleanup) successful. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49498098177).

## Reference snapshot integrity guard

- Added a pre-install validation in `tests/dev-088-vacancy-db.mjs` for the three captured reference catalogs: all capture dates must match the reviewed 3 December 2026 baseline; function signatures and policy identities must be unique; function metadata and policy commands/modes must be structurally valid; and every captured function definition must match its recorded MD5 fingerprint.
- This detects accidental catalog edits, mixed capture dates and definition/fingerprint drift before the disposable fixture installs any captured SQL. It does not establish that the reference snapshot matches the currently hosted Foundation project.
- Verified on 15 December 2026 by GitHub Actions run `49498743589` against branch commit `e17f8334f3efad57637f58beac4ae3e4e17c32f6`: native harness, syntax checks, reference snapshot provenance/uniqueness/fingerprint guard, disposable PostgreSQL moderation/RLS/ACL acceptance and fixture cleanup all completed successfully. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49498743589). This confirms the captured-reference fixture only; it does not verify the hosted Foundation project.
- The follow-up documentation commit `a8c8685c743579336412bf41bce6828f095417f9` was independently verified by run `49499244127` (run 33): all job steps completed successfully, including the native harness, syntax checks, captured-reference PostgreSQL moderation/RLS/ACL acceptance and fixture cleanup. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49499244127).

## Read-only Foundation capture kit

- Added `docs/DEV-088-foundation-readonly-capture.sql` to collect the live metadata needed for the next reconciliation: capture identity/version, target-table presence and RLS flags, columns, constraints, indexes, RLS policies, triggers, relevant function definitions/security metadata, table grants and schema privileges.
- The script opens a read-only transaction and issues catalog/metadata SELECTs only. It does not create, alter, delete or update database objects or application data.
- This is a capture aid, not evidence of a live connection or successful capture. It must be run by an authorized operator against the intended Foundation project. Export all result sets with the project/environment identifier and capture timestamp; review function definitions before sharing and redact any credentials or secrets if unexpectedly present.
- Function discovery is based on the RPC name and textual references to the target tables; indirect/dynamic SQL dependencies may require additional manual inspection. A successful metadata export still needs reconciliation against the actual hosted project and isolated acceptance.
- Kept the core vacancy schema capture portable by moving Supabase-specific metadata into the separate optional `docs/DEV-088-foundation-storage-readonly-capture.sql`. Run its preflight only after the core capture; execute the optional file only when both `storage.buckets` and `storage.objects` exist. This prevents a missing managed schema from aborting the core capture.
- The optional storage capture covers bucket visibility/size/MIME configuration, storage table RLS flags, policies, triggers and explicit table grants. It remains an operator-run metadata capture, not live acceptance evidence.
- The original capture-kit revision passed GitHub Actions run `49499869575` (run 36), including native behavior checks, syntax checks, reference snapshot integrity, disposable PostgreSQL moderation/RLS/ACL acceptance and fixture cleanup. The storage capture separation is documentation-only; it has not been executed against a live Foundation project.

## Important limits / remaining acceptance

The database fixture uses the 3 December 2026 captured reference catalog, explicitly marked reference-only and not approved executable restoration. It is **not a live Foundation connection** and does not prove the hosted project currently has matching definitions, grants, triggers, RLS, data or PostgREST behavior. The mocked UI harness likewise does not establish live employer account acceptance, live private storage authorization, or signed-out browser discovery.

Next acceptance sequence:

1. Obtain a fresh, authorized read-only Foundation schema capture for `jobs`, `companies`, `user_roles`, relevant triggers, grants and RLS policies, including `review_pending_vacancy` if present.
2. Reconcile the fresh capture with the 3 December reference snapshot before changing application or database code.
3. Run the acceptance against a confirmed isolated environment and test owner, unrelated employer, candidate, signed-out visitor and founder access.
4. Trace one synthetic vacancy UUID through draft → pending → approved/rejected → public discovery/denial; record environment, actor, revision and observed result.
5. Obtain a revision-bound preview and complete the live workflow checks.

No production migrations/writes, deployment, public release, merge, payment activation, new dependencies or additional expenditure. Preserve existing branches and historical modules. Keep DEV-088 open until the full acceptance trace is reproducible and founder-approved.


## CI run 43 regression and test-harness correction

- Push run `49500686855` (run 43) on commit `b1d65fcd1081e435e9eef00d4a9d70aff244e451` completed with failure. The native authentication/vacancy harness, syntax checks, PostgreSQL fixture startup and cleanup passed; the disposable PostgreSQL acceptance step failed before the new pending-visibility assertions ran.
- The failure was `psql: invalid command \\nselect`, caused by double-escaped newline sequences in the three newly added pending-visibility SQL strings. This is a test-harness formatting defect, not a hosted Foundation or production failure.
- Corrected the SQL strings in commit `eb946d3f6081be108c90a6198408245f3da983bb` so `psql` receives actual statement separators. A fresh CI run on that correction is still required; do not treat the fix as verified until the workflow completes successfully.


## CI verification after newline correction

- Run `49501999930` (run 44) verified correction commit `eb946d3f6081be108c90a6198408245f3da983bb` successfully. All 11 reported job steps succeeded: native harness, both syntax checks, disposable PostgreSQL startup, reference-integrity/moderation/RLS/ACL acceptance and fixture cleanup.
- Run `49502059833` (run 45) verified the subsequent acceptance-document commit `ea9fcd08f4c99d5624c37f810460c19abd1c34b3` successfully, with all 11 reported job steps successful.
- This closes the CI regression in the disposable fixture and verifies the pending-visibility assertions against the captured reference snapshot. It still does not verify the live hosted Foundation project or a real signed-out browser session.


## Native public-discovery behavior harness (pending CI)

- Extended `tests/auth-behavior.mjs` to extract and execute the actual `searchServerVacancies()` function from `index.html` using synthetic Foundation responses and mocked browser nodes/transport.
- Added positive coverage for a valid approved, verified-company, owner-matched, unexpired vacancy; query filter construction; visible result mapping; and bounded 50-row/next-page cursor behavior.
- Added fail-closed cases for unverified companies, company-owner/creator mismatch, pending and rejected states, expired vacancies, missing company joins and malformed vacancy IDs. Added stale-response cancellation checks for both session-generation and account-identity changes.
- This improves on the earlier source-string contract checks by executing the native search function. It remains a mocked transport harness: it does not prove a real signed-out browser session or hosted Foundation RLS/PostgREST behavior.
- Code commit `34ccebb5f4effff58fd4c2cefbb1719bcdec297b` adds the behavior tests. CI has not yet reported a run for that commit; do not count this increment as verified until the native harness and disposable PostgreSQL job pass on the updated branch.


## Native public-search and cursor execution coverage (CI pending)

- Public-search behavior coverage now extracts the native `vacancyPublicationKey()`, `currentVacancyExpiry()`, `vacancyAfter()` and `addVacancyCursor()` helpers from `index.html` and executes them with the actual `searchServerVacancies()` function in the synthetic harness.
- Pagination assertions now check the exact 50th-row cursor and reject out-of-order vacancy IDs instead of replacing the native cursor helpers with permissive mocks.
- Commits `c6962c6cdc2d24d80f3d2484bb4b8c9184c1097a` and `055786a934876a5c8e84774eb66e3d2640041613` contain the cursor-helper coverage and its source-separator correction.
- GitHub currently reports no workflow run for commit `055786a934876a5c8e84774eb66e3d2640041613`. The new behavior tests and cursor checks remain unverified until CI executes on this branch. Existing earlier successful runs do not cover these additions.
- These are mocked transport tests. Hosted Foundation RLS/PostgREST behavior and a real signed-out browser acceptance remain open.


## Publication-time precision and newest-first pagination coverage (CI pending)

- The native public-search harness now separately executes the actual publication timestamp, expiry and cursor helpers extracted from `index.html`.
- Added checks for equivalent timezone offsets, microsecond ordering, malformed calendar/time values, exact expiry boundaries, newest-first timestamp ordering, UUID tie-breaking, null publication timestamps, and malformed cursors.
- Test implementation: `23b17a1f10ac866ad308d1d0dee77aca493a6f39`.
- CI has not yet reported a workflow run for this commit. These new assertions remain unverified until the repository's Actions workflow executes.
- This is synthetic native-function coverage, not evidence of hosted Foundation or production behavior.


## Search input and filter-builder execution coverage (CI pending)

- The harness now executes the actual native search-term validators, structured-filter validator, skill parser, skill-mode builder, Cambodia-local date-range builder, and salary-band builder extracted from `index.html`.
- Assertions cover Khmer and Unicode NFC normalization, maximum input lengths, malformed terms, skill de-duplication and limits, all/any skill modes, Cambodia UTC+7 date boundaries, invalid date ordering, USD salary bounds, and unsupported salary selections.
- Test implementation: `4fe6bd2e5ad0275fdbf8e2a4bb509515271b070d`.
- CI has not reported a run for this new test commit. Do not treat these assertions as passing until GitHub Actions executes them.
- The tests remain synthetic function/transport tests; no hosted Foundation or production behavior is verified.


## CI run 55 failure and fixture correction

- GitHub Actions run `49504274344` (run 55) executed the expanded native harness. The earlier vacancy submission, moderation, public discovery, pagination and publication-time checks passed before the new input-filter section failed.
- Failure: the NFC test supplied a literal backslash-u sequence rather than a decomposed Unicode character. The multiline skill test also used a literal backslash-n sequence rather than a line break.
- Corrected both test literals in commit `fc3cf42489e86e9422e2cc9a48b0bb26cc95284d`. This is a test-fixture correction; no application runtime source was changed.
- CI for the correction is pending. Do not mark the expanded input-filter suite as passed until a subsequent run succeeds.


## CI run 56 follow-up and assertion correction

- Run `49504425148` reached the input-validation tests after the corrected Unicode normalization and multiline skill fixtures. The native vacancy, cursor and publication-time tests passed again.
- The next assertion incorrectly expected whitespace-only search input to throw. The native validator intentionally trims it to an empty term, which means “no text filter”; this is valid behavior.
- Updated the test to assert that whitespace-only input normalizes to an empty term, while preserving rejection checks for non-string, overlong and invalid-character input. Test correction commit: `72b7cc57e7c8a95c5018f1d6a5ba5139dc2f53cc`.
- The next CI run must verify the remaining structured-filter, skills, date and salary assertions. The expanded suite is not yet passing as a whole.


## CI run 58 native harness result

- Run `49504535413` on test correction commit `72b7cc57e7c8a95c5018f1d6a5ba5139dc2f53cc` passed the native authentication and vacancy acceptance harness, including the new multilingual input, skills, Cambodia date-range and salary-filter assertions.
- Test syntax checks and disposable database test syntax checks also passed. The disposable PostgreSQL startup step was still running at the time of this record; database acceptance and cleanup were not yet confirmed.
- This confirms the native harness only. It does not verify hosted Foundation, signed-out browser behavior or production readiness.


## DEV-088 composed vacancy search filter coverage

- Added native-source helper tests for combined salary/date and any-skill filters, verifying the skill OR predicate is composed with (not substituted for) the salary predicate.
- Added coverage for all five USD salary bands and one-sided Cambodia publication-date filters.
- Test commit: `c7b16a77cb69536e3f7db04b394eff8ccee8f8f6`. CI result is pending; do not treat this added coverage as passed until the workflow completes.


## CI run 61 composed-filter assertion correction

- Run `49505204096` reached the new composed salary/skill assertions; earlier native vacancy, cursor, date and existing filter tests passed.
- The implementation composed the salary predicates and skill OR clause as intended. The new test's regular expression was over-escaped and therefore failed to match the literal `skills.ilike` text.
- Corrected the assertion pattern in commit `05463c633e9bd0e4fcde4f66dcf82b7a173b7dcf`. No application runtime change was made. CI is pending for the corrected test.


## CI reconciliation and multilingual filter URL coverage

- Reconciled earlier pending notes: CI run `49504535413` (run 58) subsequently completed successfully, including native harness, disposable PostgreSQL acceptance and cleanup. The documentation commit was then verified by run `49504615194` (run 60), also successful.
- CI run `49505289448` (run 63) completed successfully after the composed-filter assertion correction. Native harness, syntax checks, disposable PostgreSQL startup, moderation/audit/RLS/ACL acceptance and cleanup all passed. Documentation commit run `49505315878` (run 64) also completed successfully.
- Added another test for multilingual skill terms containing allowed reserved characters (`C++`, `C#`, Khmer) and preservation of the combined PostgREST filter expression through `URLSearchParams` serialization/decoding. Test commit: `5b8a3d83d5ab519ab9dd4f22d234d0635276759f`.
- CI for this newest URL-encoding test is pending. Prior green runs do not include this new test. All successful database checks remain disposable reference-fixture tests, not live Foundation verification.


## Native composed vacancy-search request acceptance (CI verified)

- Extended `tests/auth-behavior.mjs` to invoke the actual native `searchServerVacancies()` request builder with combined title, location, industry, experience, USD salary, Cambodia publication-date and any-skill criteria.
- The assertion inspects the resulting PostgREST URL and confirms the multilingual `C++`, `C#` and Khmer skill predicates coexist with salary/date conditions and survive URLSearchParams serialization/decoding.
- Test commit: `a54fd6be5485c7ae330b811e58c8deca889a18a6`. Runs `49506803091` and `49506902117` exposed an over-escaped regular-expression assertion in the new test. The test pattern was corrected in commit `941b6e29a0862fe9581885533ab4adc321b06251`; no application runtime code was changed for this correction.
- GitHub Actions run `49507010624` (run 69) on the correction commit completed successfully. All 11 reported job steps passed, including the full native harness, syntax checks, disposable PostgreSQL reference-integrity/moderation/RLS/ACL acceptance and fixture cleanup.
- This is native-source execution with synthetic criteria and mocked Foundation transport plus a disposable database loaded from captured reference definitions/policies. It does not verify live hosted Foundation schema, grants, RLS, PostgREST behavior, storage authorization or a real signed-out browser session. The read-only Foundation capture and controlled operator/browser acceptance remain open.

## CI run 69 follow-up reconciliation

- GitHub Actions run `49507010624` (run 69) completed successfully on correction commit `941b6e29a0862fe9581885533ab4adc321b06251`.
- All 11 reported job steps passed, including native authentication/vacancy harness, syntax checks, disposable PostgreSQL startup, reference-integrity/moderation/audit/RLS/ACL acceptance and fixture cleanup.
- The passing native harness includes the composed `searchServerVacancies()` request test for multilingual title/location/industry/experience filters, USD salary, Cambodia publication-date bounds and any-skill predicates containing `C++`, `C#` and Khmer. URL serialization/decoding preserves the combined PostgREST expression.
- This remains synthetic native-source execution with mocked Foundation transport and a disposable database based on captured reference definitions/policies. Live hosted Foundation schema, grants, RLS, PostgREST behavior, storage authorization and signed-out browser acceptance remain open.

## Read-only Foundation capture-script guard (CI pending)

- Added `tests/dev-088-capture-safety.mjs` to check both operator-run SQL capture files for exactly one `BEGIN READ ONLY` transaction and one closing `COMMIT`, and to reject common DDL/DML, privilege-changing, maintenance and password-catalog statements.
- The guard also checks the core capture scope (`jobs`, `companies`, `user_roles`) and confirms that the optional Storage capture documents its `storage.buckets` / `storage.objects` preflight.
- Added the guard to the DEV-088 Actions workflow. The new test and workflow change are committed in `cf8ea41ffb726f229d0228ec180f775b76789ec9` and `317311af1c1af0cac2ff9fd2412ecec8fb3db3e8` respectively.
- This is a static safety guard, not execution against Foundation. An authorized operator must still run the scripts in the intended project, export all result sets, identify the environment and capture time, and review/redact function definitions before sharing. The optional Storage script must only be run after confirming both managed relations exist.

## Read-only capture guard expansion (CI re-verification pending)

- Expanded the static capture guard from line-start keyword checks to a statement allowlist: after stripping SQL line comments, every semicolon-delimited statement must begin with `BEGIN READ ONLY`, `SELECT` or `COMMIT`. Added explicit rejection checks for write, DDL, privilege, session/maintenance and control-flow keywords, plus password-catalog references.
- GitHub Actions run `49508510437` (run 75) failed at the new guard. The full native vacancy harness and syntax checks passed; the allowlist assertion incorrectly escaped whitespace tokens in its regular expression. The disposable PostgreSQL stages were correctly skipped after the guard failure.
- Corrected the statement matcher and password-catalog matcher in commits `c080d1f220eddb7806f8c43c4af8a657b8d3b9c9` and `6f822962e3a257d57946007ea8072275ed21f9ba`. CI for the corrected head has not yet been confirmed; do not treat this expansion as verified until a subsequent run passes.
- The prior complete run `49507918970` (run 74) remains green for the earlier capture guard, native harness and disposable PostgreSQL acceptance.


## Read-only capture guard: CTE correction and CI run 81

- Runs `49508665459` (run 78) and `49508714625` (run 79) passed the native vacancy harness and syntax checks but failed the capture-safety guard. The core capture contains a read-only `WITH routines AS (...)` query, which the original statement allowlist did not recognize. PostgreSQL fixture startup and acceptance were skipped in those runs.
- Updated the statement allowlist to accept `WITH` statements while retaining explicit rejection checks for data-modifying keywords, including `INSERT`, `UPDATE`, `DELETE` and `MERGE`. Correction commit: `80347858ffc6022cdb5f79033c0032327e6855f1`.
- GitHub Actions run `49509125421` (run 81) completed successfully on that commit. All 11 workflow steps passed: native authentication/vacancy harness, syntax checks, both read-only capture safety checks, disposable PostgreSQL startup, reference-integrity/moderation/audit/RLS/ACL acceptance and fixture cleanup.
- This confirms the static capture guard and disposable reference fixture only. The SQL capture scripts have not been executed against the live hosted Foundation project; live schema, grants, RLS, PostgREST and Storage authorization remain unverified. Controlled operator capture and signed-out browser acceptance remain open.


## Read-only capture guard negative-case regression tests (CI verified)

- Refactored the static capture-safety check into a reusable assertion and added explicit fixtures proving that a read-only CTE is accepted while data-changing `DELETE` / `UPDATE` CTEs, `SELECT INTO` and DDL are rejected.
- Initial test commit `d2a0589139cad82c4fa6ce6d238d34b1b8a74867` failed because the generated regular-expression literals were over-escaped, causing the transaction-start matcher not to recognize `BEGIN READ ONLY`. The native harness and syntax checks passed; the database fixture was skipped.
- Corrected the regex literals and added the negative-case assertions in commit `67875c79914089ae3b92de4f1340d542a9e43a15`.
- GitHub Actions run `49509944124` (run 84) completed successfully on the corrected commit. All 11 workflow steps passed, including native harness, capture safety and negative-case tests, disposable PostgreSQL moderation/audit/RLS/ACL acceptance and cleanup.
- Run 84 verifies the static guard against the committed capture scripts and synthetic guard fixtures. It is not a SQL parser or a live Foundation execution; operator review and read-only capture against the intended hosted project remain required.


## Foundation capture handoff and CI run 85

- Added `docs/DEV-088-foundation-capture-runbook.md` to standardize the authorized operator procedure: confirm the target environment, use a read-only role, execute the core capture, conditionally preflight and capture managed Storage metadata, export every result set, preserve a restricted raw copy, redact the review copy and complete a capture manifest.
- The runbook explicitly prohibits sharing credentials, committing raw exports or treating missing/failed result sets as evidence of absence. It preserves the boundary that a metadata capture does not prove PostgREST, signed-out browser, private Storage or production behavior.
- Extended `tests/dev-088-capture-safety.mjs` to assert the runbook contains the required authorization, read-only transaction, optional Storage preflight, export/redaction, manifest and evidence-limit controls. This new assertion is pending CI on the current branch head.
- GitHub Actions run `49510041553` (run 85) completed successfully on commit `204c6bbf9d2dc39f9b450ed2817d351c240b8cdb`. All 11 reported workflow steps passed, including native vacancy harness, syntax checks, capture-script guard and negative cases, disposable PostgreSQL moderation/audit/RLS/ACL acceptance, and fixture cleanup.
- Run 85 predates the new runbook and its additional test assertions. It must not be cited as verification of those latest additions; a fresh workflow run is required.
- Live Foundation capture remains outstanding. No hosted schema was queried and no production writes, migration, merge, deployment or release were performed.


## Capture runbook assertion corrections and CI run 90

- CI run `49510560093` (run 88) verified the native harness and SQL capture checks but failed at the newly added runbook assertion because the test expected a phrase that was split by Markdown emphasis. The PostgreSQL stages were skipped; cleanup completed.
- The next run, `49510641035` (run 89), again passed the native harness and SQL capture checks but exposed another over-specific wording expectation in the runbook assertion. No application or database runtime code failed; PostgreSQL stages were skipped.
- Corrected the runbook checks to assert the actual operator wording and the explicit Storage preflight condition. Correction commit: `0917d948f95839be3f9536abb9c216a902fc130d`.
- GitHub Actions run `49510698500` (run 90) completed successfully on that correction commit. All workflow steps passed: native vacancy harness, syntax checks, SQL capture-script safety and negative-case tests, runbook-control assertions, disposable PostgreSQL moderation/audit/RLS/ACL acceptance, and fixture cleanup.
- Run 90 verifies the runbook's required controls as text assertions and the database reference fixture. It does not execute the capture against hosted Foundation or prove production behavior.
- The runbook and its guard are now CI-verified. The actual authorized live metadata capture remains the next external acceptance gate.


## Capture manifest validation development

- Runbook CI verification: run `49510818059` (run 91) passed all 11 workflow steps on commit `e5ef9f180b057d9a2b96f2528a142cdda1ffb0db`, including the native harness, capture-script guard, runbook assertions, disposable PostgreSQL moderation/audit/RLS/ACL acceptance and cleanup.
- Added `tests/dev-088-capture-manifest.mjs`, a dependency-free validator for completed operator manifests. It requires a valid capture ID, environment, project reference, UTC capture timestamp, read-only confirmation, reviewed capture-file revision, exported core result files, redaction record and restricted raw-export reference.
- The validator enforces conditional Storage consistency: if both managed relations exist, the Storage capture and result files must be recorded; if either relation is absent, the optional capture must not run and its result-file list must be empty. Failed preflight, missing exports, recorded omissions, public raw-export URLs and credential-like field names are rejected.
- Added `tests/dev-088-capture-manifest.test.mjs` with synthetic positive and negative cases, plus `docs/DEV-088-capture-manifest.example.json` and a runbook command for checking a completed manifest.
- Important limit: this validator checks manifest structure and internal consistency only. It does not inspect export contents, authenticate the operator, verify project identity, prove SQL execution or establish hosted behavior. A valid manifest is a review-readiness aid, not a live-capture attestation.
- The manifest validator, its synthetic tests and latest runbook guard are pending CI on the current branch head. No Foundation connection or production changes were made.


### Capture manifest validator CI evidence

- Run `49511704310` (run 100) passed the new manifest validator and synthetic acceptance suite, capture-script/runbook checks, native vacancy harness and disposable PostgreSQL moderation/RLS/ACL acceptance.
- Tightened date validation to reject impossible calendar dates (for example, 31 February) as well as non-UTC timestamps. Added negative fixtures for impossible capture and redaction dates.
- GitHub Actions run `49511759045` (run 102) passed on commit `14d9e103c19cff27a76b515734b6cbc89d507288`. All 13 reported steps succeeded, including syntax checks, manifest acceptance tests, read-only capture checks, PostgreSQL moderation/audit/RLS/ACL acceptance and fixture cleanup. [Run evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/49511759045).
- This is CI evidence for the manifest validator and synthetic fixtures only. No operator manifest or live Foundation export has been submitted or inspected.
