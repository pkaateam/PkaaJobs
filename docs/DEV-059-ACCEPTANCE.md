# DEV-059 — Mounted PkaaCV handoff expiry acceptance

## Scope

Make the mounted import controller clock injectable so the mounted UI can be tested deterministically at expiry boundaries, then verify expired handoffs cannot populate the native candidate form.

## Added behavior and test

- `mountPkaaCvImport` accepts an optional `now` clock, defaulting to the system clock. Existing callers require no changes.
- The mounted acceptance test previews a valid synthetic handoff, advances the injected clock beyond its expiry, and attempts application.
- Expected outcome: no profile field changes, no change callback, review and consent cleared, apply disabled, and user prompted to review a current file.

## Security and persistence boundary

The controller validates the envelope at apply time, not only when the preview is created. Import remains an unsaved form operation. The authenticated native Save Profile path remains separate.

## Evidence boundary

This is deterministic mounted UI/controller acceptance using a minimal DOM double and synthetic profile data. It is not a real-browser, Supabase-authenticated, RLS, or persisted-profile test.

No production data, schema, auth, storage, dependency, deployment, merge, or public release changes.
