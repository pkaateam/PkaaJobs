# ADM-R06-H02-FINAL — Integrated advisory privacy, security and human oversight

Workspace: PK-AI-07 / PK-AI-10, proposed framework references. Review date: 2026-12-08.
Scope: administrator advisory only; branch develop/adm-r06-ai-advisor. No release authorization.

## Evidence baseline
Verified commit 6a3a17e3b4a8d71cdafeddc91ab0b52867dda9a1.
Workflow https://github.com/pkaateam/PkaaJobs/actions/runs/47894590758 completed successfully.
Advisor job 146893592060 (11 test files); PostgreSQL job 146893591078 (disposable PostgreSQL 16).
Comparison with pre-H commit 84efd0818b5bddda45d5447d54a703efd40c8671 showed nine changed paths: index.html, scoped advisor workflow, two database review files and five scoped tests. No Founder Bot file changed in that comparison. This is source isolation evidence, not a Founder Bot runtime acceptance result.

## Master requirements reconciliation
References: PK-JOBS-MASTER-001 V1.3 Founder Review Draft, 30 November 2026; PK-FWK-001 V1.0 proposed framework, 1 December 2026. Their approval status is not inferred. The separate authoritative MDM register was not recovered; full MDM certification remains open.

| Requirement | Evidence | Classification |
|---|---|---|
| Master 1.2–1.5, 20–21: Founder authority, traceable change and accurate scope | this record, revision-linked CI, literal disabled release gate | implemented and tested for scoped development; production decision pending |
| Master 3.2–3.4, 12.5–12.7: secure admin and audit | private SQL helpers require auth.uid, admin and access gate; restricted RPC, RLS, direct access denial | implemented and tested with synthetic authorization helpers; actual hosted roles and sessions unverified |
| Master 2.3, 21: private candidate data | minimal fixed metadata, aggregate-only report, no CVs or advice content, invalid response rejection | implemented and tested in isolation |
| Framework 1, 4: human control | rule-based recommendations, explicit optional acknowledgment, no decision authority, independent review caveat | implemented and tested in scope; no claim of completed human review |
| Master 13–14: localization and accessibility | three-language strings, native button, status role, VM fixtures | partially implemented and tested; real browser, Khmer and Chinese script review, keyboard/mobile checks open |
| Master 16.4–16.5: backup and recovery | rollback fixture and proposed privacy governance | partially implemented; backup retention, isolated restore and account erasure policy open |
| Master 17, 20: evidence-based QA and release | Node regression and PostgreSQL runtime both passed at baseline | scoped development verified; hosted authentication, security and release acceptance open |
| Master 3.5, 15.5; framework 4: free-first and independent operation | existing CI only; no new provider, secret, bot or paid service | no added infrastructure purchased; future CI quota and operational costs to monitor |

## Change and impact
Advisory metadata is scoped to administrator acknowledgment, not decisions. Affects four advisory areas and the aggregate overview. SQL is review-only and rolls back; existing decision audit is untouched. Proposed 30-day retention and 500-row owner-only purge require a separate Founder decision; no cleanup schedule. No activation or changes to main, hosting or Founder Bot. Rollback reference is the pre-H commit above; any future reversal must be scoped and reviewed, not a branch reset.

## Release blockers (mandatory)
1. Recover and reconcile authoritative MDM register and recorded approvals.
2. Approve retention, erasure, exceptions, backup and purge operator policy.
3. Review actual hosted role grants, schema, session and access-gate contract in a non-production environment; run real authenticated allow/deny and stale-session cases.
4. Run browser runtime acceptance and multilingual/mobile/accessibility checks.
5. Verify isolated backup restoration and deletion limitations; review migration and rollback plan.
6. Record explicit Founder release authorization and final exact-revision acceptance. Until then recording, reporting and purge remain inactive in production.

Disposition: prior scoped acceptance verified. This final reconciliation is a development record, not a certification of production, complete MDM compliance or legal compliance. New final regression CI must pass on its exact revision before scoped closure.

## ADM-R06-I03/I04-E — Founder-approved baseline reconciliation (2026-12-12)

The preceding H02 record is historical, not the current acceptance disposition. Founder approved the replacement scoped baseline in the development conversation on 12 December 2026. The original I03 revision remains historically unaccepted; later evidence is not a retroactive pass.

```json
{
  "historicalRevision": "1446830dd4db37ca1f0872979a531b23dc808eca",
  "historicalStatus": "unaccepted",
  "acceptedRevision": "139007d55fa74c0c6a110640fadc066f099cf3e6",
  "workflowId": 443736819,
  "runId": 48699639257,
  "jobs": {
    "advisor": 149695685940,
    "postgres": 149695686825,
    "localAuth": 149695685524
  },
  "scope": "local-development-only",
  "productionApproved": false,
  "hostedRecoveryApproved": false,
  "mdmCertified": false
}
```

