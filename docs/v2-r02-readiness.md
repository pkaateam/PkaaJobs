# V2-R02 — Cross-branch integration readiness (read-only stage)

16 Dec 2026 · development only. **Native Git conflict assessment completed locally; combined implementation and release acceptance remain blocked.**

This incremental work uses the V2-R01 accepted reconciliation revision as its parent and separately pins the existing INT-R03-A scoped-preparation revision, rather than redoing either register. No application, SQL, provider, runtime, deployment, or previously accepted regression file has been changed. The original master denominator remains 101 with 84 partial/scoped evidence rows, 17 not established, and 0 fully certified in V2-R01. This review does not move those counts.

## Exact evidence

See [pinned evidence](v2-r02-readiness.json) for each full revision, 22 push run IDs and 33 successful job records. Run head SHAs were checked independently against the selected commits. This includes 6/6 AI, 5/5 Auth, 6/6 UX-R58, 5/5 alerts, 2/2 admin navigation/recovery, 3/3 advisor, 2/2 dispute and 1/1 CV contract jobs plus R01, INT-R03-A and newer homepage checks. These are separate scoped revisions. No exact push run was returned for Build 007 at 538b950f; do not mark it failed or passed.

The accepted UX-R58 revision 0cf4049c remains on develop/ux-r20-final-acceptance. The separate homepage revision 0f957628 is its four-commit descendant and passed one offline homepage job, not the six mandatory UX-R58 gates at that newer revision. Keep both pins, not a substituted acceptance baseline.

## Actual merge simulations

The checker obtains merge bases and full Git trees, classifies overlapping changed paths by exact blob/mode, and runs Git's native merge-tree in object storage without updating HEAD, refs, worktree or database. Local runs used Git 2.56.1. A textually clean merge is not a functional, permission or migration pass. A shared changed path is not necessarily a conflict; identical changes are deduplicated. The [snapshot](v2-r02-merge-snapshot.json) enumerates exact pairwise paths and conflicts.

13 pairs simulated: **7 conflicted, 6 textually clean; 15 distinct conflict paths**. Counts are pairwise and must not be added to product completion.

| Left / right | Left / right only commits | Both changed | Identical | Conflict paths | Git outcome |
|---|---:|---:|---:|---:|---|
| ai / auth | 205 / 114 | 5 | 0 | 2 | conflicted |
| ai / ux | 205 / 188 | 10 | 0 | 10 | conflicted |
| auth / ux | 29 / 103 | 14 | 4 | 5 | conflicted |
| ai / alerts | 205 / 111 | 10 | 0 | 9 | conflicted |
| ux / alerts | 80 / 3 | 4 | 2 | 1 | conflicted |
| auth / alerts | 29 / 26 | 13 | 5 | 4 | conflicted |
| ai / admin | 150 / 1 | 0 | 0 | 0 | textually-clean |
| ai / advisor | 32 / 0 | 0 | 0 | 0 | textually-clean |
| ai / disputes | 88 / 81 | 0 | 0 | 0 | textually-clean |
| ux / cvReal | 103 / 65 | 15 | 4 | 8 | conflicted |
| auth / build007 | 1770 / 19 | 7 | 0 | 0 | textually-clean |
| ux / homepage | 0 / 4 | 0 | 0 | 0 | textually-clean |
| r01 / int03a | 2 / 1 | 0 | 0 | 0 | textually-clean |

## Integration order and exact source ownership

1. **P0 Auth + AI fixture composition.** AI/Auth has two real conflicts: fixture provisioning and native runner. The INT-R02 correction 1a8f691f changed only the disposable authenticated-browser fixture and recovery note; retain its exact vacancy retry module route and valid employer submission fixture. AI's fixture history includes guarded synthetic founder logout, PostgREST schema-cache notification, and founder session SQL acceptance. Preserve the test sequences and role boundaries; do not replace whole files.
2. **P0 Candidate consent / alerts.** Auth/UX/alerts have overlapping identical reservation SQL, quota checks and candidate HTTP proposal, plus divergent consent logic/harness and schema assertions. Preserve CAN-R07 quota-window and cleanup regressions from 99ea3326 while retaining verified account lifecycle and revoked-session denial. Compare the exact proposal handler and test assertions, not branch names.
3. **P0 UX/AI host integration.** AI/UX has ten actual conflict paths, including index.html, native browser/runner, communication fixtures and workflow. Preserve UX-R58 authoritative employer stage reconciliation from 47ebdebc, UX-R57 pending feedback from d86b3c22 and all prior scoped scenarios. Retain original indigo/violet branding, local AI advisory capability, candidate privacy, multilingual behavior and accepted test harnesses. Do not cherry-pick or copy the entire host.
4. **P1 Admin**: advisor is already an ancestor of the AI baseline. Admin navigation/recovery and dispute merges are textually clean against AI alone, but independently verify actual administrative permission, dispute life cycle, audit and human decision workflows.
5. **P1 CV and homepage**: CV branch conflicts with UX and requires explicit consent, draft-only CV import, duplicate/expiry/replay and session checks. Homepage is a descendant of UX; retain latest approved design/locale changes only with combined regression validation. Defer Telegram user/Dev Bot and external interoperability extension until the core is stable; never port Founder Bot runtime or activate live delivery.
6. **P0 Build 007**: branch tip contains review-only Foundation SQL; source has unknown current acceptance. Original master row 007 means Account Roles & Permissions, so this branch does not establish that requirement. Textually clean Auth/Build 007 does not make this older preflight a viable integration baseline.

## Next gate

Obtain authoritative MDM, PK-SEC and PK-I18N versions (not located in selected source trees); confirm the Build 007 alias and acceptance scope. Authorize exact conflict-resolution implementation on a separate disposable integration branch. Carry each accepted regression forward. Require same-revision local role and RLS/ACL checks, candidate/employer/admin/AI browser cases, privacy and synthetic cleanup, physical backup/restore, language/accessibility evidence and mandatory exact-revision CI. Hosted recovery/CAPTCHA and founder release approval remain separate.

Reproduce locally in a full checkout:

```sh
node scripts/v2-r02-merge-readiness.mjs
node --test tests/v2-r01-master-baseline.test.mjs tests/v2-r02-readiness.test.mjs
```

The new CI is limited to one review-only existing GitHub runner and read-only contents permission. It is not product CI or runtime certification. No additional infrastructure, production migration, live alert/message/payment, deployment, main merge, applicant screening/automated hiring, or Founder Bot modification is authorized. Actual CI allowance/billing headroom has not been independently confirmed.
