# PkaaJobs V1.0 — Local Supabase release acceptance

Status: preparation only, 3 December 2026. No hosted project created. No production data, configuration, privileged credentials or real user accounts may enter the local fixture. Foundation has 63 recorded migrations at the read-only preflight; capture their reviewed schema effects before calling the local stack representative.

## Safe setup on Windows

1. Install Docker Desktop or another supported Docker-compatible runtime and a supported Supabase CLI. Verify `supabase --version`, `supabase init --help`, `supabase start --help`, and `supabase db dump --help`. See [current CLI setup](https://supabase.com/docs/guides/local-development).
2. Use a separate local acceptance work directory, not the production checkout. Run `supabase init` and `supabase start` there. Never link the acceptance work directory to Foundation.
3. Obtain a reviewed schema-only export through a separate read-only export workflow, or reconstruct from the approved migration history. Never export live data or Auth users, sessions, passwords, tokens, storage objects, secrets, or vault content. Inspect schema definitions for embedded sensitive literals, scheduled jobs, outbound calls and unsafe default grants before importing. The default CLI schema dump excludes managed Auth/Storage schemas; separately review custom policies and triggers, private buckets and extensions. See [CLI schema export](https://supabase.com/docs/reference/cli/supabase-config) and [local development workflow](https://supabase.com/docs/guides/local-development/cli-workflows).
4. Compare the 63 migration inventory and 16 function fingerprints to the local schema, check grants/RLS, configure private local buckets, disable outbound production integrations and mail. Do not apply the inactive account-access proposals or change production. Local mail is captured by Mailpit, per [Auth testing documentation](https://supabase.com/docs/guides/auth/testing-auth-flows).
5. Provision designated synthetic identities using local Auth's supported administration API, never direct edits of managed Auth tables. Assign exactly the expected application role via trusted local database provisioning, and verify each role. Test login through actual local Auth, not fabricated JWTs. Generate random passwords in memory. Use the existing dedicated email naming conventions. For Storage use two separate synthetic storage accounts. Never reuse production passwords, project keys or tokens. Store secrets only in process environment for the duration of a test, never Git.
6. Run existing acceptance harnesses with explicit local-only mode once implemented. The current harnesses accept only HTTPS hosted origins; do not remove that guard or mislabel local tests as hosted acceptance. Browser builds must be explicitly local-targeted and prevented from calling Foundation.
7. Validate exact schema, real HTTP outcomes, synthetic fixtures, audit behavior, three-language authenticated UI at desktop/mobile, Storage isolation, signed URLs and cleanup. Then review remaining hosted-only controls. Local success does not establish hosted CAPTCHA, email delivery, provider revocation, security plan features or production configuration.

## Release barriers

- Local stack has not been started in this development session; Docker and CLI availability on founder PC unverified.
- The complete reviewed schema bundle has not been captured or applied locally. 63 historical migration records are inventory, not a replay-ready export.
- Keep local HTTP support opt-in and hard-coded to loopback only, with no redirects, no hosted fallbacks and no credential logging.
- Keep account-access suspension/restoration and reconciliation previews disabled until provider acceptance passes.
- No new paid services or production writes. Do not use remote reset, push, schema sync or migration repair for this procedure.
