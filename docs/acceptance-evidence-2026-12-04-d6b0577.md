# PkaaJobs V1.0 — integrated acceptance evidence

Date: 2026-12-04. Scope: development branch `develop/build-006-authentication` only.

## Immutable verified baseline

Commit: [`d6b0577d0435a2b4150c0694be29ab4e2b6e0f77`](https://github.com/pkaateam/PkaaJobs/commit/d6b0577d0435a2b4150c0694be29ab4e2b6e0f77).

| Workflow | Run | Conclusion |
| --- | --- | --- |
| Authentication verification | [47374943778](https://github.com/pkaateam/PkaaJobs/actions/runs/47374943778) | success |
| Exact layout acceptance | [47374943612](https://github.com/pkaateam/PkaaJobs/actions/runs/47374943612) | success |
| Isolated Supabase runtime smoke | [47374943629](https://github.com/pkaateam/PkaaJobs/actions/runs/47374943629) | success |

## Confirmed runtime evidence

The runtime job reported passing real local provider credential validation and scoped role lookup; restricted historical thread and administrator report evidence with direct REST denial; message recording, receipt and thread retrieval; explicit read-marker replay, own-message and foreign-marker denial, unread count and history preservation; expired-session denial of six restricted requests with unchanged history, unchanged block state and restoration of the synthetic session; hiring and rejection transitions, participant history, terminal withdrawal denial and employer analytics; disposable database backup, corruption detection, restoration, RLS read/write controls and cleanup.

## Boundaries

- Evidence concerns synthetic fixtures in a disposable local provider, not hosted production or real customer records.
- Three successful workflows are not a measured platform feature completion percentage or a production launch approval.
- Do not treat a prior run as acceptance of a later commit. Repeat required verification on the exact release candidate.
- Protected route/feature activation, account suspension controls, hosted deployment, main-branch merge, and production data changes remain outside this evidence and require separate authorization and acceptance.
- Do not infer comprehensive cross-employer or cross-administrator database coverage from these results. Verify remaining role-isolation, hosted configuration, recovery, and operational acceptance requirements against the approved release checklist.

## Next review

Reconcile the exact release candidate against the approved MDM and feature acceptance matrix; distinguish passed local checks from outstanding hosted checks. Preserve the verified baseline and do not relax any security or acceptance gate to achieve a green build.
