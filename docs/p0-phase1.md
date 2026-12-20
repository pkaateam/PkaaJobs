# Phase 1 staging acceptance

Staging only. No publication, main merge, customer data, hosted mutation, paid resources or activation of protected controls.

## Reproduce and recover (001, 016, 076)

UX-R58 6907e261 and CAN-R07 bd603b19 are the two merge parents of a2f028cb. Ported the ownership validation, mixed-user tests and public discovery checks from 214283f9. The Foundation SQL preflight is identical on CAN and role ownership. Branch-specific release documents and deployment triggers stay on their original branches. This branch is for push checks and must not be merged directly to main.

Run `python scripts/p0-stage.py --drill` from the checkout. It builds a previous UX snapshot and the candidate in isolation, switches a temporary pointer and verifies every restored asset. For an offline review run `python scripts/p0-stage.py /tmp/pkaa-offline` with a new path. Never serve the repository root. If validation fails, discard the candidate and keep the last verified artifact. Database restoration is exercised separately on synthetic data by the runtime workflow.

Run `python scripts/p0-checks.py` with read access to Actions. Require all 13 jobs across seven push workflows on the current remote head. Keep any failed or stale candidate on hold. This is an evidence check, not GitHub branch protection or a production release.

## Infrastructure and usage (006-A, 073, 078)

The application source contains Foundation defaults. Only the generated offline package removes them and blocks connections. Authenticated tests use the isolated loopback stack with synthetic identities. Never substitute the PkaaCV environment. Hosted staging needs an independently designated project, verified origin, publishable key, test accounts, approved callbacks and storage boundaries. No secret belongs in a static asset.

Use the existing free organization and public repository runners. No new service subscriptions. A 5 MiB local asset ceiling blocks growth beyond the engineering budget. Before hosted activation record actual provider limits and consumption for database, storage, egress, active users and hosting credits. At 80% investigate growth, at 90% suspend optional builds and imports, and at exhaustion keep testing locally. These are proposed operating thresholds. No provider billing alert or spend cap has been changed.

## Privacy and scope (069)

Use synthetic candidates, employers and administrators only. Keep CVs private, log only redacted outcomes and clean up fixtures. No live recruitment decisions, outbound messaging, payments or automated deletion. Maintain independent administrator approval and Founder Bot isolation. The retention register is a draft. Product and privacy reviewers must document applicable jurisdictions, lawful basis, consent withdrawal, retention and legal holds, rights handling, processor arrangements and approved master scope before live processing. Record approval references in the governance process. Passing tests cannot supply those decisions.
