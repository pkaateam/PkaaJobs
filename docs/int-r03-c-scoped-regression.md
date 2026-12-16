# INT-R03-C — scoped regression reconciliation
16 December 2026. Authority: PkaaJobs Official V1.0. Parent: `8d9449ed3d5899b818ffc02c6ab625502cdad995`. Scope: candidate alert regression recovery only, not combined runtime or release acceptance.

Verified at inspection: integration browser run 49735236773, job 153210642970, success. AI baseline 403983ab0e7defa67589ebfd1825f884ab4cae26 is an ancestor. Auth 1a8f691f7250c3c3683f9a19d4cf80cbee0e16c0 and UX-R58 0cf4049cc0b6df865bab32052f42eb13ae3cc4c3 remain divergent. Both candidate alert module blobs match UX-R58 exactly. The alert host adapter matches functionally. Do not replace accepted implementations.

Restore three original UX-R58 test files without modifications, covering localized summaries, filters, draft preservation, review and validation. Run them with INT-R03-A/B tests and the existing disposable Chromium fixture on this isolated branch. New CI results are pending at authoring; previous job success is not inherited as a new pass.

## Development tracker
- 101 Builds: retain all identities and dispositions in docs/int-r03-a-integration-baseline.json; no new closure.
- 118 MBM sections, 30 domains, 154 logical engines, 135 views: retain master authority counts and identities. Item-level mapping remains open.
- MBM-39, ENG-049, ENG-094 and PG-099: historical Firebase terminology, not an active backend or authorization to enable delivery.
- Authentication, protected routes, AI combined host, employer, administrator, Smart Tools, isolated PostgreSQL, private storage, restoration, cleanup and formal MDM approval: combined acceptance remains open.
- No production activation, main merge, deploy, live payments, notifications, schedulers, external services, additional infrastructure, or Founder Bot changes. Human decisions and independent product boundaries preserved.

Next: reconcile remaining accepted host and runtime contracts against the full UX-R58 manifest; verify all applicable exact-revision mandatory jobs, not merely the new scoped workflow.

## Branch evidence
Created isolated branch `develop/int-r03-c-combined-runtime` at `ebfd99e73ecfe607316d5f0e1caa874193ace5c5`. Comparison with the pinned integration parent returned exactly five added paths and no modifications or deletions. Main was rechecked at `40964a2e3626989644cb0fca312ddcf05b173553`. No push workflow was returned for the branch-creation revision at inspection; this evidence commit requests the branch-scoped workflow through its push trigger. CI remains pending until independently observed. Both commits use the Netlify skip marker; no deployment is requested.
