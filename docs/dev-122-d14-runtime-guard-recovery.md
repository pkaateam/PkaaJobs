# DEV-122-D14 disposable runtime guard recovery

Date: 16 December 2026, Asia/Bangkok.

## Observed failure and cause

The consolidated candidate at `5be78c93aa597c805f852d0fad2a94a244e1e8d3`
failed [runtime run 49542339520](https://github.com/pkaateam/PkaaJobs/actions/runs/49542339520)
at `credential-bound-real-consent`, immediately after `preferences-ready`.

The workflow and credential verifier explicitly permit
`refs/heads/review/pk-jobs-dev-122-d14`. The first real consent revision request
uses `connectOwner`, whose inherited guard permitted only the DEV-118 runtime
branch. That assertion rejects the consolidated branch before starting Docker.
The consent transaction intentionally sanitizes the resulting error into an
authorization-unavailable response.

The later candidate lifecycle race helper had the same integration mismatch:
its inherited guard permitted only the Build 006 authentication branch. It is
also part of the consolidated runtime path.

## Correction

| Helper | Preserved historical ref | Added exact ref |
| --- | --- | --- |
| `connectOwner` | `refs/heads/review/pk-jobs-dev-118-runtime` | `refs/heads/review/pk-jobs-dev-122-d14` |
| `verifyCandidateAlertLifecycleRaces` | `refs/heads/develop/build-006-authentication` | `refs/heads/review/pk-jobs-dev-122-d14` |

Both helpers retain exact matching. No wildcard or prefix authorization is
introduced. CI checks, marker and container validation, synthetic-account
restrictions, required opt-ins, real provider checks, database marker queries,
session/role locks, rollback and cleanup remain in place. Application code,
SQL authorization, hosted configuration and release flags are unchanged.

## Focused regression evidence

Run `node tests/dev122-runtime-guard-regression.mjs`.

The test invokes the two real exported helpers while replacing process launch
APIs with throwing sentinels. It also blocks fetch and fixture mutations and
restores environment variables and built-in functions in `finally`.

- Before the correction, 2 of 57 checks failed: the two exact D14 admission
  cases. The historical permitted refs reached their expected process boundary.
- After the correction, all 57 checks passed.
- Main, PR refs, tags, unrelated branches, prefix/suffix lookalikes, missing
  refs, invalid CI state, invalid marker/container values and missing or
  incorrect lifecycle opt-ins reject before process access.
- No Docker process, network request or database mutation is performed by this
  focused regression test.

The consolidated workflow runs this regression during its early preflight,
before provisioning the disposable stack. A guard mismatch now fails directly
with a fixture-boundary diagnostic instead of first surfacing as a sanitized
consent error in the database-backed suite.

## Integrated acceptance boundary

The focused regression proves branch and fixture admission behavior only.
The complete **DEV-122-D14 consolidated isolated acceptance** workflow must
pass at the corrected commit to establish actual consent, transaction,
session, lifecycle and cleanup behavior. Its run and job conclusions are the
revision-specific integration evidence; an earlier passing branch or this
local regression is insufficient.

This recovery does not certify the complete product, close the final release
gates, authorize a main merge or establish production readiness.
