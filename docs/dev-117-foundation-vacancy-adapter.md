# DEV-117 — Foundation vacancy adapter

This branch adds a browser-safe adapter for the existing `public.jobs` and `public.companies` schema.

## Included
- Authenticated employer draft creation; `created_by` comes from the signed-in Supabase user.
- Draft editing restricted to the owner's still-draft record.
- Employer draft listing.
- Public discovery constrained to approved vacancies at verified companies.
- Unit tests for required fields, field allowlisting and authentication requirement.

## Explicit integration boundaries
- The atomic review function is in the database's `private` schema. It is not exposed as a normal PostgREST RPC endpoint. No browser RPC call is provided. A separately secured server-side entry point or deliberate API exposure review is required before moderation can be wired.
- The founder's proposed pilot rule — only verified companies may submit to the review queue — remains pending approval. This branch adds no submission action and changes no database policy.
- This is a service module, not yet wired into the existing `index.html` employer/moderation screens. End-to-end workflow acceptance remains open.

## Run tests
```sh
node --test tests/foundation-vacancies.test.mjs
```

No production database, credentials, policies, migration history or deployed site are modified by this package.