Evidence: https://github.com/pkaateam/PkaaJobs/actions/runs/48699639257 . All three mandatory jobs passed at the accepted revision. Local authenticated Chromium (desktop, mobile and narrow mobile), PostgreSQL, local Auth, physical archive restoration and exact synthetic cleanup passed as recorded in the I03-F03 review. Hosted roles and sessions, full keyboard and professional multilingual review, retention/erasure and backup operator policy, authoritative MDM certification and platform-wide release acceptance remain open. No release authorization. No hosted recovery authorization. Acknowledgment is not proof of human review. Production gate remains disabled; no new provider, paid infrastructure or Founder Bot changes. This historical evidence does not certify subsequent commits; each requires its own exact-revision CI.


## ADM-R06-I05-D20 — Scoped accessibility evidence consolidation

Accepted revision: `e8be1b3a0c68d3b1abe5c3a1829a6d7d9cea7bbe`. Exact-revision workflow 48972719589 completed successfully: advisor 150626998265 (72 tests passed), PostgreSQL 150626998008, integrated local Auth 150626998367. Integrated Chromium exercised English, Khmer and Chinese at 1440, 390 and 320 CSS pixels, including native keyboard operation, focus recovery, forced colors, text enlargement and spacing preference transitions. Physical archive restoration and exact synthetic cleanup passed. This is component-fixture evidence, not full-page accessibility certification, actual browser zoom testing, physical assistive technology testing or professional translation approval. Hosted compatibility, retention and erasure approval, authoritative MDM certification and platform release authorization remain open. No production activation is authorized. Subsequent revisions require their own CI.


## ADM-R06-I05-E12 — Scoped environment readiness consolidation

Accepted revision `2cacc9744ea85b68615867f54815a675dd5ff0cb`, workflow 48989621177, jobs 150680919337, 150680919697 and 150680919638: 82 regression tests passed, standalone PostgreSQL 16.16 (160016), integrated PostgreSQL 17.11 (170011), Node 22.23.5 and Supabase CLI 2.122.1. Local Auth, Chromium, physical archive restoration and exact synthetic cleanup passed. This is disposable local evidence only. Integrated image digest pinning and deliberate version mismatch execution remain unverified. Future version upgrades require renewed acceptance. Hosted compatibility, retention and erasure approval, hosted recovery, authoritative MDM certification and production authorization remain open. Subsequent revisions require their own CI.

## ADM-R06-I05-E13 — Disposable environment reproducibility gap review

E12 baseline: `558b829b0fe60e1f4653a26156135cc98e63a067`, workflow 48989953334 (83/83 regression tests; three mandatory jobs passed). The integrated PostgreSQL version guard previously ran after fixture creation. E13 adds a read-only exact 170011 preflight before fixture work, retains the later guard, and validates observed container image identity and available repository digests without treating them as a pin. Deliberate malformed and mismatched version inputs are exercised in pure regression tests; no alternate database image is launched. Integrated image digest pinning, physical mismatch execution, hosted compatibility, retention and erasure approval, hosted recovery, authoritative MDM certification and production authorization remain open. No new service, provider, production operation or Founder Bot change. Exact-revision CI is required.

## ADM-R06-I05-E14 — Accepted disposable image identity enforcement

E13 accepted revision `dff840755e8bbc50d47402e4d4c93f84d2c6de00`, workflow 48995688970, integrated job 150700205961 and 85/85 regression tests. E14 records its observed image ID and repository digest as separate fields and requires both to match before synthetic fixtures run. Pure regression cases reject changed IDs, missing digests and incorrect repositories. This is post-start identity enforcement, not immutable pull pinning; it cannot establish hosted compatibility. A physical mismatch run, integrated image selector pinning, retention and erasure approval, hosted recovery, authoritative MDM certification and production authorization remain outstanding. No new service, paid provider or Founder Bot changes. Exact-revision CI required.

## ADM-R06-I05-E15 — Disposable environment evidence validation

E14 accepted revision `cb035d60cfd83beca05462415f0f73f59c38fb66`, workflow 48996054929, jobs 150701398910, 150701398886, 150701398579: 86/86 tests and all three jobs passed. Observed integrated PostgreSQL 170011 image identity matched E13 evidence. E15 validates the historical evidence record schema, provenance field types, exact server version, repository namespace and explicit development-only flags before applying runtime image comparison; regression cases reject malformed or contradictory records. This validates record structure, not independent cryptographic provenance. No new infrastructure or Founder Bot changes. Immutable image pull pinning, physical mismatch execution, hosted compatibility and recovery, retention/erasure approval, authoritative MDM certification and production authorization remain open. Exact-revision CI required.

## ADM-R06-I05-E16 — Physical cross-environment version mismatch acceptance

