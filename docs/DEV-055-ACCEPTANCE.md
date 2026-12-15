# DEV-055 — Exact-SHA cross-repository acceptance

## Status

Draft implementation on `develop/pkaateam-cv-duplicate-json-hardening-20261216`, stacked on PkaaJobs PR #7. No merge, deployment, production account, or production write.

## Pinned source revisions

| Product | Revision | Purpose |
| --- | --- | --- |
| PkaaCV | `2493dd7172f5b3fdda1dce1dc5dae4cca909ddcf` | PR #25 duplicate-key hardened v1 handoff exporter/parser |
| PkaaJobs | `65699755b5ee38c1dc8423ae7bb91df80542e73b` | PR #8 receiver parser with duplicate-key hardening |

The cross-repository workflow checks out PkaaCV at the exact commit above, not its moving default branch. It runs the current PkaaJobs PR head.

## Synthetic acceptance coverage

`tests/pkaateam-cross-repo-contract.test.mjs` uses a synthetic candidate fixture and verifies:

- PkaaCV `buildCvHandoff` output is accepted by both product validators and produces deeply equal validated envelopes.
- The products agree on the 128 KiB contract limit.
- Both reject wrong destination and unsupported profile fields.
- Both reject duplicate top-level keys and escape-equivalent duplicate profile keys before last-key-wins parsing.

Workflow: `.github/workflows/pkaateam-cross-repo-contract.yml`.

## Native authenticated save boundary

PkaaJobs' receiver adapter `client/pkaateam-cv-import.mjs` is intentionally a draft-only form adapter. Its controller requires a receiving session identity, checks session object continuity, profile form stability, expiry and explicit field selection/confirmation. Applying the import writes only selected fields into the unsaved native form. It does not save the profile.

The existing native profile save path remains separate: it verifies the active account/session and loaded profile, persists through the authenticated profile API, then confirms the returned row belongs to that same user. The import must not bypass that path.

The existing authenticated browser harness contains profile login/load/save/reopen coverage, but this PR's focused contract workflow does not execute a live authenticated browser session. No real candidate credentials, backend account, profile API write, or production persistence was exercised in this change. That acceptance remains explicitly pending and must use an authorized synthetic test tenant/account.

## Validation

- Exact SHA is pinned in the workflow checkout.
- Cross-repository tests are now configured to run in GitHub Actions; result pending at time of branch preparation.
- The preceding PkaaJobs PR #8 exact-head run passed 58/58 tests before this additional cross-repository suite was added.
- Do not infer live authenticated browser acceptance from the Node contract tests.

## Safety boundary

The handoff is unsigned and user-editable. A valid parser result is not proof of source identity or authorization. Receiving account identity and role come from the native PkaaJobs session; file metadata is never used for identity. No employer, employee, or application record is created from this import.
