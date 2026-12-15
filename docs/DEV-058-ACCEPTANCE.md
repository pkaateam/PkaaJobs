# DEV-058 — PkaaCV transfer lifecycle acceptance

## Scope

Extend the mounted PkaaCV-to-PkaaJobs import UI acceptance for cancellation, reopening and duplicate application.

## Added scenarios

- A candidate clears a reviewed handoff after granting recipient consent. The preview is removed, file selection is reset, consent is cleared and the apply action is disabled. Selecting the file again creates a fresh preview that still requires fresh consent.
- A mounted review is applied once. A repeated activation after the first application cannot apply the consumed review again or trigger a second form-change callback.

## Existing lifecycle guarantees reviewed

- The controller rejects an expired handoff at apply time, even if no timeout callback has run.
- The controller consumes the review before calling the form writer; retry requires a fresh review.
- Session identity changes and concurrent native-form edits invalidate a pending review.
- The import module only writes selected values into the unsaved profile form. The native authenticated Save Profile path remains separate and confirms that the returned profile row belongs to the active user.

## Safety and evidence boundary

Tests use the mounted UI/controller with synthetic identity and profile values and a minimal DOM double. They do not authenticate to Supabase, run a real browser, prove RLS, or perform a persisted profile save. Expiry is already covered by controller-level tests; this change does not claim browser-timer or real-time expiry UX acceptance.

No production data, schema, authentication, storage, dependencies, deployment, merge, or public release changes.

## Validation

Run the PkaaTeam integration-contract workflow on this exact branch head and inspect test logs. Real-browser and authenticated synthetic-account persistence acceptance remain pending.
