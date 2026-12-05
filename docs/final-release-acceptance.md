# PkaaJobs V1.0 — Final Release Acceptance Register

Date: 3 December 2026. Target: 12 December 2026, conditional on acceptance. Branch: develop/build-006-authentication. Founder is release authority. No production merge or deployment authorized by this register.

## Controlled requirements and reconciliation

Sources retrieved from the founder's project library: PkaaJobs-MBM-V1.0.docx (PKJ-MBM-001, proposed master framework, 1 December 2026; roadmap controlled under MBM-07); PkaaJobs-Complete-Development-and-Deployment-Roadmap-V1.0.docx (proposed master roadmap, 101 milestones, 13 development sections, one official V1.0 release). These are requirements/planning documents, not verified completion registers. The separately approved organization-wide PKAA TEAM — MDM document and its approval record have not been verified. Do not claim formal MDM compliance.

| Roadmap section | Evidence and release disposition |
| --- | --- |
| 001–005 Foundation | Recovered schema compiled and isolated runtime tested; verify production configuration and actual public feed. |
| 006–008 Auth/account | Six real synthetic browser login/reload/logout scenarios and Auth/REST passed; real hosted CAPTCHA, recovery and other business UI remain open. Repository build labels differ from master: map by feature, not number. |
| 009–016 Core recruitment | Recovered-schema populated SQL assertions cover moderation, application lifecycle, history and ownership. Actual end-to-end populated business workflows, application attachment HTTP and notification integration remain open. |
| 017–025 Candidate | Real candidate profile REST round-trip added; exact CI pending. Broader browser profile, CV and application journey open. |
| 026–033 Employer | Recovered-schema company/vacancy/recruitment SQL checks; real company verification PDF/logo, vacancy lifecycle, application handling and browser journeys open. |
| 034–042 AI-native | Existing deterministic matching tests are not AI accuracy/reliability acceptance. Verify quality, privacy and free-tier feasibility. |
| 043–049 Communication | Notification and messaging review SQL tested in fixture; delivery and deployment status not certified. Telegram deferred. |
| 050–055 Market coverage | Data coverage, freshness, lawful source permissions, duplicate handling and real ingestion acceptance open. |
| 056–062 Revenue | Payment/advertisement/promotions workflows and financial reconciliation unverified; do not infer completion from tables. |
| 063–070 Governance | Administrator isolated acceptance passed for tested flows; protected suspension/restoration and reconciliation disabled; privacy/retention, incident escalation and founder governance open. |
| 071–078 Infrastructure | GitHub/isolated Supabase CI verified; hosted configuration, backup/restore drill, quotas, operational monitoring and rollback remain open. |
| 079–085 UI/accessibility | Offline three-locale and role checks plus real desktop/mobile login acceptance; authenticated locale/accessibility smoke extended, CI pending. Full keyboard, screen-reader, contrast, translation quality, cross-browser/PWA/SEO review remains open. |
| 086–096 Production readiness | Partial technical evidence only; see gates below. |
| Official production deployment | Not approved; main unchanged. |

## Final gates

### FRA-01 Populated business workflows — PARTIAL
Existing populated recovered-schema assertions: administrator role/incident lifecycle, audit pagination and export limits, four-source audit and evidence integrity, sensitive relation read matrix, storage metadata authorization, application submission and employer status transitions, notifications, candidate account, moderation/public feed/expiry/renewal and messaging review. These run against a disposable PostgreSQL fixture, including explicitly identified proposed review SQL; not proof of production deployment. Prior exact regression run 47083194130 passed.
Real isolated provider run 47082612478 passed five synthetic identities, administrator REST and private CV storage plus six authenticated browser scenarios and cleanup. Added populated candidate profile save/read, foreign-account read/update and anonymous denial in commit 8e5603bcd17e54ec3b3f99fefb27be549c2cd6c7. CI pending. Remaining: full employer/company verification and vacancy-to-application journey with real file bytes and statuses; real messaging/notifications; financial workflows.

### FRA-02 Security and privacy — OPEN
Read-only Foundation advisor review 3 December 2026: one security warning, leaked password protection disabled (https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). No paid upgrade authorized. Existing RLS/fingerprint evidence is not full hosted security certification. Verify hosted CAPTCHA/recovery/session revocation, privileged MFA and access governance, data retention/erasure, lawful collection and disclosure, consent for public assets, privacy policy and terms publication, user rights and incident response. Source inspection did not establish an approved privacy policy or terms. No legal compliance claim. Protected provider-dependent account suspension/restoration stays disabled.

