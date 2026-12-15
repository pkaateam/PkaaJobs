# DEV-117 — Foundation vacancy adapter

This branch adds a small browser-safe adapter for the existing Foundation schema.

## Included
- Authenticated employer draft creation, with `created_by` taken from the signed-in Supabase user.
- Draft editing restricted in the query to the owner's still-draft record.
- Employer draft listing.
- Public listing constrained to approved vacancies and verified companies.
- Founder decision calls the existing `private`-backed atomic RPC exposed as `review_pending_vacancy_atomic`; database authorization remains authoritative.
- Unit tests for validation, allowlisting, authentication requirement and moderation input validation.

## Deliberately not included
The founder's proposed pilot rule — only verified companies may submit to the review queue — remains pending approval. This adapter does not add a submission action or change any database policy. It also does not pretend client-side checks are authorization.

## Run tests
```sh
node --test tests/foundation-vacancies.test.mjs
```

No production database, credentials, policies, migration history or deployed site are modified by this package.
