# Build 009 — Employer & Company Management
PkaaJobs V1.0 | Development verification | 2026-12-02

## Implementation evidence
- Company profile creation and editing; owner-scoped company synchronization.
- Company logo image validation, conversion to PNG, 512-pixel maximum dimension, public consent, versioned upload and trusted reference preview.
- Private business registration PDF submission, one pending verification per company, history, consent and uncertain-response recovery.
- Administrator review queue and private PDF download; atomic approval/rejection RPC; rejection reason and reviewer accountability.
- Shared vacancy catalog shows verified company status from database and trusted logo references, with initials fallback. Main homepage integration is not complete.
- Employer dashboard: 13 database-backed metrics, including company counts, active/pending/draft vacancies and application stages.
- English, Khmer and Chinese labels and expanded validation messages.
- Verified-role workspace visibility; legacy admin vacancy controls remain disabled.

## Automated evidence
CI [171](https://github.com/pkaateam/PkaaJobs/actions/runs/46795378893), revision a21f1e42f576f03f8d110d478a8193d2a554d7d7: successful static and mocked behavior checks. Earlier runs 150, 152, 154, 160, 162, 164, 166, 168 passed their respective revisions. This is not a browser or live file-transfer test.

## Database migrations applied
- build_009_enforce_employer_company_writes
- build_009_fix_review_guard_table_dispatch
- build_009_secure_employer_verification_submission
- build_009_fix_verification_storage_path_scope
- build_009_atomic_admin_verification_review
- build_009_employer_dashboard_statistics
- build_009_company_logo_owner_role_and_path
- build_009_validate_company_logo_reference

Rollback-only SQL tests confirmed company owner writes, candidate denial, cross-account update denial, verification status restriction, administrator rejection and request/company status synchronization, missing document approval denial, duplicate review denial, dashboard owner counts and candidate denial, external and wrong-owner logo reference rejection and missing logo object rejection. Storage policies inspected; actual Storage API enforcement outstanding.

## Release acceptance gates
- Real authenticated employer and administrator browser journeys, including successful logo/PDF upload and administrator approval with an actual document.
- Storage API cross-account denial, confidentiality, file validation and concurrent submission/review checks.
- Dedicated administrator review UI and shared identity regression tests; populated recruitment-stage dashboard tests.
- Reconcile direct administrator database writes with atomic review workflow; enforce consistent review status across access paths.
- Define consent, retention, legitimate deletion and orphan cleanup procedures. Logo and verification document mutation/deletion by owners currently blocked; old public logo versions persist.
- Verify full locale rendering with native-language review; no claim of complete translation of legacy controls.
- Review verified company identity edits and role revocation handling.
- Resolve or explicitly assess inherited leaked-password protection warning.
- Reconcile internal build breakdown with official MDM.
- No production merge or public release approval implied. No new paid infrastructure introduced.

Build 009 core implementation recorded; automated checks passed for the cited revision; final live acceptance remains open.

## Build 009-G — Application submission security (2026-12-02)
- CI run [231](https://github.com/pkaateam/PkaaJobs/actions/runs/46802922413) passed for revision 6aedcae1f33cc68b0ebead9e4a9844ef10cd4896, including live-vacancy revalidation mocks and withdrawal during private CV preparation.
- Live catalog checks confirmed RLS on jobs, applications, and application_documents, validated metadata constraints, and authenticated-only SECURITY INVOKER application submission RPC (anonymous EXECUTE denied).
- Applied migration build_009_harden_candidate_application_insert in Foundation. Verified the updated policy definition through pg_policies. Direct candidate INSERT requires own applicant ID, candidate role from user_roles, draft/submitted status, approved vacancy with company association and unexpired or null expiry, and cover letter at most 10000 characters. Admin policy is unchanged.
- Existing authenticated UPDATE column grants permit status and updated_at only; application transition authorization and cross-account runtime behavior remain to be tested. No new elevated privileges.
- Configuration verification is not proof of live positive/negative role tests. Browser, Storage API, and final release acceptance remain open.

- Applied build_009_harden_application_status_roles and verified both UPDATE policies in pg_policies. Candidate withdrawal requires current candidate role and applicant ownership. Employer status updates require current employer role, company ownership and existing/target status in the six recruitment stages. Draft and withdrawn rows are excluded from employer UPDATE. Existing administrator policy and status history are retained. Full role-based runtime tests remain open; no strict sequential hiring-stage progression was introduced.

- Build 009-G rollback-only SQL role tests passed (2026-12-02): candidate insert for active vacancy, expired vacancy denial, candidate hiring-status denial, unrelated candidate read and update denial, employer review update, candidate withdrawal, and employer reopening withdrawn application denial. Synthetic identities used authenticated database role and JWT subject; these are database tests, not real sign-in or Storage API tests. Transaction explicitly rolled back. Browser and Storage API acceptance remain open.

- Build 009-G CV storage SQL authorization (2026-12-02): both candidate-cvs and application-documents buckets private, PDF MIME allowlist, 10 MiB configured limit. Rollback-only synthetic metadata tests passed for own-folder upload and read, wrong-owner upload denial, employer pre-link read denial, successful submission RPC linking metadata, linked CV update denial for candidate, unrelated account metadata/object read denial, employer linked metadata/object read permission and employer overwrite denial. No actual PDF bytes uploaded or downloaded. SQL metadata policy testing is not Storage HTTP API or browser acceptance. Transaction rolled back; fixture cleanup independently checked.

- Build 009-G CV link hardening (2026-12-02): applied build_009_enforce_application_cv_link (canonical owner/application/cv.pdf path, PDF metadata, unique path, candidate ownership policy). Initial runtime test detected recursive RLS via storage.objects reference in document INSERT policy; corrected by build_009_fix_cv_link_policy_recursion and build_009_validate_cv_object_trigger. Non-exposed SECURITY INVOKER trigger checks attachment existence in a separate query; direct execute revoked. Six rollback-only tests passed: missing object denial, invalid path denial, incorrect MIME metadata denial, correct link, duplicate denial, normal submission RPC. Actual PDF bytes and HTTP Storage API not tested. No production website merge.

- Build 009-G employer identity integration: CI 245, 249, 253, 257 and 260 passed for stale target cancellation, interrupted upload and final revalidation. Migration build_009_verify_submission_employer_identity adds SECURITY INVOKER verified RPC with expected company ID/name before and after submission. Rollback SQL verified wrong company ID/name rejection, valid submission and document link; verified company fixture required by existing company SELECT RLS. Cleanup confirmed zero fixture records. Both RPCs deny anon execute; legacy RPC retained for compatibility. Existing unique (job_id,applicant_id) index confirms duplicate prevention. Advisor still warns only about disabled leaked password protection. No complete concurrency guarantee, browser or Storage HTTP acceptance; main not merged.


### Candidate withdrawal and application lifecycle authorization

- Frontend withdrawal and employer stage response verification: CI run 320 (46809752633), passed.
- Hosted migration `build_009_restrict_candidate_withdrawal_stages` restricts candidate withdrawal to submitted, reviewing, shortlisted and interview. Employer stage policy excludes self-applications; administrative policy unchanged.
- Rollback-only authenticated-role SQL tests: four active states permitted, four terminal/draft states blocked, employer reopening blocked, ordinary employer update preserved, dual-role self-hiring and terminal withdrawal bypass blocked. Independent cleanup returned zero fixture users and applications.
- Security advisor: existing leaked-password protection warning only. Real authenticated HTTP/browser and PDF transfer acceptance remain outstanding.

### Candidate/employer dashboards, recruitment reporting and initial submission audit

- CI run [386](https://github.com/pkaateam/PkaaJobs/actions/runs/46819426147) passed on revision 88f92f9bfad7eb9c0038dde2691f2e8f28d53b67, including application filters, dashboard drill-down, automatic refresh, recruitment status distribution, historical activity, CSV export, and daily/weekly grouping.
- Hosted migrations: `build_009_candidate_dashboard_statistics`, `build_009_employer_recruitment_activity`, `build_009_recruitment_daily_activity`. SECURITY INVOKER RPCs explicitly restrict applicant/company ownership and verified database roles; anonymous EXECUTE denied.
- Rollback-only authenticated-role SQL tests passed: two distinct employer accounts saw only their own company events; 31-day-old events excluded; daily totals matched aggregate counts across 31 Cambodia-calendar buckets; candidate dashboard counted two own applications; employer analytics denied for candidate role.
- Identified an audit gap: existing status-history trigger recorded updates only. Applied additive hosted migration `build_009_record_initial_application_submission`: private, fixed-search-path SECURITY DEFINER trigger writes one initial submitted event with null old_status on INSERT; excludes draft inserts. Direct function EXECUTE revoked from anon/authenticated/PUBLIC. Existing UPDATE history trigger preserved.
- Second rollback-only authenticated-role test passed: candidate submitted insert creates one history row attributed to candidate, draft insert creates none, employer reviewing transition creates one event, repeated same-stage update creates no duplicate, and daily/aggregate counts match. Independent cleanup confirmed zero fixture users, applications, and history rows.
- Initial submissions before the new trigger are not backfilled: historical reporting is based on actually recorded events, not a complete retrospective submission history. Existing events and production website unchanged. Browser sign-in, Storage HTTP byte transfers and final live release acceptance remain open.
- Supabase security advisor still reports inherited leaked-password protection disabled; no additional warning returned. See https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection.

### Integrated recruitment performance workspace
- Run 400 passed (599a39e62fa1d05ae9cd59941a0b9057ffabd500): integrated dashboard refresh, full CSV export, failure and account-change guards, mean and median indicators. Implementation 083170c3c03cf46928147a5ea50806ec60c20921.
- Hosted migrations: build_009_recruitment_cohort_conversion, build_009_recruitment_time_to_stage, build_009_integrated_recruitment_performance. Rollback-only SQL tests verified cohort cutoff, distinct stage counts, ownership, first-entry timing, mean versus median, and null empty samples. Reports use first recorded submissions only; cohorts may be incomplete. Combined report sections are separate validated requests, not an atomic snapshot.
- Actual signed-in browser and Storage API acceptance remain open. No main branch merge.

### Published vacancy catalog and saved-job synchronization
- CI runs 410, 414, 418, 422 and 426 passed for keyset catalog pagination, protective 10,000-record limit, mixed bookmark identifiers, targeted retrieval and cloud synchronization. Latest tested revision 425c8204f4971c7ee458ffcf4ccae4d9049717fe.
- Hosted migration build_009_saved_jobs_owner_sync restricts insert to approved, unexpired company vacancies; read/delete owner-only; update revoked; anonymous access denied. SECURITY INVOKER RPC set_my_saved_job implements confirmed idempotent save/remove.
- Rollback SQL tests passed for own save/remove, duplicate prevention, unrelated owner isolation, expired and draft denial. Existing browser-only bookmarks retained on device but not automatically imported into cloud; sample bookmarks remain local. Cross-device signed-in browser acceptance still outstanding. Server-side general search was subsequently implemented; see newest-first vacancy discovery and career intelligence sections. No main merge.

### Newest-first vacancy discovery and database indexing (2026-12-02)
- CI run [46825890263](https://github.com/pkaateam/PkaaJobs/actions/runs/46825890263) succeeded for revision aaf38ab1432707f8bd2290ec1febd4f7bd8c0777, covering newest-first ordering, composite cursor, timestamp ties and missing publication dates in mocked tests.
- Applied hosted migration `build_009_published_vacancy_order_index`: `CREATE INDEX IF NOT EXISTS jobs_published_order_idx ON public.jobs (published_at DESC NULLS LAST, id ASC) WHERE status='approved' AND company_id IS NOT NULL;`
- Catalog verification confirmed valid and ready index and jobs RLS enabled. Representative EXPLAIN before migration used jobs_status_created_idx plus Sort; after migration used jobs_published_order_idx without a separate Sort. The jobs table contained zero rows at inspection, so this is query-plan evidence, not a production latency or load benchmark.
- Security advisor returned the inherited leaked-password protection warning only. No role, grant, policy or vacancy data changes; no new paid service. Live HTTP and browser acceptance remain outstanding.

### Career intelligence and cloud preferences (2026-12-02)
- Implemented local CV skill coverage, top-ten skill-based recommendations, optional location/employment/work-mode filters, explicit profile-skill reuse and device preference storage.
- Applied hosted migration `build_009_cloud_career_preferences_recent_matches` creating candidate_career_preferences with RLS, candidate-owner read/write policies, authenticated-only privileges and SECURITY INVOKER my_recent_career_matches RPC. Feed uses opted-in saved account preferences and returns up to 50 approved, unexpired company vacancies published in the past seven days. Feed is retrieved on demand or when restoring opted-in preferences; no background notification delivery, semantic AI or email service.
- Frontend commit 053542d003f642ff9c1ab8eff06224d2ff19598f; regression commit a2ec5af9030c7c14c91f6bf9abeb20b6b4c175fd. CI run [46828438219](https://github.com/pkaateam/PkaaJobs/actions/runs/46828438219) succeeded.
- Rollback-only authenticated-role SQL assertions passed for owner create/read/update/delete, unrelated account read/update/delete denial, foreign insert denial, and empty feed execution. Independent cleanup confirmed zero fixture users and preferences. Catalog verified RLS and anonymous table/function access denial. Populated-feed behavior was subsequently verified in rollback-only SQL tests; actual HTTP/browser acceptance and notification delivery remain unverified or unimplemented.
- Security advisor returned the inherited leaked-password protection warning only. No new paid service and no production merge.

### Recent vacancy feed integration and release gates (2026-12-02)
- CI [46831534786](https://github.com/pkaateam/PkaaJobs/actions/runs/46831534786) passed for revision 46fa4c47cf277e1b3d3df7bc1ce535f96b8acf0d. Feed entries open the application assistant after vacancy identity and availability revalidation; existing nonempty draft preserved.
- Populated rollback-only SQL test returned the eligible Phnom Penh Full-time Hybrid vacancy and excluded mismatched location/type/mode, expired and pending vacancies. Disabled feed and unrelated candidate returned no results. Independent cleanup found zero fixture users, companies, jobs and preferences.
- Further frontend race protection: revision 6848d4fe79de21f3853a8320c513eb0367154404 ensures the newest competing feed selection wins and cancels selection when catalog refresh changes the current vacancy. Regression tests in ec6e8d52fb19abf76e4ea40c5447c41769d4d315; CI pending at recording.
- Release gate remains OPEN. Real browser sign-in and complete candidate/employer/admin journeys, actual PDF/logo Storage HTTP transfers, real-world load benchmarks, native locale review, MDM reconciliation and inherited security warning still require evidence. In-app feed is not background email/push delivery. No main merge.

### Storage HTTP acceptance harness (2026-12-02)
- Secure transport CI [46832451804](https://github.com/pkaateam/PkaaJobs/actions/runs/46832451804) passed at 74aadf88a0542d62142440938dcd6ebd157e35c8.
- Added `tests/storage-http-acceptance.mjs`: network-free fixture self-test via `node tests/storage-http-acceptance.mjs --self-test` is included in existing behavior CI. Live mode checks synthetic PDF upload/download SHA-256 integrity, replacement, anonymous and unrelated-account read denial, foreign upload/overwrite/delete denial, and fixture cleanup.
- Live mode requires pre-provisioned dedicated synthetic accounts with emails matching pkaajobs-storage-test-*@example.invalid and distinct UUIDs, short-lived access tokens, a project URL and publishable (not service role) key. Provide environment variables PK_STORAGE_TEST_OPT_IN=dedicated-test-accounts-only, PK_TEST_SUPABASE_URL, PK_TEST_PUBLISHABLE_KEY, PK_TEST_OWNER_TOKEN, PK_TEST_OTHER_TOKEN, PK_TEST_OWNER_ID, PK_TEST_OTHER_ID; then run `node tests/storage-http-acceptance.mjs` in a controlled test environment. Do not commit tokens or use real candidate accounts. Prefer a nonproduction test project with equivalent policies. Random acceptance paths are separate from canonical cv.pdf; this tests candidate-cvs HTTP policies, not the entire application-document or verification/logo workflow.
- Live test has not been executed: no dedicated authenticated test tokens supplied. No production storage writes or new paid service. Build 009 release gate remains open.

- CI [46832827600](https://github.com/pkaateam/PkaaJobs/actions/runs/46832827600) succeeded after the initial harness and documentation; the preceding run 46832786607 was cancelled, not failed.
- Revision 51327ad7136acefad2c3c5bc1ffd99af2f783f1a expands the network-free self-test to execute the full acceptance workflow against an injected in-memory mock, including detection of an unauthorized read and cleanup after failure. Preflight now requires a recognized missing-object response for both synthetic paths and will not write or delete when authorization is denied. Cleanup likewise checks absence rather than treating authentication failure as deletion evidence. Latest CI pending at recording; no live HTTP execution.

### Administrator approval revision and eligibility protection (2026-12-02)
- Administrator UI regression CI [46833760192](https://github.com/pkaateam/PkaaJobs/actions/runs/46833760192) succeeded for cd1b2607b8fb160fe8455b7999a7ce288e466c1f. Prior recruitment lifecycle and offline Storage harness CI passed.
- Applied hosted migration `build_009_guard_vacancy_review_revision`: private SECURITY INVOKER BEFORE INSERT/UPDATE trigger controls jobs.updated_at on the server, advances the prior finite revision, rejects authenticated self-approval/self-rejection, and checks administrator role, verified company ownership, unexpired vacancy and valid content for authenticated approval transitions. No new elevated privileges; trigger function direct execution revoked from public/anon/authenticated. Existing review RPC and audit insertion retained.
- Rollback-only authenticated-role SQL test passed: employer cannot preserve stale revision after changing content; stale administrator review RPC rejected; direct admin approval of unverified, expired and self-owned fixtures rejected; valid fresh review approved and published with one audit event. Independent cleanup confirmed zero synthetic users, companies, jobs and job review events.
- Security advisor: inherited leaked-password protection warning only. Remaining: direct administrator updates that satisfy eligibility can still bypass the review RPC audit event; employer verification review consistency, real Storage HTTP and browser acceptance remain open. No production branch merge or paid service.

### Atomic vacancy review audit (2026-12-02)
- Applied hosted migration `build_009_atomic_vacancy_review_audit`. Existing public review_pending_vacancy RPC retains its signature and SECURITY INVOKER boundary. Non-exposed private SECURITY DEFINER implementation checks auth.uid() and database admin role, validates decision/reason/revision, locks pending job and verified company for approval, rejects self-review, updates status and inserts audit event atomically. Fixed empty search path; explicit EXECUTE grants only to authenticated/service_role, no anonymous access.
- Direct authenticated approval/rejection transitions and inserts are blocked by private trigger; authenticated direct job_review_events INSERT grants (table and columns) revoked. Authorized employer draft/pending edits preserved. Trusted SQL/service-role maintenance remains outside this application-user restriction; historical events not backfilled. Other administrative transitions (closed/returned/reopened), edits to already approved content, and employer-verification audit consistency remain separate work.
- Rollback-only SQL tests passed: nonadmin RPC denial, direct admin approval and rejection denied, forged audit denied, fresh approval with correct reviewer/note and publication timestamp, missing rejection reason denied, rejection audit recorded, duplicate review denied. Independent cleanup verified zero synthetic users, jobs, companies and events. Catalog verified anonymous RPC EXECUTE denied and authenticated direct audit INSERT denied.
- Security advisor returned inherited leaked-password protection warning only. Production branch unchanged; no new paid services. Live authenticated browser and actual Storage HTTP acceptance remain outstanding.

### Atomic employer verification (2026-12-02)
- Applied hosted migration `build_009_atomic_employer_verification`. Existing public review_employer_verification RPC signature retained with SECURITY INVOKER wrapper; non-exposed SECURITY DEFINER implementation checks authenticated database administrator role, validates decision and rejection reason, locks pending request and company ownership row, blocks self-review, requires canonical PDF path and application/pdf Storage metadata for approval, and updates request/reviewer/timestamps/notes and company verification status in one transaction. Fixed search path and restricted execute grants. Direct authenticated creation of verified companies, direct company status changes, forged completed requests and review-row mutations are blocked; ordinary company profile edits and pending request creation preserved.
- Rollback-only SQL assertions passed: nonadmin review denial, ordinary employer profile edit, direct admin company status and verification changes denied, missing and wrong-MIME metadata denied, valid approval synchronizes company and request with reviewer attribution, blank rejection reason denied, valid rejection synchronizes both rows, duplicate review denied. Independent cleanup confirmed zero synthetic users, companies, requests and Storage metadata objects. Anonymous RPC execution denied. No actual document bytes uploaded or inspected.
- Security advisor returned existing leaked-password protection warning only. Verified company identity changes, privileged maintenance and revocation workflows, live authenticated browser/Storage HTTP tests remain separate release gates. No production merge or new paid service.

### Company identity verification lock (2026-12-02)
- Hosted migration `build_009_verified_company_identity_lock` prevents authenticated direct changes to company name, address and website while verified or pending (including pending request rows). Ordinary description and industry changes remain permitted. Private SECURITY INVOKER triggers with fixed search paths; direct execution revoked. Pending request insertion takes a company row share lock to coordinate concurrent identity updates; concurrency stress testing remains outstanding.
- Rollback-only SQL tests passed: verified name/address/website changes denied, pending request rename denied, direct administrator rename denied, ordinary profile edits and unverified rename permitted, correction after rejection permitted, and employer pending request creation retained. No actual PDF bytes transferred.
- Frontend localized identity restriction explanation added in fb8c744b35b84949876f8725f5412e4feff8bb6a. CI pending. Controlled revocation and identity-change review workflow still required; no production branch merge.

### Audited company verification revocation (2026-12-02)
- Hosted migration `build_009_audited_company_verification_revocation` adds admin-only readable company_verification_events and restricted atomic revocation RPC. Revocation requires administrator role, expected company name, currently verified status, nonempty reason (up to 2000 characters), no self-review and no pending request. Transaction sets company unverified, closes its approved vacancies, records closure events and one company revocation event; drafts and previous applications are retained. No actual company was revoked. Company event FK restricts company deletion; retention/deletion procedure remains to be designed.
- Rollback-only SQL assertions passed for nonadmin denial, self-revocation denial, missing reason, pending request, wrong name, valid revocation, closed approved vacancy, unchanged draft, attributed audit events, duplicate denial and subsequent identity correction. Revocation RPC is backend-only; admin UI and re-publication workflow still outstanding. Existing verification rejection for a previously verified company needs separate consistency protection; concurrent approval/revocation stress testing and actual HTTP/browser acceptance remain outstanding. No production merge or additional paid service.

### Re-verification and controlled vacancy republication (2026-12-02)
- Revocation interface CI [46835884771](https://github.com/pkaateam/PkaaJobs/actions/runs/46835884771) passed at f04bdebf287d99590c1e261d8b052de6ecf3ea1c.
- Hosted migration `build_009_reverification_and_closed_vacancy_resubmission` closes approved vacancies on rejected company verification, writes closure events and a company revocation event when previously verified, and preserves previous applications and drafts. Fresh company approval does not reopen vacancies automatically. Owner-only authenticated resubmission RPC requires employer role, verified owned company, closed status, matching revision, valid content and unexpired vacancy; moves to pending and records an employer resubmission event. Separate administrator approval remains mandatory.
- Rollback-only SQL assertions passed for re-verification rejection closure and audit, unverified/foreign/expired/stale resubmission denial, successful fresh company approval without automatic republication, employer resubmission and fresh administrator approval with full closure/resubmission/approval event sequence. Independent cleanup verified zero fixture users, companies, jobs, requests, Storage metadata and audit records. Anonymous RPC denied. Security advisor returned inherited leaked-password warning only.
- Employer interface commit e6ad5a6c060f5f5d40eb3b7dceb238639b18d170; regression test commit f263e227e89feb534b95ce30927d98d12891354b. Latest CI pending at recording. Expired closed vacancies cannot be resubmitted through this operation; renewal workflow, concurrency stress testing, actual Storage HTTP and live authenticated browser acceptance remain open. No real company revocation or vacancy publication, no main merge or new paid service.

### Expired vacancy renewal (2026-12-02)
- Previous resubmission CI [46836342726](https://github.com/pkaateam/PkaaJobs/actions/runs/46836342726) succeeded. Hosted migration `build_009_expired_vacancy_renewal` adds authenticated employer-only RPC for owned, expired closed/expired/approved jobs under a verified company. Requires exact revision and finite future closing date within 366 days. Changes status to pending, records prior/new expiry in review history and requires fresh administrator approval.
- Rollback-only SQL tests passed: foreign owner denial, past and excessive date denial, stale revision denial, still-live vacancy denial, valid renewal to pending and fresh approval with both audit events. Cleanup and anonymous RPC denial verified independently. Security advisor inherited leaked-password protection warning only.
- Employer UI uses Cambodia local closing date at 23:59:59 (+07:00), explicit confirmation and exact response ID. Implementation c13f659124dd6832b5625e24222ce0162836e65d; regression tests bacbe86c62ff8f365791f035537b5660676f273d. CI pending at recording. Scheduled status expiration, public data API expiry enforcement, concurrent workflow stress tests and actual authenticated browser/Storage HTTP acceptance remain outstanding. No real vacancy renewed; no production branch merge or paid service.
