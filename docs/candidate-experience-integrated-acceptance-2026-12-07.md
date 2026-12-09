# CAN-R06 — Integrated candidate experience acceptance
Date: 2026-12-07. Development branch only.

Accepted CAN-R05 predecessor: [b9833592f2514f86123983a20d294491014e7680](https://github.com/pkaateam/PkaaJobs/commit/b9833592f2514f86123983a20d294491014e7680), seven successful exact-revision workflows; [runtime evidence](https://github.com/pkaateam/PkaaJobs/actions/runs/47732458875/job/146344750936).

| Candidate workstream | Evidence and disposition |
| --- | --- |
| Account / roles / session | Existing synthetic desktop/mobile login, reload, logout and role checks; hosted auth remains separate. |
| Profile and private CV | Existing profile save/read, preview/deletion and application attachment tests; new dashboard edit route, completeness and unsaved edit boundary. |
| Dashboard and navigation | Correct sibling modal navigation: close the Smart Tools native modal before opening profile or saved vacancies; transfer focus to destination. New populated dashboard counts and status-filtered own history regression. |
| Saved vacancies | New real approved-vacancy bookmark create, reload/sync, dashboard navigation and removal assertions. Legacy device records are distinct. |
| Applications and tracking | Existing real consent/PDF/duplicate/history, sample-only workflow and withdrawal; new dashboard drill-down checks. |
| Candidate AI | CAN-R05 accepted predecessor; rerun exact-revision checks. |
| Notifications | Existing real candidate preferences, inbox and shared notification review fixture checks; delivery and hosted gate not certified. |
| Privacy and security | Existing role/account isolation and local RLS; privacy center preview and protected account controls remain inactive. |
| Locale and accessibility | Existing English/Khmer/Simplified Chinese and desktop/mobile smoke; new focus handoff checks. Full WCAG and real-device review remain open. |

New assertions and production navigation corrections are pending exact-revision CI. This is not final CAN-R06 acceptance or a production launch decision. Reconcile remaining hosted and master requirements separately. No production deployment, merge to main, protected activation, weakened acceptance or additional infrastructure cost.

## CAN-R06-K accepted baseline and CAN-R06-L extension
The exact predecessor [ce3fcd66bdc01aa56f197a77fd35e6dc88dde45e](https://github.com/pkaateam/PkaaJobs/commit/ce3fcd66bdc01aa56f197a77fd35e6dc88dde45e) passed all seven workflows. [Runtime job 146348853820](https://github.com/pkaateam/PkaaJobs/actions/runs/47733748991/job/146348853820) confirms real bookmark creation and reload, populated application history, candidate switch and backup/restore. CAN-R06-L now leaves an actual first-candidate bookmark and application in place while a second disposable candidate signs in using the same browser. Require guest cleanup, second profile and CV preview isolation, zero second-candidate bookmarks and applications, real provider denial of first-candidate bookmark/application and attachment reads, and independent owner-specific bookmark persistence and cascade cleanup. Existing delayed AI response and guest dashboard response regressions are preserved. Final acceptance of these additions is pending exact-revision CI. No hosted writes or production release authorization.

## CAN-R06-M candidate notification and application history integration
Accepted predecessor 382d4fc04b28432aa341e7dab92bee8be8c87313: seven exact workflows including authentication retry 146355069367 and cross-account runtime 146352902221. Both legacy inbox and gated shared inbox now expose an explicit localized View my applications action only for recruitment notices, using verified candidate session and owner-scoped application history. No application UUID is inferred from notice text. Navigation does not mark notices read. The browser regression seeds one owner-scoped notice only after independent confirmation of the real application (the browser runs before review trigger installation), exercises both inbox paths, checks unread count and explicit read persistence, then checks detached action and account-switch isolation. Existing independent review-only provider tests cover actual status/submission events, opt-out and duplicate prevention. Shared release gate remains closed; no production SQL, delivery or hosted changes. New exact-revision acceptance pending.
