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

## Consolidated acceptance checkpoint — 3 December 2026

Verified code revision: [b924b9e](https://github.com/pkaateam/PkaaJobs/commit/b924b9ec199dd9fd19d0c9e569d68c4da6ef84d4). Exact push CI [47007225334](https://github.com/pkaateam/PkaaJobs/actions/runs/47007225334): both jobs passed. This checkpoint supersedes earlier pending isolated-test statuses, not the live release requirements. Subsequent commits require their own CI check.

| Acceptance area | Verified CI | Scope / limitation |
| --- | --- | --- |
| Administrator HTTP harness | [46971733822](https://github.com/pkaateam/PkaaJobs/actions/runs/46971733822) | 72 mocked HTTP outcomes; not live requests. |
| Populated read/write policy matrix | [46972392025](https://github.com/pkaateam/PkaaJobs/actions/runs/46972392025) | 40 read outcomes and 101 write denials on synthetic relations. |
| Employer verification submission | [46972704374](https://github.com/pkaateam/PkaaJobs/actions/runs/46972704374) | One legitimate and nine invalid submissions; simplified company/storage ownership policies. |
| Company review/revocation | [46973324603](https://github.com/pkaateam/PkaaJobs/actions/runs/46973324603) | Approval, rejection, document checks, vacancy closure and audit rollback. |
| Vacancy lifecycle | [46973895060](https://github.com/pkaateam/PkaaJobs/actions/runs/46973895060) | Approval, rejection, renewal, resubmission, four audit-failure rollbacks and retries. |
| Roles and incidents | [46975027760](https://github.com/pkaateam/PkaaJobs/actions/runs/46975027760) | Dependency protection, last role, audit rollback, incident lifecycle and idempotency; prior fixture failures corrected. |
| Private entrypoint gate | [46975433703](https://github.com/pkaateam/PkaaJobs/actions/runs/46975433703) | All 11 proposed bodies with actual proposed gate and synthetic Auth session tables; live fingerprint assertions not executed. |
| Concurrent vacancy and incident operations | [46976118460](https://github.com/pkaateam/PkaaJobs/actions/runs/46976118460) | Two database connections with confirmed lock wait; one committed decision or incident. |
| Concurrent role changes | [47007042398](https://github.com/pkaateam/PkaaJobs/actions/runs/47007042398) | Duplicate grant and competing revocations; last role preserved. |
| Concurrent account access journal | [47007225334](https://github.com/pkaateam/PkaaJobs/actions/runs/47007225334) | Duplicate request, competing pending request, suspend and restore CAS; mock Auth ban/session state. |

### Release disposition — core versus protected prototype
- Core administrator functionality: implemented; offline, mocked and disposable SQL acceptance passed at the recorded revision. Not certified for production.
- Account suspension/restoration and reconciliation lookup: **disabled**, despite passing isolated prototype tests. No production migration or provider connection approved.
- Privileged role management: protected. Automatic detection/alert routing and evidence retention governance remain outside the verified core.
- Do not promote synthetic fixture acceptance into live browser, live REST/storage, actual schema/fingerprint or provider acceptance.

### Remaining release gate (priority order)
- [ ] Dedicated synthetic identities and compatible isolated environment; run real REST/storage and authenticated administrator walkthrough, with no secrets committed or pasted into chat.
- [ ] Validate actual four-source audit against representative schema, fingerprint compatibility, production triggers/constraints, pagination, permissions and rollback. Five-source proposal remains inactive.
- [ ] For account access activation only: supported provider revocation, exclusive ban authority, verified connection/lock implementation, reconciliation, signed URL and realtime acceptance. If unresolved, keep disabled and obtain explicit founder scope decision.
- [ ] Security advisor findings, CAPTCHA/password compromise protection, retention/erasure and privacy review, accessibility, translation, performance, MDM and candidate/employer release acceptance.
- [ ] Review exact candidate revision and CI, obtain founder approval for production merge/deployment and verify deployed site.

**Current disposition:** no production promotion. Do not add more account-access prototype features merely to increase coverage; prioritize actual release evidence. No additional paid infrastructure authorized. Public release remains PkaaJobs V1.0, target 12 December 2026, conditional on release acceptance.

### Foundation read-only preflight — 3 December 2026

- [x] Consolidated checkpoint exact CI [47007412957](https://github.com/pkaateam/PkaaJobs/actions/runs/47007412957) passed at bf34b83de1c7a8db1e0ee62b57652fbe8160e676.
- [x] Connected project inventory: Foundation is ACTIVE_HEALTHY; only one project visible. No separate hosted acceptance environment confirmed.
- [x] Read-only catalog comparison of all fingerprint guards extracted from the account-access gate and audit proposals: **16/16 exact signatures and definition hashes matched**, including 11 private functions and five public audit RPCs. No user records, DDL, or provider mutations. Recheck immediately before any future migration; this is compatibility evidence, not proof that the proposed replacements can be deployed.
- [ ] Foundation security advisor reported one warning: leaked-password protection disabled. [Official password security documentation](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) states the built-in breached-password feature is Pro or above. Under the zero-additional-cost policy, retain this as an unresolved risk requiring founder review; review available password strength and administrator MFA controls separately. Do not claim an equivalent client-side substitute or upgrade the plan.
- [ ] Dedicated authenticated test identities and real REST, Storage, browser and actual-schema acceptance remain outstanding. Prefer a local Supabase stack with synthetic-only seed data and the project schema (not a production-data dump); [local Auth testing](https://supabase.com/docs/guides/auth/testing-auth-flows) supports Mailpit email capture. Existing live harness requires designated test credentials; do not paste credentials into chat or commit them. No hosted test project created, no local stack started, and no fixture accounts provisioned in this checkpoint.

### Full CI checkpoint — 3 December 2026

- [x] Exact revision [e36274d](https://github.com/pkaateam/PkaaJobs/commit/e36274d3564d3c8100f1e5a24976928b769214bc), push [47012459507](https://github.com/pkaateam/PkaaJobs/actions/runs/47012459507), all three jobs completed successfully: auth-static, account-access-isolated-db, foundation-schema-isolated-db.
- [x] Recovered Foundation schema compiled in disposable PostgreSQL 17. Synthetic account-access and concurrent administrator acceptance passed in disposable PostgreSQL 16. Static, behavior, offline browser, release barrier and HTTP harness self-tests passed.
- [ ] Real local Supabase Auth/REST/Storage and authenticated browser acceptance are not established by these results. Hosted controls and provider-dependent account suspension remain unresolved; keep protected functionality disabled. Do not promote production on this evidence alone.

### Consolidated regression checkpoint — 3 December 2026

- [x] Local schema drift, disabled RLS and missing private CV bucket regression tests: [315298e](https://github.com/pkaateam/PkaaJobs/commit/315298e7757f2c633b709622e3711c1f6185b8a7), [CI 47072731970](https://github.com/pkaateam/PkaaJobs/actions/runs/47072731970) passed.
- [x] API URL confinement regressions: [52d96b2](https://github.com/pkaateam/PkaaJobs/commit/52d96b2a1a933b718680e57e1269d36ae1045fb0), [CI 47073111524](https://github.com/pkaateam/PkaaJobs/actions/runs/47073111524) passed.
- [x] Partial synthetic identity provisioning and anonymous identity rejection: [da62a7b](https://github.com/pkaateam/PkaaJobs/commit/da62a7be714895aa485fe233f8f0c9b325cb30ec), [CI 47073198781](https://github.com/pkaateam/PkaaJobs/actions/runs/47073198781) passed.
- [x] Runner token cleanup on storage failure and invalid session rejection: [0ef3af5](https://github.com/pkaateam/PkaaJobs/commit/0ef3af564725219979262f590f6aebda01ca293d), [CI 47073413691](https://github.com/pkaateam/PkaaJobs/actions/runs/47073413691) passed.
- [x] Offline guest workflow and protected administrator control assertions: [a78b51e](https://github.com/pkaateam/PkaaJobs/commit/a78b51e998f326fc729e641613800ea3c2e22b3f), [CI 47073543021](https://github.com/pkaateam/PkaaJobs/actions/runs/47073543021) passed.

These are regression and offline acceptance results only. The next milestone is a representative isolated local Supabase stack and actual authenticated Auth, REST, Storage and browser outcomes. No hosted provider acceptance, production migration or launch authorization is inferred. Keep suspension/restoration and reconciliation disabled. Avoid further marginal test-only commits unless they close a concrete release blocker.


### Real isolated provider acceptance checkpoint — 3 December 2026

- [x] Exact runtime revision [4dab3be](https://github.com/pkaateam/PkaaJobs/commit/4dab3be31cb856181cb8e28f0c161550b7f664eb), [CI 47080351676](https://github.com/pkaateam/PkaaJobs/actions/runs/47080351676): disposable Supabase startup, Foundation compilation, 16 function fingerprints, 26 RLS relations, local isolation marker, credential role checks, real synthetic account acceptance and final stack teardown all passed.
- [x] Five distinct synthetic Auth accounts, designated database roles, actual password sign-in, identity checks, administrator REST aggregate and filtered audit responses, unauthorized role denials, synthetic role-directory visibility, and sensitive relation admission probes; private CV upload/download/replacement, cross-account denial and fixture cleanup. Sensitive zero-row admission probes are not populated RLS proof.
- [x] Browser runner wired to CI at [043a5f2](https://github.com/pkaateam/PkaaJobs/commit/043a5f2d2e7bcf3f02ec625422d1befb5909f873); exact authentication regression [47081927008](https://github.com/pkaateam/PkaaJobs/actions/runs/47081927008) passed.
- [ ] Exact integrated browser run [47081927002](https://github.com/pkaateam/PkaaJobs/actions/runs/47081927002) was in progress at this checkpoint. Require all six actual browser scenarios (admin, candidate, employer; desktop and mobile), reload/refresh and logout, and final teardown to pass. Test-only CAPTCHA substitution must never be deployed and does not certify hosted CAPTCHA.
- [ ] Real populated representative audit and account data authorization, complete authenticated browser workflow coverage beyond login/reload/logout, production security/privacy/accessibility/localization/performance review and MDM reconciliation remain outstanding as specified above.
- [ ] Final exact release-candidate CI and documented release decision. Do not infer readiness from earlier passing revisions. Account suspension/restoration and reconciliation remain disabled; no hosted database write, production merge, deployment or paid infrastructure authorized by this checkpoint.

**Disposition:** Core isolated Auth/REST/Storage milestone verified. Authenticated browser and final release acceptance are not yet complete. Interface expansion remains deferred pending the authenticated integration gate.


### Authenticated browser acceptance checkpoint — 3 December 2026

- [x] Earlier integrated run [47081927002](https://github.com/pkaateam/PkaaJobs/actions/runs/47081927002) failed at browser acceptance (no result before timeout); final stack teardown passed. Do not treat that run as green.
- [x] Corrected browser routing and stage diagnostics at [d96dc29](https://github.com/pkaateam/PkaaJobs/commit/d96dc29f3c502b123fcf9709f447ae3d25726e5f). Exact authentication regression [47082612692](https://github.com/pkaateam/PkaaJobs/actions/runs/47082612692) passed.
- [x] Exact corrected runtime run [47082612478](https://github.com/pkaateam/PkaaJobs/actions/runs/47082612478): real synthetic account and browser acceptance step completed successfully, including three roles at desktop and mobile sizes, login, verified identity and role UI, session restoration after reload, logout and private UI reset, plus real synthetic REST and private Storage acceptance.
- [x] Corrected runtime [47082612478](https://github.com/pkaateam/PkaaJobs/actions/runs/47082612478) completed with overall success, including final stack teardown. Authentication regression [47083037319](https://github.com/pkaateam/PkaaJobs/actions/runs/47083037319) also passed on the subsequent documentation-only revision.
- [ ] Full browser coverage of populated business workflows, actual hosted CAPTCHA/recovery/security controls, representative populated RLS behavior, privacy/retention, accessibility/localization/performance and exact release-candidate CI remain separate mandatory release gates. Test-only CAPTCHA substitution and viewport checks do not certify production CAPTCHA or physical device support.
- No production merge, hosted writes, interface expansion or account suspension/restoration activation. The configured isolated authenticated integration milestone is accepted. Final V1.0 release approval remains blocked by the separate release conditions.
