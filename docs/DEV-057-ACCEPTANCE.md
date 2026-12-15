# DEV-057 — Stale import review and concurrent form edit acceptance

## Scope

Extend mounted UI acceptance for the PkaaCV receiver. These tests exercise the real `mountPkaaCvImport` module with a minimal DOM double and synthetic candidate/session state.

## Added scenarios

- A handoff file read is held pending while the authenticated session changes. When the read resolves, the controller rejects it; no preview or apply action becomes available and no form value changes.
- A candidate edits a native profile field after preview but before applying the selected import. The controller rejects the stale review, preserves the candidate's edit and does not call the form-change callback.

## Safety and evidence boundary

No live account, credentials, browser session, Supabase request, or profile persistence is involved. This is UI/controller race-condition acceptance with synthetic data, not authenticated browser or RLS proof. Import remains an unsaved-form operation; native authenticated Save Profile remains separate.

No production data, schema, auth, storage, role, dependency, deployment or public release changes.

## Validation

Run the existing PkaaTeam integration-contract workflow on this branch and inspect the exact-head result. Real-browser and authenticated synthetic-account persistence acceptance remain separate pending work.
