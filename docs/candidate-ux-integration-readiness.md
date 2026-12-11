# UX-R19 — Bounded candidate UX integration readiness

Date: 2026-12-11. Development integration only; not release approval.

## Verified baselines

- Candidate runtime target: [fd045167788ed05b5fe783cd41b3cb2f9c387342](https://github.com/pkaateam/PkaaJobs/commit/fd045167788ed05b5fe783cd41b3cb2f9c387342), five mandatory jobs passed: [layout](https://github.com/pkaateam/PkaaJobs/actions/runs/48712369414/job/149738582052), [account](https://github.com/pkaateam/PkaaJobs/actions/runs/48712369463/job/149738583018), [auth](https://github.com/pkaateam/PkaaJobs/actions/runs/48712369463/job/149738583057), [foundation](https://github.com/pkaateam/PkaaJobs/actions/runs/48712369463/job/149738583198), [runtime](https://github.com/pkaateam/PkaaJobs/actions/runs/48712369464/job/149738582190).
- UX source: [020db936310a8101c10e58f8b3ef7a40df4e872a](https://github.com/pkaateam/PkaaJobs/commit/020db936310a8101c10e58f8b3ef7a40df4e872a), [job 149769493421](https://github.com/pkaateam/PkaaJobs/actions/runs/48721726349/job/149769493421) verified all 42 browser scenarios, 20 input blobs, nine component checks and original workspace regression.
- Common ancestor 1615faab8706e019ce4acf1a08a20385fb28a5ed. Compare reports UX 28 ahead, 3 behind, 47 changed paths relative to merge base. The runtime target's three commits change only two runtime regression files; both blobs are explicitly preserved and checked in new CI.

## Bounded integration

Branch from the runtime target, not the UX branch. Transfer only the accepted candidate alert workspace, exact scoped CSS and close-handler edits in index.html, the 15 candidate UX test/runner files and the dedicated integrated UX workflow scoped to this branch. The cloud client and original workspace regression already match accepted inputs. No broad merge; exclude unrelated inbox/messaging changes and earlier branch-specific workflows. No SQL, provider, authorization, scheduler, notification delivery, protected flag, main or Founder Bot changes. Runtime test blobs are unchanged. CI reruns 42 offline cases and the 20-input verifier, plus the two preserved runtime regression blob checks.

## Master requirements

| Requirement | Disposition |
| --- | --- |
| 015 Multilingual integration | Partial; three-language fixture evidence; native and full-site review outstanding. |
| 017 Candidate dashboard | Partial; bounded alert UX integration, full authenticated dashboard and other candidate workflows remain open. |
| 083 Accessibility & usability | Partial; scoped keyboard, contrast, touch geometry and forced colors; real devices and screen readers open. |
| 093 UAT | Open; exact integrated candidate acceptance outstanding. |
| 096 Founder release approval | Open; standing development approval does not constitute production approval. |

Reconcile against [master milestone traceability](master-milestone-traceability.md) and [final release acceptance](final-release-acceptance.md). Formal MDM certification not established.

The five prior runtime gates apply to the original target only, not to this new commit. This branch's dedicated offline CI does not rerun physical database/provider or full-app layout/auth gates. UX-R20 must establish a reviewed exact-revision integration acceptance path without broad branch activation or weakening existing tests. No deployment, production migration, delivery activation, paid infrastructure or main merge. New CI pending.
