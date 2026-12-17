# PkaaJobs V1.0 — Integration branch governance

## Branch responsibilities

- `main`: production; no merge or deployment without explicit release authorization.
- `develop/integration`: consolidated development baseline. During stabilization, freeze feature intake at a recorded commit until acceptance finishes.
- `develop/build-006-authentication`: legacy source; reconcile any outstanding commits before retiring it. Do not delete or force-push it.
- `archive/pre-consolidation-2026-12-03`: preserved recovery baseline; do not modify.
- `feature/*`: focused changes based on the integration baseline, reviewed through pull requests into `develop/integration`.

## Acceptance

Record the exact tested commit SHA, workflow URLs and outcomes. Require Foundation fingerprints, RLS and permissions; five synthetic identities; real Auth login/session/role checks; private CV Storage upload/download/cross-account denial/cleanup; and authenticated desktop/mobile browser workflows. Static, offline and mocked checks are supplemental, never substitutes. Any new commit requires fresh exact-revision evidence. Do not activate protected suspension controls or weaken acceptance requirements.

The isolated Supabase runtime workflow runs on same-repository pull requests to `develop/integration`. It checks out and records the pull request head SHA. Use that SHA when assigning evidence to a milestone. Re-run acceptance on the resulting integration revision after merging.

## Cutover

Stop concurrent writers, compare legacy and integration heads, reconcile outstanding changes without losing history, confirm CI triggers on the consolidated branch, and redirect the read-only monitor only after the cutover is verified. Keep UI-01–UI-10 including Telegram Bot and Mini App deferred until full authenticated integration acceptance. Maintain one official public release, PkaaJobs V1.0.
