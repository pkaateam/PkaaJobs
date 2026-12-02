# PkaaJobs V1.0 — Administrator completion gate

Date: 2 December 2026. Target public release: 12 December 2026. Internal build numbering is not a public version. Development branch: `develop/build-006-authentication`. Production main is not approved for merging by this checklist.

## Core scope implemented (not equivalent to final acceptance)
- Administrator-only navigation, database-backed overview and role directory.
- Company verification, review, revocation, review history and pending queue pagination.
- Vacancy moderation, health, publication lifecycle, audit filters and pagination.
- Candidate/employer ordinary role changes with reasons and atomic event history. Privileged roles protected.
- Integrated four-source audit feed, bounded consistent snapshot CSV, minimal evidence register, integrity metrics, evidence browser and activity summary.
- Manual security incidents, incident lifecycle, severity/category/status/ID filters, overview, same-session retry protection and current-page CSV.
- Khmer, English and Chinese labels; security/role/session guards.

## Release-critical acceptance gate
- [ ] Check latest exact branch CI; resolve all failed workflows.
- [ ] Authenticated administrator browser walkthrough in three languages and desktop/mobile.
- [ ] Dedicated synthetic admin, candidate and employer identities: test permission matrix through real REST and private storage HTTP without exposing tokens.
- [ ] Populated rollback-only integration tests: audit capture, source deletion behavior, four-source pagination, 500/501 export boundary, role dependency and incident transition/retry concurrency. If fixture setup is blocked, document the exact error and do not bypass provider restrictions.
- [ ] Review password compromise protection, CAPTCHA, session invalidation and direct API security; record limitations and founder decision.
- [ ] Confirm privacy policy, approved retention period and erasure process. No indefinite or immutable archive claim.
- [ ] Reconcile against official MDM, inspect accessibility, translation quality, performance and security advisor findings.
- [ ] Review branch diff and obtain founder approval before production merge/deploy; verify actual deployed site.

## Remaining feature scope, separate from verification
- Account suspension/restoration across Auth, active sessions, all RLS and storage paths; do not equate role revocation to suspension. No unverified suspension feature.
- Privileged role administration: keep disabled unless an explicit safe governance model is approved.
- Automatic security event detection: hosted logs are available; database Auth audit table was empty. No fabricated failure counts, no browser management key, no raw log ingestion without privacy review.
- Full incident history pagination, audit evidence retention controls, alert routing and aggregation source management; implement only against approved requirements and available free infrastructure.
- Complete platform release acceptance, including non-administrator workflows.

## Operating instructions
Work in bounded batches, not endless feature expansion. Verify existing results before new work, preserve the $0 additional infrastructure constraint, record commit/CI/database evidence and blockers. Do not claim 100% unless gates actually pass. No real user account mutations, secrets in source, paid services, destructive migrations or production merge without appropriate authorization. Use existing scheduled development where applicable; avoid concurrent branch edits and re-fetch blob SHA before writes.
