# DEV-062 — PkaaCV pending file read sign-out acceptance

## Scope
Exercise the mounted PkaaCV import UI in the existing real Chrome + disposable local Supabase harness when a selected handoff file is still being read as the candidate signs out.

## Browser scenario
1. Sign in using the existing synthetic candidate identity and open the native profile editor.
2. Select a synthetic handoff `File` whose `text()` method is held by a test-controlled promise.
3. Wait until the browser import handler begins reading the file, then sign out through the native account control.
4. Resolve the pending file read only after sign-out has completed.
5. Verify that the old import root has no preview, consent is unchecked, and apply remains disabled.
6. Sign in again as the same synthetic candidate, reopen the native profile editor, and continue the existing preview, consent, stale-form, expiry, selected-field and native-save acceptance.

## Safety boundaries
- The scenario uses a synthetic handoff with `example.invalid` identity data only.
- The test runs only against `http://127.0.0.1:54321` in the existing disposable runtime.
- No hosted credentials, production writes, schema changes, dependencies, or workflow-gate weakening.
- The integration workflow syntax-checks the browser harness and runs Node contract tests; it is not evidence that Chrome or Supabase executed.
- Real-browser evidence requires the separate manually dispatched **Isolated Supabase runtime smoke** workflow on the exact DEV-060/DEV-062 branch.

## Acceptance status
- Implemented in the DEV-062 branch. Exact-head integration run #35 (`49630454922`) passed: browser-harness syntax checks, handoff/import/hire contract suite 65/65, and vacancy submission retry regression.
- Manual real-browser execution is still pending.
- Do not mark verified until the actual Chrome + disposable Supabase run completes and its logs confirm the sign-out scenario and cleanup.
