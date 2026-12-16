# DEV-062 — PkaaCV import authentication-change reset

## Scope

Extend the existing DEV-060 disposable Chrome acceptance journey to prove that an authentication-change event invalidates an open PkaaCV import review immediately.

## Browser assertion

Using only the synthetic candidate and a locally generated PkaaCV handoff:

1. Select a valid handoff file and verify its preview.
2. Cancel and reopen it; verify consent is fresh and Apply is disabled.
3. Grant consent, then dispatch the same `pkaa-business-auth-change` event used by the native PkaaJobs authentication lifecycle.
4. Verify the preview is removed, file input is cleared, consent is unchecked, and Apply is disabled.
5. Continue with the existing concurrent-form-edit, expiry-at-apply, selected-fields-only, and native Save Profile persistence assertions.

The event assertion validates the existing `clearPkaaCvImport` integration in `index.html`; it does not alter authentication or introduce a new account/session mechanism.

## Safety boundaries

- Disposable synthetic `example.invalid` candidate only.
- The handoff remains user-provided and unsigned; no sender identity or consent authenticity is inferred.
- The importer remains a form-only adapter. Native Save Profile remains the separate persistence path.
- No hosted credentials, production data, schema changes, dependencies, spending, deployments, merges, or release actions.

## Verification status

The browser assertion is committed to the DEV-060 branch. It is not considered executed until the exact-branch `Isolated Supabase runtime smoke` workflow runs with Chrome and disposable local Supabase and reports this assertion as passing. The normal Node integration workflow is not a substitute for that runtime acceptance.
