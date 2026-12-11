# UX-R13 — Candidate draft restoration on cancellation

Accepted predecessor 4fc68250c8eee706992840ed4b6cd48222efb854: [job 149760236988](https://github.com/pkaateam/PkaaJobs/actions/runs/48718924861/job/149760236988), all 24 cumulative offline browser scenarios passed.

Restore the validated, trimmed create/edit review values to the initiating form when cancelling; retain keyboard focus restoration. Other forms retain their existing reconstruction behavior. Do not save, import, automatically retry, write to browser storage or issue a request. Refresh, confirmed mutation, locale/session change and close/reset discard drafts under existing boundaries. Pause/resume/delete cancellation does not restore form drafts. The new test uses synthetic data and actual application CSS in the existing offline host fixture. All prior cumulative tests remain required. Exact-revision CI pending. No release flag or production authorization change, no deploy or main merge, no additional paid infrastructure.

## UX-R13-F02 — Shared fixture close-event synchronization

Corrective job [149762053560](https://github.com/pkaateam/PkaaJobs/actions/runs/48719475887/job/149762053560) passed the cumulative component runner and original workspace regression but timed out at the UX-R10 reopen visibility assertion; UX-R13 browser tests were not reached. Both host-layout and draft tests now use the same bounded native close-event barrier, verifying DOM cleanup and unchanged request counts before or after reopening. No application source or security settings are changed. Rapid reopening without the barrier remains a distinct application lifecycle review item; no application race resolution is claimed. Corrective exact-revision CI is required.
