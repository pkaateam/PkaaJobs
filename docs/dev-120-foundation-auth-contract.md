# DEV-120 — Foundation Auth integration contract

## Scope delivered

This change adds a small browser-safe adapter contract that accepts an already configured Supabase client from its caller:

- Restore the current Foundation Auth session with `auth.getSession()`.
- Sign in with email and password using `auth.signInWithPassword()`.
- Sign out using `auth.signOut()`.
- Subscribe to lifecycle changes using `auth.onAuthStateChange()` and return an unsubscribe function.

The module does not create a Supabase client, select a project, read or persist API keys, load a CDN script, or import a new dependency. The configured client is an explicit integration seam.

## Source inspection findings

The current `index.html` still contains two distinct account paths:

1. The main navigation uses `currentUser` restored from `localStorage.pkaajobs_user`. Its account dialog is an embedded preview whose submit handler explicitly states that it uses no account service.
2. The Smart Tools panel contains a separate hand-written REST Auth flow. It stores a project URL and publishable key in localStorage and reads/writes the legacy `pk_jobs` schema. That flow is not the Foundation `jobs` / `companies` vacancy workflow.

These paths are intentionally not connected or modified by this change. Reusing the legacy REST flow would bind the new adapter to the wrong schema and role model.

## Required caller configuration

Before frontend wiring, the application owner must supply an approved browser client configured with:

- The Foundation project URL.
- A public publishable/anon key approved for browser use.
- The existing Supabase Auth SDK/client-loading approach, if one is approved for this static site.

No service-role key or other privileged secret may enter browser code. The Foundation project URL was confirmed as `https://oqpnpmlhmkrdrncczjgp.supabase.co`; this does not authorize adding or publishing a key.

## Deliberate exclusions

- No `index.html` wiring or changes to the local demo account flow.
- No SDK CDN import, package manager, build pipeline or Netlify configuration change.
- No migration, RLS change, data write or test-account creation.
- No employer role assignment, company creation, company verification or review submission.
- No browser-side call to the private moderation RPC.
- No merge or deployment.

## Verification

Run the isolated unit suite with:

```sh
node --test tests/foundation-auth.test.mjs
```

This suite uses synthetic clients and credentials only. It is not browser, Supabase integration, database RLS or end-to-end acceptance.

## Next gated step

After the founder approves the client-loading/configuration approach and provides an authorized controlled employer test account, wire the injected client into the site, restore session state on page load, and connect the employer-owned company selector to `listEmployerCompanies`. Keep private draft creation as the only employer vacancy write until the review policy decision is approved.