### FRA-03 Accessibility, multilingual, performance — PARTIAL
Real authenticated desktop/mobile browser login/restore/logout passed previously. Commit 0138e1a67df2b94e117c53a051e4289ef79ecd6d extends real role continuity across Khmer, English, Simplified Chinese; document language, localized administrator entry, search touch targets, live region and availability of navigation timing. These are smoke checks, not WCAG conformance or a load benchmark. Foundation performance advisor: 30 unused-index INFO findings (https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index), 20 multiple-permissive-policy WARN findings (https://supabase.com/docs/guides/database/database-linter?lint=0006_multiple_permissive_policies). Preserve indexes and RLS semantics until representative load/query plans justify changes. Source index.html approximately 711k characters, not network transfer size. Perform actual transfer/timing measurements, representative load, keyboard/screen-reader/contrast and translation review; actual devices and browsers. Current noindex marker is intentional launch barrier until SEO review.

### FRA-04 MDM — PARTIAL
Requirements reconciled by master section above, not formal certification. Master documents are proposed and separately approved MDM baseline not verified. Confirm full 101-milestone traceability with evidence, correct internal build mapping and approved exceptions. Preserve deferred interface/Telegram scope as open, not silently complete.

### FRA-05 Exact release-candidate CI — OPEN
Previous known passing authenticated runtime: https://github.com/pkaateam/PkaaJobs/actions/runs/47082612478 (d96dc29f3c502b123fcf9709f447ae3d25726e5f); previous regression https://github.com/pkaateam/PkaaJobs/actions/runs/47083194130 (e714b45616a42d7e55e97fa507639ae27179ea40). Subsequent source changes require new exact CI. Before release, freeze candidate SHA, require both authentication regression and isolated runtime acceptance for that exact SHA, review all changed files relative to main, verify production configuration and rollback/backup recovery, record founder approval and verify actual deployment. Do not promote if required gates remain open. No additional infrastructure cost authorized.

**Decision:** NOT READY for final production approval. Core isolated authenticated acceptance passed; additional technical tests are committed and awaiting verification. No hosted writes or production deployment.


## Founder approval checkpoint — 3 December 2026
Founder responded “approved” to the final release acceptance development update. Recorded as approval to continue the five acceptance workstreams and their verification without routine confirmations; not a waiver of unresolved technical, privacy, security or governance gates, nor authorization to deploy an unverified release. Final release-candidate SHA and deployment decision remain unrecorded. Exact source revision 0138e1a67df2b94e117c53a051e4289ef79ecd6d regression passed (47083624616); extended isolated runtime 47083624703 is in progress. Documentation revision b9c945c8c0cb3d7cdcf27308048321e09201353d regression passed (47083754923). Production remains unchanged.


## Verified populated recruitment checkpoint — 3 December 2026
- Exact source revision [d59d27b](https://github.com/pkaateam/PkaaJobs/commit/d59d27b7c29105a415f94d511df34aeb071a11c2): authentication regression [47084304657](https://github.com/pkaateam/PkaaJobs/actions/runs/47084304657) and integrated runtime [47084304625](https://github.com/pkaateam/PkaaJobs/actions/runs/47084304625) both succeeded, including final stack cleanup. Job logs confirm six real browser role/viewport scenarios, populated profile ownership and anonymous denial, real company verification PDF, vacancy approval, CV application and withdrawal, and guarded recruitment fixture cleanup.
- FRA-01: core populated local recruitment HTTP/Storage journey passed. Complete browser business journey, additional external integrations and production acceptance remain open. No actual hosted data or production writes.
- FRA-04: [master-milestone-traceability.md](master-milestone-traceability.md) enumerates all 101 roadmap milestones at [a4636c6](https://github.com/pkaateam/PkaaJobs/commit/a4636c654dba1902f16af13abb097f76ced8c5d6), with explicit scoped evidence and unresolved requirements. Roadmap reconciliation inventory complete; formal approved MDM baseline and full milestone acceptance not established.

## FRA-02 Operational privacy and security review requirements (internal working controls)
This is an internal control proposal, not a published privacy notice or legal certification. Confirm applicable Cambodian and cross-border obligations with qualified review before launch. Do not collect additional personal information solely for testing.

| Data category | Purpose / access boundary | Release verification and unresolved decisions |
| --- | --- | --- |
| Auth identity and account sessions | Authentication and verified role enforcement; user and restricted provider operations | Verify real hosted recovery, CAPTCHA, session expiry/revocation and administrator MFA. Leaked-password warning remains. |
| Candidate profiles and saved jobs | User's career preferences and account management; owner-scoped access | Local profile save/read and foreign-account denial passed. Verify export/correction and full erasure workflow. |
| CVs and application documents | Application submission and authorized employer review; private buckets, scoped access | Local byte transfer and cross-account denial passed. Confirm linked document retention, access revocation, deletion after withdrawal/closure and backups. |
| Company verification PDFs | Company review; restricted employer/admin access | Local upload/review and unauthorized denial passed. Define retention after decision and appeal. |
| Company logos and published vacancies | Public recruitment content with documented consent | Verify consent withdrawal, version removal, public cache expiry, content moderation and source rights. |
| Recruitment messages and notifications | Authorized participant communications and user preferences | Validate deployed delivery, opt-outs, retention and exports without leaking unrelated users. |
| Audit, incident and financial records | Accountability, security and financial operations | Minimize identifiers and restrict access. Approve retention, applicable legal holds and deletion/anonymization controls before enabling retention jobs. |

Proposed operational request procedure: authenticate requester through an approved channel; log a minimized request identifier and scope; inspect record dependencies and permitted retention; obtain owner verification; prepare a dry-run manifest of exact rows, objects, derived records and backup implications; review authorization; apply only approved changes; independently verify absence or documented retained exception; respond securely and log completion without copying CV content. Database references show restrictive owner/creator foreign keys on companies/jobs and other records: deleting an Auth user alone is not an erasure workflow. Never delete production accounts or documents as part of development testing.

Release blockers: verified public privacy notice and terms, documented retention schedule with justified durations and legal holds, verified contact/request process, approved subprocessors and cross-border disclosure, recovery/erasure drill, consent and policy acceptance evidence, actual hosted security controls. No retention periods, legal bases, compliance status, or provider capabilities are presumed approved by standing development authorization.

## FRA-03 and FRA-05 verification boundaries
Prior authenticated locale/touch-target/live-region smoke and all six real browser scenarios passed. Measure representative page transfer, rendering and API latency under a defined dataset and device/network profile before declaring performance acceptance; verify keyboard, focus, contrast, assistive technology and native-language review. Do not remove indexes or combine RLS policies based on advisor counts alone. Exact release candidate still not frozen; d59d27b is verified technical evidence, not final production candidate.


## Additional master standard reconciliation — 3 December 2026
Recovered library sources: PK-JOBS-MASTER-001 v1.2 (PkaaJobs-Master-Standard-V1.2.md, Founder Review Draft, 30 November 2026) and PK-FWK-001 (PkaaTeam-Professional-Framework-AI-Native-System-V1.0.md, proposed 1 December 2026). These are additional controlled references; neither is represented as the separately approved PK-MDM baseline. The 101-milestone register remains authoritative for roadmap inventory only.

| Master standard part | Acceptance evidence / gap |
| --- | --- |
| 1 Document governance | Scoped CI, change history, approval and traceability recorded; approved document baseline and change control review open. |
| 2 Identity | One V1.0 release, founder-controlled Cambodia-first direction; complete sector coverage and brand review open. |
| 3 Founder operations | Role and administrator REST tested locally; all twenty administrative capabilities, MFA, recovery, sensitive-action controls and emergency procedure not certified. |
| 4 Version history | Preserve historical functionality; V8/V9/V9.2/V9.5 preservation comparison remains incomplete. |
| 5 Accounts | Real local role/identity/profile checks and recruitment journey passed; hosted recovery and cross-device acceptance open. |
| 6 Product modules | Core company/vacancy/CV/application journey passed locally; alerts, messaging, broader browser workflows and reporting remain open. |
| 7 Industry/geography | Catalog and representative Cambodia-wide data quality verification open. |
| 8 Business model | Pricing and commercial scope require documented readiness; no claim of financial acceptance. |
| 9 Payment | Actual payment/billing security, reconciliation and financial reporting not certified. |
| 10 Promotion | Advertisement and promotion workflow acceptance open. |
| 11 Technical architecture | Real isolated schema, API and private Storage checks passed; production configuration and all external integrations open. |
| 12 Cybersecurity/privacy | Ownership denials and audit checks passed for tested flows; hosted Auth controls, retention/erasure and privacy compliance open. |
| 13 Localization | Khmer, English, Simplified Chinese smoke passed; independent bundle fallback, font/PDF, Traditional Chinese where required and native-language review open. |
| 14 UX/accessibility | Desktop/mobile smoke and basic accessibility passed; 320px reflow, keyboard, contrast, assistive technology and full UI review open. |
| 15 Integrations | PkaaCV contract recorded; external delivery, payment and shared services not certified. |
| 16 Maintenance | Operational privacy procedure proposed; production backup/restore and monitoring drill open. |
| 17 QA | Real and synthetic scoped regression evidence; financial, complete localization, device and production tests open. |
| 18 Implementation | Continue feature-by-feature evidence under one public release; no silent omission. |
| 19 Baseline | Repository verified as single-file HTML and Supabase Foundation, not Next.js; exact production hosting state open. |
| 20 Acceptance | Final FRA-01–05 gates remain open where evidence incomplete. |
| 21 Permanent rules | No unsupported release claims, paid infrastructure, hosted changes or unauthorized destructive actions; retain verified functionality. |

### Additional runtime verification
- [6a1a422](https://github.com/pkaateam/PkaaJobs/commit/6a1a4223aa8aaa79885eafefbe2f7e0784932348): bounded 100-request real local read benchmark, five concurrent workers, four populated role/data scenarios, 25 samples each; proposed p95 <= 2000 ms and maximum <= 5000 ms per scenario. This is a synthetic smoke threshold, not a production SLA or representative dataset/load certification.
- [37e4095](https://github.com/pkaateam/PkaaJobs/commit/37e409539567012ff984fa1d3fdae455593355d8): independent privileged loopback-only readback confirms absence of the two exact synthetic protected PDF objects after cleanup; explicit object-not-found required. This does not establish production erasure, backup expiry or approved retention.
- Both changes require exact new CI; no new passing result presumed. Documentation and development authorization are not final release approval.


## Extended runtime acceptance checkpoint — 3 December 2026
- Exact source revision [37e4095](https://github.com/pkaateam/PkaaJobs/commit/37e409539567012ff984fa1d3fdae455593355d8): authentication regression [47085071354](https://github.com/pkaateam/PkaaJobs/actions/runs/47085071354) and isolated runtime [47085071352](https://github.com/pkaateam/PkaaJobs/actions/runs/47085071352) passed, including final stack teardown. Subsequent master-standard documentation revision 9cfccf7e409b12eb29efceca2451d72c180f0734 authentication regression 47085246385 passed.
- FRA-02: guarded recruitment cleanup and independent PDF absence verification passed. This is synthetic protected-object deletion, not proof of full production erasure, retention policy or hosted security readiness.
- FRA-03: bounded concurrent local read benchmark passed, 100 requests, five workers, 25 requests per scenario, no data or authorization mismatch. Public vacancy p95 7 ms/max 35 ms; candidate application p95 28 ms/max 29 ms; employer application p95 9 ms/max 11 ms; foreign application denial p95 8 ms/max 42 ms. These are isolated CI timings on a small populated fixture, not production load, network, or browser performance evidence. Comprehensive accessibility, localization and representative load remain open.
- Founder reaffirmed standing development approval. No routine approval requested; outstanding technical and governance gates remain unwaived. Production remains unchanged. Exact final release-candidate certification remains outstanding.


## Direct V1.0 release decision — 3 December 2026

Founder directs development toward the single official PkaaJobs V1.0 release without a public beta. This changes the release sequence, not the security, privacy, quality, or master requirements. No public beta deployment is required. No mandatory acceptance gate is waived. Target launch remains 12 December 2026 unless all mandatory gates pass earlier.

### Updated evidence and outstanding gates
- FRA-01: [isolated runtime 47087622484](https://github.com/pkaateam/PkaaJobs/actions/runs/47087622484) on 3bd851686a3c01e468b8029098269e70e8984d36 passed real browser login/reload/logout for three roles at desktop/mobile window sizes, populated company verification, vacancy moderation, application submission and withdrawal, and guarded PDF cleanup. This is scoped local business acceptance, not complete browser business or production acceptance.
- FRA-02: the same runtime verified tampered JWT signature/subject/role rejection, ordinary-role admin RPC denial and positive admin control, and five revoked synthetic refresh tokens rejected after global logout. Hosted CAPTCHA, administrator MFA, password protection, approved privacy and retention rules, and production security verification remain open.
- FRA-03: [layout run 47088447084](https://github.com/pkaateam/PkaaJobs/actions/runs/47088447084) reached focus assertions at all three widths after vacancy header reflow correction. All three failed focus-indicator assertions; do not claim layout acceptance. Focus fixture diagnostics were improved in 5a672904ea8b3722fb87fad28f21f8129cc017ba; retest required.
- FRA-04: master requirements mapped; formal MDM compliance, incomplete features, and release scope verification remain open.
- FRA-05: isolated runtime now runs on every development-branch push (da072d990252733f6293ad226fcdfbb14ab589a9), alongside authentication and exact-layout workflows. All three must pass for the same final source revision; hosted acceptance and deployment/rollback evidence are additionally required. No production change or merge has occurred.


## Business administration and exact-CI checkpoint — 3 December 2026

Exact development revision [95a7347](https://github.com/pkaateam/PkaaJobs/commit/95a73478ffdcd5ac4d6bdc2c6fd2794eeceb7c8d) passed [authentication/security regression 47113086033](https://github.com/pkaateam/PkaaJobs/actions/runs/47113086033), [isolated runtime 47113085958](https://github.com/pkaateam/PkaaJobs/actions/runs/47113085958) and [exact layout acceptance 47113085903](https://github.com/pkaateam/PkaaJobs/actions/runs/47113085903). All three refer to the same source revision. Authentication job evidence includes successful business admin client/controller/view, client-router integration, financial review/persistence, service directory and audit checks; the private business administration proposal check also passed in disposable PostgreSQL. The composed dashboard test drives bootstrap, DOM fixture, real client and router with simulated database query responses. This is not a live financial dashboard or bank reconciliation acceptance.

| Remaining release dependency | Disposition |
| --- | --- |
| FRA-01 Business and revenue | Verify trusted hosted route configuration, complete authorized financial evidence source, approved pricing, real admin directory/overview/CSV and denial cases, and browser lifecycle. Production checkout, settlement and activation remain unapproved. |
| FRA-02 Security/privacy | Verify hosted controls, MFA, CAPTCHA, recovery, retention, privacy/terms and request procedures. Do not interpret isolated Auth/Storage success as hosted certification. |
| FRA-03 UI and accessibility | Prior layout failure is superseded for this exact revision; real local role/viewport smoke passed. Independent translation, keyboard/assistive technology, device and representative performance review remain open. |
| FRA-04 Master governance | Formal approved MDM baseline and milestone completion/exception decisions remain open. |
| FRA-05 Release candidate | All three CI workflows passed for the evidence SHA; final candidate not frozen. Recheck exact final SHA, deployment configuration, backup/rollback and approval before promotion. |

The existing index.html business bootstrap is wired to account/locale lifecycle but `businessAdministrationReleased=false` is intentional. Do not enable until hosted server credentials, least-privilege database connectivity, verified evidence and authenticated browser acceptance are established. No hosted migrations or production activation performed. No additional infrastructure spend approved. No public beta required; single official V1.0 remains conditional on release gates.


## UI-01–UI-10 interface acceptance checkpoint — 3 December 2026

The interface development branch contains the shared design system, public search and discovery controls, candidate/employer/administrator presentation, Telegram server proposals and offline preview, local search and recommendation tools, and accessibility improvements. The following dispositions describe scoped evidence, not completion or authorization to release.

Verified historical revision [5682cd4](https://github.com/pkaateam/PkaaJobs/commit/5682cd465266c2e8645e9baf4af5515b116e65a1) passed [authentication 47115430583](https://github.com/pkaateam/PkaaJobs/actions/runs/47115430583), [isolated runtime 47115420892](https://github.com/pkaateam/PkaaJobs/actions/runs/47115420892) and [exact layout 47115430519](https://github.com/pkaateam/PkaaJobs/actions/runs/47115430519). Later commits require fresh exact-revision CI.

| Interface scope | Acceptance disposition |
| --- | --- |
| UI-01 / UI-02 | Shared styling and public discovery implemented; guest layout and local search checks passed on historical revision. Actual published search quality, production data and user journeys still require review. |
| UI-03 / UI-04 / UI-05 | Authenticated role/viewport smoke passed historically; local populated HTTP/Storage business evidence is distinct from full browser business workflows. New workspace navigation assertions in [7160197](https://github.com/pkaateam/PkaaJobs/commit/71601978eb93a8e3ba7bb484081d9aa47915265e) require fresh CI. |
| UI-06 / UI-07 | Telegram proposals and offline preview are inactive. Synthetic tests do not establish live webhook, Mini App identity, durable replay protection, account linking, alert delivery or deployed public vacancy integration. |
| UI-08 | Local deterministic search/matching and explanations; not connected generative AI. Representative multilingual relevance, privacy review and end-to-end result quality remain open. |
| UI-09 | Three-locale desktop/mobile guest checks and authenticated role/viewport smoke; newer keyboard bypass assertions require exact CI. Screen-reader, contrast, actual device and native-language review remain open. |
| UI-10 | Integration acceptance in progress. Final release candidate not frozen; hosted security, production configuration, approved privacy/terms/retention, rollback and founder release decision remain outstanding. |

No public beta or deployment is authorized by this checkpoint. No activation of business administration, Telegram, payment or protected account access controls. No claim of formal MDM or accessibility certification. Single official V1.0 launch remains conditional on all mandatory gates.


## Three-account recruitment and communication checkpoint — 3 December 2026

Historical exact revision [1a626e1](https://github.com/pkaateam/PkaaJobs/commit/1a626e1768492c9f86e1922f97e7a1bd69ee3a71) passed [authentication regression 47142878855](https://github.com/pkaateam/PkaaJobs/actions/runs/47142878855), [isolated runtime 47142858149](https://github.com/pkaateam/PkaaJobs/actions/runs/47142858149) and [exact layout 47142878891](https://github.com/pkaateam/PkaaJobs/actions/runs/47142878891). Run logs confirm six authenticated role/viewport scenarios, company rejection and resubmission, identity protection, private CV submission and duplicate denial, participant messaging, block/unblock and scoped report moderation, withdrawal read-only messaging, opt-in notification delivery within the isolated database and opted-out suppression, hiring/rejection history and analytics, vacancy closure/renewal and audit, guarded cleanup, and disposable database backup/restore including RLS denial. These supersede the earlier messaging failure as historical evidence only.

- FRA-01: populated isolated HTTP/Storage recruitment and review-only communication passed; complete populated browser journeys, hosted migrations and delivery configuration remain open. No email or push delivery is certified.
- FRA-02: local role isolation, token tampering denial, refresh token revocation, message privacy, notification ownership and scoped moderation passed. Hosted security and approved privacy, retention and incident procedures remain open.
- FRA-03: six local authenticated browser scenarios and exact layout passed for this SHA; comprehensive accessibility, representative load and language review remain open.
- FRA-05: all three workflows passed for this historical SHA, not the moving branch head. Freeze a final release candidate and rerun mandatory checks against exactly that revision before founder approval. Do not authorize production deployment, protected control activation or hosted SQL based on this checkpoint.

Production unchanged; no additional infrastructure spend. No final release certification.


## Exact-revision integrated technical acceptance checkpoint — 4 December 2026 (Cambodia)

Evidence revision: [ac00f5b](https://github.com/pkaateam/PkaaJobs/commit/ac00f5bfed65eb07f0e357f0e51c70699042e214). All three push workflows completed successfully for this exact revision:

- [Authentication verification](https://github.com/pkaateam/PkaaJobs/actions/runs/47226847606).
- [Exact layout acceptance](https://github.com/pkaateam/PkaaJobs/actions/runs/47226847745).
- [Isolated Supabase runtime smoke](https://github.com/pkaateam/PkaaJobs/actions/runs/47226847695), job 144683281328: real local schema compilation/fingerprints, RLS inventory, synthetic accounts/browser acceptance, disposable backup/restore and stack teardown all succeeded.

Runtime evidence now includes six authenticated administrator/candidate/employer desktop and mobile scenarios; company rejection, resubmission and protected identity; draft vacancy privacy, rejection, correction, stale moderation denial and public publication; bookmarks; private CV bytes and duplicate application denial; participant history, employer analytics and terminal outcomes; vacancy closure, expiry, renewal and atomic company revocation; private audit evidence and independent fixture document cleanup. Review-only messaging, notification triggers and participant/privacy checks passed in the disposable stack, not in a deployed communication service. Bounded local concurrent reads (100 requests, five workers) completed without mismatches; not a hosted capacity benchmark.

Disposition: FRA-01 remains PARTIAL: expanded local recruitment acceptance passed, populated browser business journeys and external/hosted integrations remain outstanding. FRA-02 remains OPEN: hosted security, privacy, retention and legal approvals remain outstanding. FRA-03 remains PARTIAL: authenticated smoke and bounded local performance evidence improved, not full accessibility, device, translation or representative hosted load acceptance. FRA-04 remains PARTIAL pending approved MDM baseline and milestone signoff. FRA-05 remains OPEN: this is a verified technical checkpoint, not a frozen final release candidate; any later commit requires fresh exact-revision CI, review of changes relative to main, hosted configuration and rollback readiness, and explicit founder release authorization. Disposable restore success is not a hosted recovery certification.

No protected controls activated, production writes, merge to main, deployment, new infrastructure expenditure or release gate waiver authorized by this checkpoint.

## Three-account communication and notification acceptance checkpoint — 4 December 2026

Evidence revision: [b059c52](https://github.com/pkaateam/PkaaJobs/commit/b059c52556f1437e50f7435801acb9de63e3d46e).

- [Authentication verification](https://github.com/pkaateam/PkaaJobs/actions/runs/47319805195): all three jobs passed, including administrator role controls, participant inbox authorization, shared notification preference and read confirmation, localized views, main application closed-gate checks, communication router/store composition, participant safety controls and exact release evidence self-test.
- [Isolated runtime](https://github.com/pkaateam/PkaaJobs/actions/runs/47319793490): schema compilation and fingerprints, RLS inventory, synthetic account/browser acceptance and disposable backup/restore succeeded.
- [Exact layout acceptance](https://github.com/pkaateam/PkaaJobs/actions/runs/47319805202): completed successfully.

The communication adapter syntax and role-management fixture failures on 536de4c are superseded by this passing historical revision. Synthetic client/router/store tests and disposable database tests are distinct from authenticated hosted acceptance. Integrated communication, inbox and shared notification release gates remain closed; no live delivery or payment activation is certified. FRA-01/02/03/04/05 retain their existing dispositions pending populated browser journeys, hosted configuration and security, privacy/legal/MDM approvals, recovery evidence and final founder authorization. This documentation commit requires fresh exact-revision CI; no deployment, merge, hosted migrations or protected control activation.

## Shared Notification Center populated browser checkpoint — 4 December 2026

Historical evidence revision: [0511008](https://github.com/pkaateam/PkaaJobs/commit/0511008bc6629a726abf5a32f2fe09fb04c9f166).

- [Isolated Supabase runtime smoke, 47336933577](https://github.com/pkaateam/PkaaJobs/actions/runs/47336933577), runtime job 145054594111: passed six authenticated desktop/mobile browser scenarios (administrator, candidate, employer at 1440x900 and 390x844). The candidate and employer mobile runs used three disposable notification records per account, verified exact rendered titles, single-read, cancelled and explicitly confirmed visible bulk-read, unread filtering, header count synchronization, and persisted read timestamps. Both populated fixture read-state checks passed. Desktop retained empty-inbox baselines. Candidate/employer preferences were loaded, changed, reloaded and restored; locale and logout cleanup assertions passed. Administrator shared-inbox role denial passed. Real isolated REST privacy, immutable content, opt-out and notification trigger assertions also passed.
- [Exact layout acceptance, 47336933682](https://github.com/pkaateam/PkaaJobs/actions/runs/47336933682): passed.
- [Authentication verification, 47336933789](https://github.com/pkaateam/PkaaJobs/actions/runs/47336933789): failed overall. Shared inbox/client/view/dashboard/main-application tests passed, as did the isolated account and Foundation database jobs. Exact release candidate evidence self-test rejected the newly added Foundation communication multi-connection step missing from its expected inventory. This is not an all-green checkpoint. The subsequent revision 27e38c054c4749909c691c3b2e4a7eabe1b7d34e includes that required step in the strict inventory; fresh CI is necessary.

Disposition: notification-specific isolated browser and REST acceptance passed at the cited historical revision. Shared Notification Center release gate remains false in repository source; only the disposable in-memory browser fixture enabled it. These results do not certify hosted delivery, real-user account switching, external email/push, comprehensive accessibility, or a frozen release candidate. FRA dispositions and founder approval requirements remain unchanged. No production deployment, main merge, hosted SQL, protected account-control activation or additional infrastructure spend authorized.

## Populated account and communication concurrency checkpoint — 4 December 2026

Exact historical evidence revision: [285b9f9](https://github.com/pkaateam/PkaaJobs/commit/285b9f95c1c55078200ccc08c6bbeca2f6e4ab87).

- [Authentication verification](https://github.com/pkaateam/PkaaJobs/actions/runs/47338029918): all three jobs passed, explicitly including Foundation multi-connection communication security acceptance and the strict release evidence self-test. This supersedes the missing-inventory failure at 0511008.
- [Isolated Supabase runtime](https://github.com/pkaateam/PkaaJobs/actions/runs/47338019779): passed.
- [Exact layout acceptance](https://github.com/pkaateam/PkaaJobs/actions/runs/47338030143): passed.

This is evidence for the cited revision only. Populated notification browser evidence and dedicated communication database concurrency acceptance do not establish hosted messaging delivery or complete populated recruitment browser acceptance. FRA dispositions remain unchanged; a frozen final candidate, hosted security and recovery evidence, privacy/legal and MDM approvals and founder release authorization are still required. No production changes, merge, deployment, protected controls or release gate activation. Fresh exact-revision CI is required for subsequent changes.

## Employer company browser acceptance checkpoint — 4 December 2026

Historical exact revision: [216d043](https://github.com/pkaateam/PkaaJobs/commit/216d043df9c55b4bae0e611f5458002e11a52513).

- [Authentication verification](https://github.com/pkaateam/PkaaJobs/actions/runs/47338815603) and [exact layout acceptance](https://github.com/pkaateam/PkaaJobs/actions/runs/47338815573): passed.
- [Isolated runtime](https://github.com/pkaateam/PkaaJobs/actions/runs/47338807298), job 145060976714: all six authenticated desktop/mobile scenarios passed. Employer mobile browser created and edited a synthetic company; a separate disposable fixture verifier confirmed its owner, exact name and edited fields. Scoped cleanup, real local recruitment HTTP/Storage acceptance and backup/restore passed. This supersedes the previous fixture deletion failure at e3770fb.
- Next evidence gap: populated browser company verification, administrator decision, vacancy lifecycle and candidate application journey. Local HTTP/Storage success is not complete browser or hosted acceptance.

FRA dispositions and all release authorization requirements remain unchanged. No production deployment, hosted SQL, merge, protected controls, external delivery or additional infrastructure spend. A subsequent revision requires fresh exact-revision verification.


## Infrastructure and recovery technical acceptance checkpoint — 4 December 2026

Historical exact evidence revision: [7131fe1](https://github.com/pkaateam/PkaaJobs/commit/7131fe12a373c565efc1d18d9227a3ddb417ef8e). All three push workflows completed successfully: [authentication 47380670223](https://github.com/pkaateam/PkaaJobs/actions/runs/47380670223), [exact layout 47380670129](https://github.com/pkaateam/PkaaJobs/actions/runs/47380670129) and [isolated runtime 47380670179](https://github.com/pkaateam/PkaaJobs/actions/runs/47380670179), runtime job 145207594990. Schema fingerprints, synthetic account/browser acceptance and disposable backup/restore steps succeeded. The earlier restricted communication read-marker failure is superseded on this revision by real provider read-marker replay, own-message and foreign-marker denial and unread-count/history preservation checks.

| Isolated infrastructure observation | Evidence |
| --- | --- |
| Public vacancy listing planner | jobs_published_order_idx and companies_owner_id_idx selected |
| Vacancy and application point reads | jobs_pkey and applications_pkey selected |
| Six populated recruitment relations | 90,112 table bytes + 393,216 index bytes = 483,328 total bytes |
| Local HTTP read load | 100 requests, five workers; public/candidate/employer/foreign-denial p95 10/9/8/13 ms; respective maxima 36/43/46/43 ms; decoded payload maxima 67/68/68/2 bytes |
| Disposable database recovery | 6,056-byte synthetic archive; coarse dump, restore and verification/cleanup durations each reported 0 whole seconds; backup/restore acceptance step passed |

Planner observations are privileged local estimates, not actual RLS query execution plans. Physical sizes exclude other relations, WAL, hosted backups and file contents. Local HTTP results are synthetic smoke evidence, not a production SLA or scale benchmark. Zero whole seconds indicates timer resolution, not instantaneous recovery. The local restore drill does not certify hosted recovery or establish RTO/RPO.

### Remaining infrastructure release gates

- Freeze the exact final candidate and review its diff against main; rerun all mandatory CI for that exact revision. This checkpoint does not freeze the moving branch.
- Obtain an explicitly authorized hosted preview origin and independently trusted package manifest; record combined hosted asset integrity, private-path denial and security-header evidence. No hosted checks were performed for this checkpoint.
- Establish hosted authentication, privacy/retention, approved MDM and real role-based acceptance; do not activate protected controls based on isolated results.
- Verify hosted backup and recovery compatibility, including storage and application/database coordination, representative capacity, and recovery objectives. Do not infer production recovery from the disposable drill.
- Obtain explicit founder release authorization after all mandatory gates pass. No production writes, deployment, main merge, additional infrastructure spend or release gate waiver.

FRA dispositions remain unchanged. This documentation update itself requires fresh exact-revision CI.


## Release candidate change inventory against main — 4 December 2026

Inspected development revision [84cbf49](https://github.com/pkaateam/PkaaJobs/commit/84cbf4961efe96be42facb0d953f18ac35a45ff9) against main [40964a2](https://github.com/pkaateam/PkaaJobs/commit/40964a2e3626989644cb0fca312ddcf05b173553). Main is the merge base; development was 1,646 commits ahead and zero behind. GitHub comparison returned only 300 file records; both recursive Git trees reported non-truncated results. Comparing path, blob identity and mode across the two trees yielded 399 changed paths (397 additions, 2 modifications, no removals), 400 total files in development versus 3 in main. No changed symlink or submodule entries were observed.

| Scope | Added | Modified | Release review focus |
| --- | ---: | ---: | --- |
| Root | 4 | 2 | Public HTML, icons, manifest, host configuration |
| .github | 4 | 0 | CI triggers, job permissions, required acceptance |
| client | 45 | 0 | Inactive proposals, role/locale lifecycle |
| database | 27 | 0 | Review SQL and reference artifacts; never auto-replay |
| docs | 13 | 0 | Approval evidence, privacy, governance |
| previews | 3 | 0 | Internal previews must not publish |
| scripts | 4 | 0 | Restricted packaging, verification and health checks |
| server | 129 | 0 | Private proposals, privileged access and integration |
| tests | 168 | 0 | Synthetic fixtures and acceptance; never publish |

Static scope observation: the five-file preview allowlist remains index.html, manifest.webmanifest, apple-touch-icon.png, pkaajobs-app-icon.svg and pkaajobs-maskable-icon.svg. The _headers configuration is separately maintained and requires host-specific application and verification; source presence does not prove deployed enforcement. All 26 conventionally declared const *Released booleans were false and listed in the packaging protection inventory at the inspected revision. No enforcing CSP or HSTS claim; noindex remains intentionally present. This is a tree-level change inventory and limited source inspection, not a line-by-line code/security audit or proof of artifact safety.

CI for the inspected revision was queued/in progress when checked (authentication 47381491459, exact layout 47381491343, runtime 47381491350). Do not treat earlier passing revisions as acceptance for this revision. No branch freeze, tag, merge, deployment, hosted SQL, protected release activation or spend performed.

Release actions: reconcile the full inventory against approved scope and MDM; complete review of public bundle, private module exposure, database change approval, secret scanning, hosted configuration and remaining acceptance gates. Freeze only after an exact final revision is chosen, mandatory CI passes and scope is agreed. Recompute this comparison if either base or candidate changes. Founder authorization and all FRA gates remain mandatory. Documentation changes also require fresh exact-revision CI.


## Revision-bound package and hosting configuration checkpoint — 5 December 2026 (Cambodia)

Exact historical candidate [5f83f07](https://github.com/pkaateam/PkaaJobs/commit/5f83f077dd2dc1ef178f83836cb9d82cf673eb77) passed [authentication 47394984871](https://github.com/pkaateam/PkaaJobs/actions/runs/47394984871), [exact layout 47394985101](https://github.com/pkaateam/PkaaJobs/actions/runs/47394985101), and [isolated runtime 47394984751](https://github.com/pkaateam/PkaaJobs/actions/runs/47394984751). Authentication job [145258014864](https://github.com/pkaateam/PkaaJobs/actions/runs/47394984871/job/145258014864) passed restricted preview package checks, exact release evidence self-test, hosted preview verifier self-test and hosted boundary self-test. Its emitted revision-bound manifest and independent committed-byte verification agree on the revision, five public assets and separate host configuration. The package was temporary; no deployment artifact was published.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| index.html | 910207 | f607235da673404c8a728524522030ab9f9c980aa25fc70fc38ab466f95fe253 |
| manifest.webmanifest | 667 | 9e2f1cab80d74e31d01179eb8beed2deac14da8d21aa3d4d50c541e29c6684a9 |
| apple-touch-icon.png | 97453 | 98d206828891993e02f5ce13efb45453dd29ccc774649eefd92cba30004f2eef |
| pkaajobs-app-icon.svg | 14037 | aba8aa6c6956b8923444942791154ce186636c2f92a446908b54dfa353870f6b |
| pkaajobs-maskable-icon.svg | 14031 | 8c54d17ff31a41843160bbc3604aa2b7d87cda422e72ac4a820c0900043533f9 |
| _headers (separate, not a public asset) | 565 | 9ddd570281727c94e3ad3b0a22910af10bef0a32ffbdf79e39b37edb1ff4fea0 |

Public bytes: 1,036,395 raw, 322,852 gzip, 280,496 Brotli (offline compression estimates; not hosted transfer). HTML: 910,207 raw and 258,016 gzip bytes. All three proposed budgets were met; 180x180 Apple touch icon matches the proposed dimensions. Independent verification reported five files, reviewedBaselinePassed=true, hostedEnforcementVerified=false, productionApproved=false. These are scoped observations, not a production SLA, signed attestation or release authorization.

For subsequent authorized hosted acceptance, regenerate the restricted package from the chosen exact checkout with `node scripts/package-preview.mjs --output-revision <full-sha> <new-directory-outside-checkout>` and preserve its manifest independently of the hosting origin. Verify it with `--verify-revision <full-sha> <directory> <trusted-manifest>`. Review the separately committed _headers configuration; do not serve it as an ordinary public asset. Run `node scripts/verify-hosted-preview.mjs --health <authorized-https-origin> <trusted-manifest>` only after the candidate has been made available under explicit authorization. No hosted probe or deployment performed for this checkpoint. An approved hosting configuration, provider authentication and real role-based acceptance, recovery evidence, privacy/legal and MDM approval and founder release authorization remain mandatory. Do not infer current head acceptance or a frozen release candidate from this historical result. This documentation commit requires fresh exact-revision CI.

## Founder historical intelligence acceptance checkpoint — 5 December 2026

- **Disposition: implemented in development, acceptance OPEN.** Historical quotation reporting, equal-duration comparison, aggregate CSV export and deterministic decision support are gated. Telegram historical commands use a trusted configured founder identity and an independently verified live administrator session. No hosted credentials, live bot delivery, payments, revenue inference or automatic business actions are authorized by this checkpoint.
- Security and cross-channel parity changes: [48f9581](https://github.com/pkaateam/PkaaJobs/commit/48f9581e6480924d88fdc2653826218e870b3a57), with synthetic records, identical report projection and session-denial assertions. At inspection on 5 December, exact-revision [authentication verification](https://github.com/pkaateam/PkaaJobs/actions/runs/47474198669) and [layout acceptance](https://github.com/pkaateam/PkaaJobs/actions/runs/47474198938) were cancelled; [isolated runtime](https://github.com/pkaateam/PkaaJobs/actions/runs/47474198692) was queued. Cancellation is not evidence of passing or failing the tests.
- [f1f7a06](https://github.com/pkaateam/PkaaJobs/commit/f1f7a06c6973ea032397527aefb9a9298f504046) adds offline desktop/mobile browser smoke assertions for closed historical controls across guest, candidate, employer, administrator, unverified and dual-role fixtures; localized labels, date controls, live regions and no displayed evidence. Exact execution is not yet verified. This is not authenticated live browser or assistive-technology certification.
- **Remaining acceptance:** freeze a single release candidate for the required workflow runs; confirm the same SHA passes all mandatory checks; verify least-privilege database connection, live-session denial, same-source report parity against an isolated real database, authenticated responsive browser reporting, localization review, private export behavior and founder-only Telegram routing in an isolated environment. No production merge, deployment or release gate activation. MDM baseline approval remains outstanding.
