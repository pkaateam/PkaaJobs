# RC-05 — Privacy and data protection acceptance
Date: 5 December 2026. Status: DRAFT internal control register, not a privacy notice or legal approval.
Evidence baseline: 700c1f00d7fdecfd3d9765426043e4bff0506149.
All three CI runs on that baseline passed: authentication 47473920515, layout 47473920810, isolated runtime 47473920574. These are isolated/synthetic tests, not hosted acceptance.
This workstream is separate from the tested candidate. No deletion, release flag, migration, production deployment or paid service is authorized.

## Data lifecycle decisions
Each retention duration, legal basis, exception and operational owner must be documented and approved before automated retention or erasure is enabled. No duration is assumed approved.

| Data class | Proposed access boundary | Retention trigger for review | Required acceptance |
| --- | --- | --- | --- |
| Auth identity and sessions | Account holder, restricted provider administration | Account closure, session expiry | Hosted recovery, logout/revocation, MFA, password and CAPTCHA controls |
| Candidate profile and saved jobs | Account holder | Closure or explicit request | Owner-only read/update/export; minimize fields; no foreign-account disclosure |
| CV, certificates and applications | Owner and explicitly authorized recruitment participants | Withdrawal, vacancy closure, account closure | Real private object access, revocation and byte-level deletion drill in disposable environment; separate lawful retention decisions |
| Company verification documents | Authorized company representative and reviewer | Review outcome or appeal completion | Private storage, no anonymous or cross-company access, restricted reviewer access |
| Public vacancy and company assets | Public only after authorized publication | Expiry, withdrawal or source rights revocation | Source rights and documented publication authorization; removal and cache expiry |
| Messages and notifications | Authorized participants | Thread closure, request or account closure | Participant isolation, opt-out, restricted export and delivery verification |
| Audit, incident and financial records | Least-privilege authorized reviewer | Defined retention period or hold release | Minimized records, restricted exports, approved retention/hold exceptions |
| Backups and derived records | Restricted recovery operators | Backup expiry or approved hold release | Recovery/expiry policy; deletion reconciliation on restore; no live data used solely for testing |

## Request acceptance protocol
1. Establish identity using an approved secure channel; do not request unnecessary identity documents.
2. Record minimized request ID, scope and state. Check actor and active session on every operation.
3. Resolve dependencies from the actual hosted schema and storage inventory; the offline inventory of 25 relations is not proof of completeness. Review restrictive Auth references (companies, jobs, sponsor payments), indirect relations, object bytes, exports, caches, notifications, logs and backups.
4. Prepare a read-only dry-run manifest and review ownership, third-party rights, approved retention and legal holds. Fail closed on unknown dependencies or inconsistent state.
5. Require documented authorization and independently reviewed recovery plan before any separately approved destructive operation. Current review-only endpoints must not perform deletion.
6. Verify exact targeted records and objects, preserve unrelated accounts, record minimal audit evidence and respond securely. Record retained exceptions and backup expiry implications. Do not copy CV or credential contents into the register.

## Acceptance evidence register
| Gate | Existing baseline | Remaining evidence |
| --- | --- | --- |
| P-01 Owner isolation | Isolated/synthetic acceptance | Hosted deployment identity and authorized non-destructive tests |
| P-02 Private file protection | Isolated real CV transfer and denial | Hosted private buckets and access policies |
| P-03 Privacy request workflow | Composed router test: owner intake, foreign denial, administrator authorization, audit rollback, replay, status, no deletion | Hosted authorized review-only workflow |
| P-04 Erasure dependency inventory | Offline reference: 25 relations, restrictive foreign keys, manual review | Current schema/storage reconciliation, independently verified dry run and approved retention |
| P-05 Retention and holds | Proposed controls only | Approved schedule, exceptions, responsible operator and evidence |
| P-06 Transparency | Not verified | Approved privacy notice, terms, contact, lawful collection, provider/subprocessor and cross-border disclosures, publication and version evidence |
| P-07 Recovery | Disposable backup/restore passed | Authorized hosted recovery exercise and retention reconciliation |
| P-08 Incident handling | Not certified | Approved response procedure and incident tabletop exercise |

## Release decision
OPEN. Do not assert regulatory compliance or enable erasure, paid upgrades or protected feature flags. Obtain qualified jurisdiction-specific review and founder decisions on retention, policies and exceptions. Confirm actual hosted origin and revision before hosted testing. Keep evidence free of personal data, access tokens and secrets. Any integration of this document into the release candidate requires fresh exact-revision verification under branch governance.
