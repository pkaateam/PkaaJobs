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
