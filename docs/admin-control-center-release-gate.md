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
- Incident history pagination implemented and CI verified. Remaining: audit evidence retention controls, alert routing and aggregation source management; implement only against approved requirements and available free infrastructure.
- Complete platform release acceptance, including non-administrator workflows.

## Operating instructions
Work in bounded batches, not endless feature expansion. Verify existing results before new work, preserve the $0 additional infrastructure constraint, record commit/CI/database evidence and blockers. Do not claim 100% unless gates actually pass. No real user account mutations, secrets in source, paid services, destructive migrations or production merge without appropriate authorization. Use existing scheduled development where applicable; avoid concurrent branch edits and re-fetch blob SHA before writes.

## Verification checkpoint — 2 December 2026
- [x] Incident history pagination CI [46851034217](https://github.com/pkaateam/PkaaJobs/actions/runs/46851034217) passed for 2153d060748ed051b55ecaac4dcf7d5938435552.
- [x] Reusable database catalog and unauthenticated-denial assertions: `tests/admin-database-baseline.sql` ([ab9132c](https://github.com/pkaateam/PkaaJobs/commit/ab9132c490f7663d228bf6653a3fbd3230d7fa28)). Executed successfully against Foundation in rollback-only transaction, with no account fixtures or schema/data writes. Seven sensitive tables verified RLS/grants, 11 public administrator RPCs verified invoker mode, empty search path, authenticated execute and anonymous denial; all 11 denied authenticated database role without user identity. Employer verification retains restricted owner insertion by design.
- [ ] Populated role-specific and real authenticated HTTP/browser testing remain mandatory. Catalog tests do not prove policy behavior against populated records; a passing no-identity test does not establish full administrator acceptance. Latest new branch CI must still be verified.

### Administrator interface acceptance checkpoint
- Previous database-baseline revision CI [46851337389](https://github.com/pkaateam/PkaaJobs/actions/runs/46851337389) passed on 610f1aca5b074c2eb65f1bfd4c40e92a70ccfb5a.
- Static inspection of administrator markup found no duplicate IDs, missing navigation targets or unlabeled form fields. Corrected one missing translation for All roles in [2fcf021](https://github.com/pkaateam/PkaaJobs/commit/2fcf021a686df36140254f1bc6c0732369d71cea). Added automated markup checks for IDs, labels, links and nonempty English/Khmer/Chinese static option/button/heading/label attributes in [aff4e24](https://github.com/pkaateam/PkaaJobs/commit/aff4e249add53cc0e9d00f00da58fcfeeb98d635). New CI must pass before accepting the regression test. Static inspection does not establish keyboard behavior, contrast, translation accuracy or live browser accessibility.
- Populated database and real authenticated REST/storage/browser acceptance remain blocked pending suitable synthetic test identities/environment. No attempt to bypass previous fixture restrictions. No real accounts, database schema, or production settings changed.

### 3 December 2026 — administrator offline browser acceptance
- Previous interface acceptance CI [46851815781](https://github.com/pkaateam/PkaaJobs/actions/runs/46851815781) passed at 08b2bc6f78b4c22a5a9764d5a7979bc5635b7358.
- Extended existing network-disabled Chrome smoke test in [0035057](https://github.com/pkaateam/PkaaJobs/commit/0035057e4b8cc4f38f49b557e9932252904d7f21) to check central admin visibility, 16 localized controls across English/Khmer/Chinese, navigation target visibility and confidential output/input clearing on simulated administrator role loss and account reset, at desktop and mobile window sizes. Test-only change; no live account, production or database modifications. Latest CI not yet confirmed at recording. Offline role simulation is not a substitute for authenticated administrator acceptance or visual/keyboard accessibility testing.

### 3 December 2026 — account-access prototype acceptance checkpoint
Verified revision [597e505](https://github.com/pkaateam/PkaaJobs/commit/597e505d565aa5deeed5748fcb232e3a19507949), CI [46969802135](https://github.com/pkaateam/PkaaJobs/actions/runs/46969802135): both jobs and all listed test steps passed.
- [x] Offline desktop/mobile administrator preview, disabled suspension/reconciliation controls, localized English/Khmer/Chinese labels and state clearing on simulated role loss and account reset.
- [x] Disposable PostgreSQL: 26 restrictive policy definitions, 24 synthetic CRUD relations, gate cutoff, atomic journal, private permissions, evidence capture and retention, five proposed audit functions, 500/501 export boundary, keyset pagination, rate limiter, ban provenance and read-only reconciliation.
- [x] Mock server: credential verification contract, scoped journal, connection quarantine, locking contract, session inventory, ban provenance, integrated orchestration, rate-limited mutation and reconciliation HTTP handlers.
- [x] Release barriers: account access proposal rolls back, audit/rate-limit/provenance/reconciliation SQL proposals are commented out, UI controls disabled. No provider mutation or deployment.
- [ ] Actual live credential, least-privileged direct/session database connection and distributed lock tests; full 11 private definer fingerprint checks and replacement tests in an isolated compatible schema; complete actual four-source and proposed fifth-source acceptance against populated representative schemas. Synthetic fixture deliberately omits fingerprint guards; do not infer these passed.
- [ ] Supported provider-wide target-session revocation and exclusive ban authority, including independently imposed provider changes and uncertain-write reconciliation. No token collection, fabricated JWTs, or direct managed Auth table modifications on Foundation. Existing fail-closed prototype is not a finished provider solution.
- [ ] Live synthetic identity acceptance, full real REST/storage matrix, signed URL and realtime behavior, authenticated browser, privacy/retention/erasure, MDM/security review, founder release decision.
**Release decision:** account suspension/restoration and reconciliation lookup remain disabled. Do not expand this prototype indefinitely while live provider integration is unresolved. Prioritize verification of the existing administrator core and overall V1.0 release gates. If the provider integration cannot be safely completed before the target date, document the disabled feature explicitly for the founder's release decision; do not silently remove requirements or mark them complete.
