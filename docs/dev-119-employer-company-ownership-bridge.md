# DEV-119 — Authenticated employer company ownership bridge

## Verified Foundation contract
- `public.companies` has UUID `id` and `owner_id`, text `name` and `verification_status`.
- `public.user_roles` has `user_id` and `role`.
- `companies_read_owner` permits authenticated reads only where `owner_id = auth.uid()`; verified companies have a separate public read policy.
- `roles_read_self_admin` permits an authenticated user to read their own role rows.
- `jobs_insert_owner` requires an employer role, `created_by = auth.uid()`, an owned non-null company, and an initial `draft` or `pending` status. The adapter explicitly creates only `draft`.

## Included
- `listEmployerCompanies(client)` requires a valid Supabase Auth user, confirms an employer role through the caller's own `user_roles` row, and queries companies with `owner_id = user.id`.
- The query returns only `id`, `name` and `verification_status`; database RLS remains the authoritative boundary.
- Unit tests cover owner-filtered lookup, no employer role, missing session and propagated query errors.

## Not included / boundaries
- No Auth client, session lifecycle, publishable key, dependency, CDN script or frontend wiring is added. The existing page is not yet connected to Foundation.
- No caller-provided company ID is trusted as proof of ownership. Draft insertion remains protected by the existing Foundation RLS and job guard.
- No company, role, job, policy, schema or migration writes were made to Foundation.
- No pending/review submission action is added. The founder's proposed verified-company-before-review-queue rule remains awaiting explicit approval.
- The private vacancy review RPC remains unavailable to browser PostgREST and is not called here.

## Verification
Run `node --test tests/foundation-vacancies.test.mjs`. This is local unit coverage only; no browser, authenticated live query, DB mutation, or end-to-end acceptance is claimed.
