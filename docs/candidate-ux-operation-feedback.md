# UX-R16 — Candidate operation feedback and focus recovery

Accepted predecessor 3cca7ac401645604d587beb8094da248523edc3d: [job 149764749435](https://github.com/pkaateam/PkaaJobs/actions/runs/48720287609/job/149764749435), all 33 cumulative offline browser scenarios passed.

Refresh and confirmation previously replaced the focused control without recovering focus. When the workspace owns focus, explicitly initiated operations now focus the localized loading status (atomic polite live region, programmatically focusable) and return focus to the enabled refresh button after completion if focus remains within the workspace. No focus is reclaimed when the user moves outside; reset/identity changes continue to prevent stale render completion. No change to request, mutation, validation, quota, retry or session semantics. The refresh requirement remains explicit.

Three new multilingual offline host scenarios use a controlled in-memory transport to verify pending state, read success/failure, confirmed write success/failure, external focus preservation and logout during a pending read. Prior cumulative browser and component regressions remain mandatory. No physical provider or screen-reader certification. Protected release flag and other application components unchanged. No deployment, main merge, migration activation, live delivery or paid infrastructure. Exact-revision CI pending.
