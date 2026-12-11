# UX-R14 — Candidate dialog lifecycle reliability

Accepted predecessor 2c4420135e1cb57c31af0f02a6777ec251771c7d: [job 149762828560](https://github.com/pkaateam/PkaaJobs/actions/runs/48719706158/job/149762828560), all 27 cumulative offline browser scenarios passed.

The actual candidate alert mount previously reset unconditionally on a queued native close event, leaving an immediately reopened dialog empty. The close listener now always resets old state, then resynchronizes only when the dialog is currently open. The unchanged getSession predicate checks reset state, dialog, settings, candidate panel, identity and role. No automatic read or mutation is introduced. The protected candidateCloudAlertsReleased flag stays false.

The new offline test closes and reopens in one JavaScript turn and waits for the native event. It requires old DOM removal, pending review and draft cleanup, fresh unloaded controls, unchanged request counts, explicit reload, and a hidden empty workspace if logout intervenes. Existing fixture barriers remain for ordinary close tests. Three locale cases are added to the previous 27 browser scenarios. Synthetic host shell only; no hosted or physical-provider acceptance. Exact-revision CI pending. No deployment, migration, scheduler, live delivery, merge or paid infrastructure.
