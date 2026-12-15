# DEV-120.9 — Isolated RLS preflight hardening

**Project:** PkaaJobs  
**Branch:** `pk-jobs-dev-120-9-preflight-hardening`  
**Base:** `pk-jobs-dev-120-8-isolated-rls-preflight`  
**Change type:** Narrow fail-closed validation correction

## Finding

Review of the exact DEV-120.8 source found that the project-reference guard compared the untrimmed input against the shared Foundation project reference. A whitespace-padded value for the shared project could therefore evade that one comparison, even though empty-value validation already trimmed whitespace.

## Correction

The validator now compares `projectRef.trim()` with the prohibited shared Foundation reference. It does not normalize or rewrite the value used by any connection (the utility still makes no connection). A regression test covers the whitespace-padded shared project reference.

## Verification

Run with Node.js:

```sh
node --test tests/assert-isolated-supabase-target.test.mjs
```

Expected result: **9 passed, 0 failed**.

The CLI must also be run with an empty environment and exit non-zero. These checks validate local logic only; they do not establish provider metadata authenticity or database isolation.

## Boundary and remaining blockers

- No Supabase connection, SQL, Auth, Storage, fixture, migration, policy or Netlify operation is performed.
- The preflight still depends on operator-supplied metadata and does not cryptographically attest its origin.
- Foundation's shared main branch remains prohibited; no disposable database target has been established.
- Original migration SQL source remains unrecovered. No schema reconstruction or migration replay is authorized by this work.
- The 18-case PostgreSQL RLS acceptance matrix remains unexecuted.
- No production website changes, deployment, merge, deletion or expenditure occurred.
