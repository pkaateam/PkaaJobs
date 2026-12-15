# CAN-R06-FINAL — Integrated Candidate Release Acceptance and MDM reconciliation

Record: PK-JOBS-CAN-R06-FINAL | 8 December 2026 | Founder review record, not production authorization.

## Scope and verified baseline

- Candidate branch: develop/build-006-authentication.
- Accepted functional revision and rollback reference: `5245f39a415d2e2f53b4fb737f1c1e23641eda9a`.
- Pre-privacy accepted CAN-R06-O revision: `cfb1dbd8eb241234dad8f5a2974d3a5ab1536502`.
- Administrator baseline: `1446830dd4db37ca1f0872979a531b23dc808eca` on develop/adm-r06-ai-advisor; branch comparison returned identical. No claim of administrator CI acceptance.
- Exact candidate branch comparison returned identical to accepted functional revision before writing this record.
- Environment: disposable loopback Supabase, synthetic accounts and data, offline browser fixtures and isolated PostgreSQL. No production origin, real applicant records or hosted migration tested in this acceptance.
- Decision: scoped candidate development acceptance evidence complete for CAN-R06-P. Final evidence record requires its own exact-revision CI; public production release NOT AUTHORIZED.

## Exact functional-revision evidence

All three workflows completed successfully on the accepted functional revision, with five mandatory jobs passing.

| Workflow | Job | Conclusion |
|---|---|---|
| [Authentication 47910760407](https://github.com/pkaateam/PkaaJobs/actions/runs/47910760407) | 146947466776 auth-static | success |
| 47910760407 | 146947466902 account-access-isolated-db | success |
| 47910760407 | 146947466258 foundation-schema-isolated-db | success |
| [Exact layout 47910760340](https://github.com/pkaateam/PkaaJobs/actions/runs/47910760340) | 146947267816 layout | success |
| [Isolated runtime 47910759921](https://github.com/pkaateam/PkaaJobs/actions/runs/47910759921) | 146947265943 runtime | success |

## Candidate master requirements crosswalk

Reference: PK-JOBS-MASTER-001 V1.3 (30 November 2026, Founder Review Draft) and PK-FWK-001 V1.0 (1 December 2026, proposed framework). The authoritative approved MDM register and approved versions were not recovered from the available Library search. References below are draft requirements, not certified MDM compliance.

| Master reference | Verified evidence on functional revision | Boundary / open requirement |
|---|---|---|
| Part 5; Parts 3 and 12 — identity, role, session | Real candidate login, reload, logout and profile cleanup; invalid password denied; account access DB job; stale-session and role guards | Hosted Auth settings, permanent-origin recovery and production revocation configuration remain unverified |
| 6.6 — candidate profile and dashboard | Real browser profile cleanup; candidate dashboard counts and cross-account isolation; profile and role regression suite | Full profile field coverage and production visibility policy not certified |
| 6.7 — CV and documents | Real private CV Storage and populated CV application; static PDF validation, ownership and preview cleanup | Hosted bucket policy, retention, upload history and all document formats not certified |
| 6.8 — application management | Real populated company verification, vacancy approval, CV application, review, shortlist, interview and withdrawal; participant history and unrelated/forged history denial; tracker pagination, status validation and stale-response guards | Real hosted employer-to-candidate workflow and complete status taxonomy not certified |
| 6.9 — saved jobs | Account-isolated saved bookmark summary and synchronization regression tests | Cross-device hosted synchronization not independently accepted |
| 6.10 — Smart Job Alerts | Candidate recommendations and notification preferences covered in regression suite | Complete cloud alert CRUD, pause/resume, scheduling, delivery and history remain open; do not relabel browser-only prototypes |
| 6.14 — notifications | Real notification preference persistence, inbox ownership, opt-out, immutable content, read state and recipient reassignment denial; review-only event delivery | External live sender, Telegram activation and production delivery not authorized or certified |
| AI, privacy and human oversight; PK-AIG/PK-HITL/PK-DAT | Integrated AI recommendation, draft, consent, private CV submission and owner history journey (mocked transport); external translation consent revalidation and private text excluded from link; device privacy export and cleanup | No autonomous recruitment decision authority; no external AI processing or unrestricted data transfers certified; hosted retention/erasure processes remain open |
| Parts 12 and 17 — security and QA | Real participant authorization, RLS read/write denial with positive controls, candidate history cleanup on role loss/reset/delayed response/stale action/workspace replacement, notification privacy and isolated DB security | Same-account candidate role cleanup tested in VM, not an independently exercised production browser revocation scenario; live security acceptance and legal review remain open |
| Parts 13–14 — localization and interface | Guest layout, focus and motion at 1440, 390 and 320 in three locales; offline communication at same widths; real candidate browser at 390x844 | Not every authenticated page or Chinese script variant independently tested; full accessibility audit remains open |
| Part 16 — backup and recovery | Synthetic DB dump, corruption detection, restore, related data, policy, sequence, constraint and effective access checks; communication schema dump/restore | Production backup policy, recovery objectives and real restore drill remain open |
| Parts 15, 20–21; PK-FIN/PK-REL/PK-MDM | Existing CI infrastructure only; no new paid service, no deployment or main merge; exact evidence captured and scoped release distinguished | Full product requirements, production origin, recorded public launch approval, independent MDM register, costs and rollback drill remain release blockers |

## Privacy implementation trace

- `f48ead838b968d3cc87c15f94f5f762911d19c51`: candidate history snapshot cleanup, owner/generation and role revalidation.
- `e1fdc0a7547f0de223c2d3f35f8b0cc8901d5e30`: role loss, reset, pending response and workspace replacement regression.
- `b1648fd4efbc5b79d7bf735186650852203ac720`: regression binding isolation.
- `5245f39a415d2e2f53b4fb737f1c1e23641eda9a`: actual cleanup handler integrated into existing lifecycle fixture.

No production data, credentials, CV content or personal identifiers are included in this record.

## Final release gates and change control

1. Run all three existing workflows against the revision containing this record. Record exact SHA and job conclusions; no older revision substitutes for final CI.
2. Reconcile the authoritative approved MDM register and product requirements when available. Preserve the distinction between implemented, scoped tested, pending and publicly released. Founder is the sole approval authority.
3. Before public launch, independently verify permanent production origin, enabled feature list, actual production authentication/RLS/private storage, live privacy/legal/retention controls, complete candidate alerts and delivery as required, cross-role/full product acceptance, monitoring, backup/recovery and rollback evidence, budget, and explicit release approval.
4. Keep administrator branch and Founder Bot runtime isolated. No protected-control activation, deployment, main merge, production migration, paid infrastructure, security-gate bypass or automated candidate decision. This record does not authorize any of them.

Scope of this final change: documentation and evidence only. No change to application behavior, database, workflow security, or bot runtime. MDM reconciliation is partial because the approved register is unavailable. Public production readiness is not established.
