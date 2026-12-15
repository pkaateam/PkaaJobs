# DEV-055 — Pinned PkaaCV contract fixture acceptance

## Status

Draft implementation on `develop/pkaateam-cv-duplicate-json-hardening-20261216`, stacked on PkaaJobs PR #7. No merge, deployment, production account, or production write.

## Contract provenance

- PkaaCV source file: `integrations/pkaateam/handoff-v1.mjs`
- Exact reviewed PkaaCV commit: `2493dd7172f5b3fdda1dce1dc5dae4cca909ddcf` (PkaaCV PR #25 head).
- Source file blob at that revision: `563523a4d05a6eb70f2853ade1a932df0bdbb767`.
- PkaaJobs receiver review head before DEV-055: `65699755b5ee38c1dc8423ae7bb91df80542e73b`.

PkaaCV is a private repository. A PkaaJobs workflow's default `GITHUB_TOKEN` cannot check it out. The first direct-checkout workflow therefore did not provide a valid acceptance path. It has been replaced with a synthetic JSON fixture whose fields and contract constants were checked against the exact PkaaCV source revision. No private source implementation is copied or vendored into PkaaJobs.

## Synthetic acceptance coverage

- `tests/fixtures/pkaacv-handoff-v1.synthetic.json` represents a PkaaCV v1 candidate-profile-draft export with synthetic-only identity data.
- `tests/pkaateam-cross-repo-contract.test.mjs` checks PkaaJobs acceptance of the pinned contract shape, source/destination/purpose, profile data, 128 KiB bound, omission of email, wrong destination, unsupported profile identity fields, duplicate keys and escape-equivalent duplicate keys.
- `.github/workflows/pkaateam-cross-repo-contract.yml` runs the receiver-side fixture test in PkaaJobs CI without cross-repository credentials.

This is receiver-side contract-fixture acceptance informed by the pinned PkaaCV source, **not** a runtime invocation of PkaaCV's exporter code in PkaaJobs CI. Direct executable cross-repository verification remains blocked until a narrowly scoped read credential or approved shared public contract artifact is available.

## Native authenticated save boundary

PkaaJobs' `client/pkaateam-cv-import.mjs` is a draft-only form adapter. Its controller requires a receiving session identity, checks session object continuity, profile form stability, expiry and explicit field selection/confirmation. Applying the import writes only selected fields into the unsaved native form. It does not save the profile.

The existing native save path remains separate: `saveUserProfile` requires a current user and loaded profile, then calls `persistAccountProfile`; that function checks the active account/session, uses the authenticated profile API, and confirms the returned row belongs to the same user. The import does not bypass that save path.

The authenticated browser harness has existing candidate login/load/save/reopen and profile-persistence checks, and serves the import/parser modules in its disposable browser fixture. It does **not** currently exercise the PkaaCV import interaction itself. No authenticated import-and-save browser test or backend profile write was executed by this DEV-055 change. That acceptance remains pending and must use an authorized synthetic test account/tenant, never a production account.

## Validation

- Prior PkaaJobs PR #8 exact-head run passed 58/58 Node tests before the DEV-055 fixture was added.
- The new receiver-side fixture workflow is configured to run on the PR branch; await its result before claiming DEV-055 tests pass.
- No real candidate credentials, production backend, profile API write, or cross-product authentication was exercised.

## Safety boundary

The handoff is unsigned and user-editable. A valid parser result is not proof of source identity or authorization. Receiving account identity and role come from the native PkaaJobs session; file metadata is never used as identity. No employer, employee, or application record is created from this import.
