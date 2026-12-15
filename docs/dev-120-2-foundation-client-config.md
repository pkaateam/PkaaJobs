# DEV-120.2 — Foundation browser client configuration gate

## Purpose

Provide a narrow configuration seam for the existing static PkaaJobs site without embedding an API key, introducing an SDK CDN dependency, changing the build system, or modifying the published website.

## Implemented

- Require the exact verified Foundation project origin: `https://oqpnpmlhmkrdrncczjgp.supabase.co`.
- Accept a Supabase publishable key (`sb_publishable_...`) or a legacy JWT whose payload role is `anon`.
- Reject Supabase secret-key prefixes and legacy JWTs whose role is `service_role`.
- Require the host application to inject the official SDK `createClient` factory.
- Configure browser session persistence, token refresh and URL callback detection.
- Return only the approved project URL from the validation helper; it does not return or store the key.

The key-role check is a client-side guard against accidental misuse, not a replacement for Supabase server-side authorization or RLS.

## Why no live website wiring

The inspected repository is a static `index.html` application with no package manifest or established SDK loader. The current account dialog is a local preview flow. A separate legacy REST account flow targets the `pk_jobs` schema. No approved Foundation publishable key or browser SDK-loading method was available in the inspected configuration.

Therefore this change does not load a remote script, create a Netlify environment variable, modify `index.html`, or change the live authentication flow. The caller must inject the SDK factory and approved public configuration through an owner-approved delivery path.

## Security boundaries

- Never pass a `service_role` or `sb_secret_...` key to browser code.
- A publishable/anon key does not grant user permissions by itself; existing Auth, grants and RLS remain authoritative.
- Do not store keys in localStorage or include them in source control.
- Do not use user-editable metadata for authorization.
- No database, storage, role, company or vacancy writes are performed by this module.

## Verification

Run:

```sh
node --test tests/foundation-client.test.mjs
```

The tests use synthetic keys and a stub SDK factory. They do not contact Supabase and do not constitute browser, database, RLS or end-to-end acceptance.

## Next step

After the owner approves the SDK delivery and configuration mechanism, inject the actual public configuration and official SDK factory into a development-only browser test page. Then test session restore, sign-in, sign-out, reload and cross-account denial before connecting employer company selection and private draft creation.
