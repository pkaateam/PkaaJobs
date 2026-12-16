# AUTH-R16 — integrated authentication evidence
Date: 2026-12-16. Status: OPEN; development candidate, not release approval.

- Integration parent: `8d9449ed3d5899b818ffc02c6ab625502cdad995`.
- Historical Build 006 / INT-R02: `1a8f691f7250c3c3683f9a19d4cf80cbee0e16c0`, five successful jobs in runs 49506513933, 49506513739 and 49506513902. Historical acceptance is not current acceptance.
- Parent scoped alert Chromium run 49735236773 passed; it uses synthetic session fixtures and does not establish native authentication.
- Gap: historical auth, layout and local runtime workflows and alert gates were not triggered together on this isolated branch. New AUTH-R16 workflow reuses the existing seven job definitions, with exact-revision checkout and a branch-local disposable runtime guard. Original workflows and regression assertions remain intact.
- Current CI results: pending independent verification. No new application behavior or production certification claimed. UX-R58, AI-R06 (all historical mandatory gates), Smart Tools and their cross-module native acceptance still require reconciliation.
- The master register remains unchanged: 101 Builds, 118 MBM sections, 30 architecture domains, 154 logical engines, 135 logical views. These dimensions overlap; no newly certified builds or fabricated progress.
- No production connection, deployment, migration, live payment, notification, scheduler or external service activation authorized. Founder-only governance, human hiring, independent product boundaries, Founder Bot isolation and zero additional infrastructure provisioning remain mandatory.

Acceptance requires all applicable gates on an exact revision, including native registration/confirmation, session recovery and revocation, role and ownership boundaries, private cleanup, 320px and three locales, isolated persistence and storage, restoration and synthetic teardown. Historical or scoped results cannot replace missing combined evidence.

## First combined run and remediation
At `6f57d9bf20494a3f8059398439f7dbaf40c79e73`, run 49750723751 reported successful Chromium, account-access isolated database, layout and alert component jobs; auth-static failed at the VM authentication behavior fixture (browser refresh event interface absent) and restricted preview package inventory (two integrated release declarations absent from the protected inventory). Foundation and runtime were still running at observation. This change supplies the browser event fixture and asserts that only successfully persisted current-owner refreshes emit the existing workspace event. It also explicitly inventories both existing disabled release declarations, retaining exact inventory, inactive-value checks, and negative self-tests. Application auth implementation and all original workflow definitions are unchanged. The remedial revision requires fresh CI; previous job passes are not transferred.
