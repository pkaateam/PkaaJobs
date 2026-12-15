# DEV-117 — Foundation vacancy adapter

This branch adds a browser-safe adapter for the existing `public.jobs` and `public.companies` schema.

## Included
- Authenticated employer draft creation; `created_by` comes from the signed-in Supabase user.
- Draft editing restricted to the owner's still-draft record.
- Employer draft listing.
- Public discovery constrained to approved vacancies at verified companies.
- Unit tests for required fields, field allowlisting and authentication requirement.

## Employer-form mapping
- Added a pure mapper from the current `postForm` field names to the Foundation `jobs` schema.
- The mapper requires a caller-supplied company ID, combines district and province/location, maps vacancy classification fields and splits preferred skills.
- Contact person, email, phone, images, salary labels, local workflow status and browser-only metadata are intentionally not sent to `public.jobs`; they need separately approved storage/workflow design.
- This mapper is unit-tested and is not yet called by the page. It does not establish authentication or a company-selection UI.

## Explicit integration boundaries
- The atomic review function is in the database's `private` schema. It is not exposed as a normal PostgREST RPC endpoint. No browser RPC call is provided. A separately secured server-side entry point or deliberate API exposure review is required before moderation can be wired.
- The founder's proposed pilot rule — only verified companies may submit to the review queue — remains pending approval. This branch adds no submission action and changes no database policy.
- This is a service module, not yet wired into the existing `index.html` employer/moderation screens. End-to-end workflow acceptance remains open.

## Run tests
```sh
node --test tests/foundation-vacancies.test.mjs
```

No production database, credentials, policies, migration history or deployed site are modified by this package.