E15 accepted revision `b96a5615d0a3f5be1f5b876ccabfc3373e964b85`, workflow 48996505975, jobs 150702869829, 150702869877, 150702869602: all three jobs and 87/87 regression tests passed. E16 reuses the existing standalone PostgreSQL service, passes its read-only measured 160016 version to the same integrated 170011 version guard, and requires rejection before standalone audit fixtures. Node 22.23.5 is now explicitly pinned and verified in the standalone job as well as the existing two Node jobs; historical count assertions are strengthened to three. No extra database, provider or hosted access. This tests a physical version observation, not replacement of the integrated container or immutable image pull pinning. Hosted compatibility/recovery, retention and erasure approval, authoritative MDM certification and production authorization remain outstanding. Exact-revision CI required.

## ADM-R06-I05-E17 — Integrated disposable environment continuity

E16 accepted revision `3ce8949bceeeb74f0f5655a955325a8d6d1a244e`, workflow 48997388415, jobs 150705734440, 150705734929 and 150705734872: all three jobs passed, 88/88 regression tests, measured standalone 160016 rejected by the integrated version guard, and physical archive restoration and exact synthetic cleanup passed. E17 rechecks the accepted integrated 170011 server version, image ID and normalized repository digests before physical archive recovery and after synthetic cleanup, comparing the observations with the initial preflight. Pure regression cases cover missing or changed evidence. These are discrete observations, not continuous attestation or immutable image pull pinning. No new services or hosted operations. Full integrated-container mismatch execution, hosted compatibility/recovery, retention and erasure approval, authoritative MDM certification and production authorization remain outstanding. Exact-revision CI required.

## ADM-R06-I05-E18 — Disposable archive tool compatibility

E17 accepted revision `9aef6e7f690c72be860724b365aa7b070e3b104d`, workflow 48998685546, jobs 150709914589, 150709914325 and 150709914602: 89/89 tests and all three mandatory jobs passed, including environment continuity before recovery and after cleanup. E18 measures pg_dump and pg_restore versions inside the existing disposable container before backup, requires both tools to match the accepted server major and one another, and records observed client patch versions without claiming independent client pinning. Pure regression tests reject missing, malformed and incompatible version observations. No new service, database, provider or hosted operation. Immutable image pull pinning, full integrated-container mismatch execution, hosted compatibility/recovery, retention and erasure approval, authoritative MDM certification and production authorization remain open. Exact-revision CI required.

## ADM-R06-I05-E19 — Exact accepted disposable archive tool versions

E18 accepted revision `46658edb78940ea7b16a820399f370ed7de5ca73`, workflow 48999753939, jobs 150713391451, 150713391185 and 150713391489: all three mandatory jobs passed, 90/90 regression tests, actual pg_dump and pg_restore 17.11, integrated server 170011, physical archive restoration and exact synthetic cleanup. E19 retains the E18 compatibility guard and additionally requires both observed client versions to match the historical accepted 17.11 evidence before backup. Pure regression cases reject patch drift and contradictory evidence records. This enforces measured client versions after startup; it does not independently pin client installation or immutable image pulls. No new service, provider, hosted operation or Founder Bot changes. Hosted compatibility/recovery, full integrated-container mismatch execution, retention and erasure approval, authoritative MDM certification and production authorization remain outstanding. Exact-revision CI required.

## ADM-R06-I05-E20 — Disposable archive integrity and tool continuity

E19 accepted revision `09db51afbef1df6356aa472808b51347ea88bd9d`, workflow 49001177075, jobs 150718037724, 150718037690 and 150718037361: all three jobs passed, 91/91 tests, exact pg_dump and pg_restore 17.11, physical restore, environment continuity and exact synthetic cleanup. E20 captures an in-memory SHA-256 and byte-length baseline for the bounded synthetic archive and compares it after malformed archive rejection, after valid restore and after synthetic cleanup. The same checkpoints remeasure archive tools and enforce E19 evidence. No archive contents or hashes are logged or persisted. Pure tests cover changed bytes, truncation, expansion and invalid inputs. This is discrete integrity verification, not a signed backup or hosted recovery authorization. No additional infrastructure, hosted operations or Founder Bot changes. Immutable image pull pinning, full integrated-container mismatch execution, hosted compatibility/recovery, retention and erasure approval, authoritative MDM certification and production authorization remain open. Exact-revision CI required.

## ADM-R06-I05-E21 — Disposable source schema continuity

