# DEV-056 — Mounted PkaaCV import UI acceptance

## Scope

Add dependency-free UI-level regression coverage for the existing PkaaJobs PkaaCV handoff importer. The test mounts the actual `mountPkaaCvImport` module with a minimal DOM fixture and synthetic candidate identity/profile fields.

## Covered behavior

- A JSON handoff file is selected and reviewed in the native profile form.
- The review renders selectable fields and requires the separate recipient-confirmation checkbox.
- Only the checked field is copied into the unsaved profile form.
- Existing unselected values, account email and role remain unchanged.
- The UI explicitly directs the candidate to use the separate native **Save Profile** action.
- A changed authenticated identity invalidates the review; no profile field is changed.
- The failed review is cleared from the file input and preview.

## Evidence boundary

These are deterministic Node tests of the actual import UI module using a minimal DOM double. They do not run a real browser, authenticate against Supabase, call the native profile-save API, or prove cross-account RLS. The existing authenticated browser harness is guarded to run against its designated local test environment and synthetic accounts; no credentials or account secrets are added here.

## Safety

Synthetic data only. No database schema, auth, account role, storage, production data, deployment, dependency or public release changes. The import remains draft-only and the founder-controlled native save path remains unchanged.

## Validation

Run the focused `tests/pkaateam-cv-import.test.mjs` suite and the existing PkaaTeam integration-contract workflow on the exact PR head. Record actual results before claiming a pass. Authenticated browser/profile persistence acceptance remains open until an authorized synthetic test account and isolated local Supabase environment are available.
