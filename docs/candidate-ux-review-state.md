# UX-R15 — Candidate review state clarity

Accepted predecessor e9c99af3579128e8cc345c430f7dcaa0badb4d24: [job 149763715056](https://github.com/pkaateam/PkaaJobs/actions/runs/48719973063/job/149763715056), all 30 cumulative browser scenarios passed.

Disable underlying form input and select controls while any create/edit/pause/resume/delete review is pending. Confirmation and cancellation remain available; keyboard navigation and the existing validated create/edit draft restoration remain unchanged. Cancel restores editable controls and never writes. Confirm uses the previously reviewed values and requires explicit refresh. No authorization, payload, quota, transport or protected release flag changes.

Three new offline host browser scenarios exercise five review/cancel paths, locked fields, exact confirmed synthetic preferences, explicit reload and logout cleanup. Prior 30 scenarios and component regressions remain mandatory. No hosted provider, production migration, delivery, scheduler, deployment or merge. Exact-revision CI pending. Standard public repository runner only.