E20 accepted revision `f59ad09163700b52abefbd01e893e67ce4414706`, workflow 49001570006, jobs 150719313846, 150719313891 and 150719313543: all three mandatory jobs passed, 92/92 regression tests, archive byte integrity and exact tool continuity at all three checkpoints, physical restoration and exact synthetic cleanup. E21 adds FORCE RLS state to the existing source/restored schema comparison, and explicitly verifies source schema continuity before backup, after malformed archive rejection, after successful restoration and after cleanup. Source observations are compared without logging schema contents. Pure tests cover schema drift and malformed observations. This verifies preservation of the observed FORCE RLS setting, not that it is enabled everywhere. No new infrastructure, hosted operation, production activation or Founder Bot changes. Immutable image pull pinning, hosted compatibility/recovery, retention and erasure approval, authoritative MDM certification and production authorization remain open. Exact-revision CI required.

## ADM-R06-I05-E22 — Disposable recovery column metadata continuity

E21 accepted revision `39daf344ac79d62e5d4c441f2d46309c94220e23`, workflow 49010464715, jobs 150748096438, 150748096517 and 150748096221: 93/93 regression tests and all three mandatory jobs passed, including all four source schema continuity checkpoints. E22 extends the existing read-only disposable recovery comparisons to ordered live column positions, names, types, nullability, identity, generated state and default expressions. It checks source observations at all four existing checkpoints and compares restored column metadata with the original. Synthetic regression coverage rejects changed or malformed observations. No schema definitions, hosted data, production migration, infrastructure or Founder Bot source changes. This verifies the listed metadata only, not complete database schema equivalence or hosted recovery authorization. Exact-revision CI required.

## ADM-R06-I05-E23 — Disposable archive buffer lifecycle cleanup

E22 accepted revision `44a70dcc669c42a3228f474c3dd27b5fbc5cd6c3`, workflow 49011690918, jobs 150752257848, 150752257599 and 150752257864: all three jobs passed, 94/94 regression tests, source column continuity at four checkpoints and restored column equivalence. E23 explicitly clears and checks the owned malformed archive copy in a finally block after its restore attempt, and the original archive in an enclosing finally block after integrity checks and synthetic cleanup or on failure. Regression cases cover independent copies, aliased views, repeated cleanup, invalid input and exceptional exit. This only clears the explicitly owned Node Buffer objects; it does not guarantee erasure of child process copies, allocator memory, swap, or hosted data. No additional infrastructure, hosted operations, schema changes, production activation or Founder Bot changes. Existing immutable image pull pinning, hosted compatibility/recovery, retention and erasure approval, authoritative MDM certification and production authorization gaps remain. Exact-revision CI required.

## ADM-R06-I05-E24 — Scoped local environment acceptance consolidation

E23 accepted revision `d1bacfa513e680d14885271fd1e3619cedc2e120`, workflow 49012603372, jobs 150755208003, 150755208228 and 150755208299: all three jobs passed, 95/95 regression tests, physical restoration, schema and column continuity, owned original and malformed archive buffer cleanup, privacy and exact synthetic cleanup. The exceptional buffer cleanup case is synthetic regression evidence, not a full physical failure injection. E24 adds a machine-readable historical local readiness record with exact job and environment facts, a strict validator and regression coverage of incomplete checks, contradictory versions and attempted release-gate changes. This record describes E23, not acceptance of E24 or cryptographic attestation. Prior evidence remains unchanged. Hosted compatibility and recovery, retention/erasure policy, backup erasure, authoritative MDM certification, immutable integrated image pull pinning, professional multilingual review and explicit Founder production authorization remain open. No new infrastructure, hosted operation, production activation or Founder Bot changes. Exact-revision CI required. After scoped acceptance, prioritize outstanding product requirements and authorized governance decisions instead of treating additional local checks as production approval.


## ADM-R06-I05-FINAL-R02-F01 — Scoped local closure

E24 exact-revision acceptance evidence (historical baseline, not acceptance of this new revision):

```json
{
  "revision": "38630cc3c224f0846d276720d9ba513c2f27818d",
  "runId": 49014017003,
  "jobs": {
    "advisor": 150759754446,
    "postgres": 150759754461,
    "localAuth": 150759754424
  },
  "regressionTests": 96,
  "scope": "disposable-local-only",
  "mdmCertification": "unverified",
  "productionApproved": false,
  "hostedRecoveryApproved": false,
  "retentionApproved": false
}
```

All three mandatory jobs passed. Local advisory, Auth/privacy, multilingual component Chromium, measured environment identity, physical archive recovery, schema and column continuity, owned buffer cleanup and exact synthetic cleanup are accepted within the disposable fixture scope. Historical manifests remain unchanged. Remaining requirements: immutable integrated image pull pinning; full integrated-container mismatch execution; full-page accessibility and professional multilingual review; hosted compatibility and recovery; retention, account erasure and backup erasure policy; external AI evaluation if separately approved; platform-wide release acceptance and explicit Founder production authorization. PK-JOBS-MASTER-001 V1.3 is a Founder Review Draft, not an approved authoritative MDM register. Authoritative MDM certification remains unverified. No production activation is authorized. No new infrastructure or Founder Bot changes. This closure revision requires its own exact-revision CI.
