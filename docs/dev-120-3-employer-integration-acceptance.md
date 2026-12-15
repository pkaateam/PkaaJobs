# DEV-120.3 — Isolated employer integration acceptance

## Scope

This branch adds an integration-level Node test that composes the DEV-120.2 client factory, DEV-120 Auth contract, employer company ownership adapter and vacancy draft adapter. It uses an injected synthetic Supabase client; it does not connect to Foundation, load the Supabase SDK, contact Netlify, or modify the official website.

## Acceptance scenarios

1. Create the browser client using an approved project URL and synthetic publishable-key-shaped value.
2. Restore a synthetic employer session.
3. List the synthetic employer's owned company.
4. Map the existing employer form to a Foundation vacancy draft.
5. Create one draft with the authenticated user as creator and status draft.
6. Confirm a simulated RLS denial prevents a non-employer insert.
7. Confirm the public discovery adapter returns no draft in the signed-out discovery fixture.
8. Exercise synthetic sign-in, session restore and sign-out.

## Limits

The test double models expected client and RLS outcomes. It is not proof of live Auth, database grants, RLS, storage, browser rendering, official-origin session persistence, or public search. It must not be reported as native browser or production acceptance. The approved public key and SDK loading method are still unavailable; no site-specific Netlify environment variables were present at inspection.

## Run

```sh
node --test tests/foundation-employer-integration.test.mjs
```

No production changes, migrations, database writes, storage writes, deployment, merge, or expenditure are part of this work.
