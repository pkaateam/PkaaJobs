# Foundation account role provisioning — review gate

Status: BLOCKED; no runtime or hosted activation authorized.

## Observed evidence

On 2026-12-05, isolated runtime runs [47471550041](https://github.com/PkaaTeam/PkaaJobs/actions/runs/47471550041) and [47471610755](https://github.com/PkaaTeam/PkaaJobs/actions/runs/47471610755) reached the split-owner account execution installation and failed with SQLSTATE P0001, category composed-membership-retained. The participant bridge, identity predicates, proof consumption, replay reservation and six replay race scenarios passed separately.

Subsequent isolated runtime [47472384454](https://github.com/PkaaTeam/PkaaJobs/actions/runs/47472384454) confirmed SQLSTATE P0001, category bootstrap-admin-membership-retained. The composed guard identifies a retained ADMIN-only membership granted by a superuser to the installer, with SET and INHERIT disabled. ADMIN-only access must not be treated as harmless: it can permit regranting SET or INHERIT. The operational provisioning correction and supported hosted grantor path remain unverified.

## Verified isolated composition

Focused PostgreSQL account reviews [47473131180](https://github.com/PkaaTeam/PkaaJobs/actions/runs/47473131180) and [47473188769](https://github.com/PkaaTeam/PkaaJobs/actions/runs/47473188769) completed successfully. The latter explicitly confirms bootstrap ADMIN retention and authorized removal, zero membership, composed account execution, restricted lifecycle and rollback. These runs used a disposable PostgreSQL service with an already authorized superuser, not a hosted provider connection.

Full native-provider runs [47472666513](https://github.com/PkaaTeam/PkaaJobs/actions/runs/47472666513) and [47472820057](https://github.com/PkaaTeam/PkaaJobs/actions/runs/47472820057) still failed the bootstrap ADMIN membership guard. Do not substitute the focused workflow for native-provider acceptance. The reviewed composition is viable under the synthetic authorized provisioning boundary; the provider-supported provisioning path and full concurrent account execution remain blocked.

## Required provisioning boundary

- Keep the composed account/replay owner membership guard mandatory.
- Provision only the two reviewed NOLOGIN, NOINHERIT, NOBYPASSRLS, non-superuser owners through an explicitly authorized database role provisioning path.
- The authorized grantor must be able to remove every temporary owner membership, including any bootstrap ADMIN grant, without changing provider Auth ACLs or RLS.
- Confirm the exact account and replay owner role attributes, zero rows involving either owner in pg_auth_members, no non-superuser installer SET path, and no schema CREATE after wrapper ownership transfer.
- Account owner must have no direct replay table privileges; replay owner must retain INSERT-only capability and no account/proof mutation capability.
- Closed wrappers must have no non-owner EXECUTE grants outside the disposable acceptance fixture; any test-only grants must be revoked and their effective absence verified.
- Never modify PostgreSQL system catalogs, grant elevated privileges to the application installer, weaken the membership guard, or attempt to use hosted credentials to make disposable CI pass.

## Acceptance and release

First classify the exact membership failure using fixed safe diagnostic categories. If the authorized grantor is unavailable, report provisioning blocked and stop at the guard. A passing isolated role fixture is not evidence of a supported hosted provisioning path.

The complete restricted execution, concurrent linking/unlinking/preferences, expiry, rollback and cleanup tests must pass on the same candidate revision. Synthetic proof rows establish mutation behavior only; separately verify provider evidence, explicit confirmation and proof issuance provenance. Retain the legacy authorization gate until the alternative has equivalent verified acceptance and is formally reconciled.

No production deployment, main merge, protected suspension activation, or additional paid infrastructure is authorized by this review.
