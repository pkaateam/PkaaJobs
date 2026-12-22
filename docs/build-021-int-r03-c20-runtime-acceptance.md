# INT-R03-C20 — disposable runtime acceptance development

2026-12-17 Cambodia. Parent C19: 324a2581581e91f65cb525fe2a0e5dcc4dce36da. GitHub C17 and main unchanged (8dec6662e451ced810c4c6208d35c017f70ce503 and 40964a2e3626989644cb0fca312ddcf05b173553). Prior C17 run 49987513674: three successful jobs, scoped to C17 only.

## Actual delivered acceptance code

- Native Chromium DOM scenario uses the real tracker and exact microsecond/UUID ordering helper, not a stub. Exercises participant authorization, pending revoke, invalid received ordering/cursor, retry and filter recovery using a synthetic API.
- A separate real-runtime runner uses the existing reviewed Foundation schema only on a dedicated, marked, empty disposable Supabase stack. It requires real password sign-ins, verified exact roles, synthetic application submission using the existing atomic PDF RPC, employer status update, participant history, unrelated read denial, private PDF byte verification, fresh session persistence, and synthetic cleanup.
- Full-page native Auth scenario derives from the exact accepted candidate-browser harness. It preserves original real host hooks, loopback HTTP/CSP and browser teardown, substituting only scenario and success label. It exercises actual candidate, employer and unrelated participant login, default application history, account reset, refresh and logout. The existing captcha fixture substitution remains local and is not production CAPTCHA acceptance.
- Actual PostgreSQL custom-format **data** archive of the three synthetic recruitment tables, checksum/tamper rejection, exact row restore, unchanged structural policy/constraint/ACL comparison, real post-restore participant access, and cleanup. This is a scoped data restoration drill, not a whole-instance physical disaster recovery or production backup.
- No changes to application host, Foundation SQL, existing tests or Founder Bot. No new automatic CI workflow.

## Execution gates and prerequisites

Use the existing authorized isolated stack provisioning approach, never a hosted Supabase database. Runner requires genuine GitHub Actions on the explicitly authorized C20 branch `refs/heads/develop/int-r03-c20-runtime-acceptance`, matching GITHUB_SHA, explicit `PK_C20_RUNTIME_OPT_IN=isolated-recruitment-recovery-only`, existing native Auth opt-in, owner-controlled `pkaa-c20-runtime` Docker network bound only to loopback, exactly one database container, reviewed empty Foundation and private marker. Service status JSON must contain exact loopback URLs and disposable keys, never hosted credentials. Operator must approve billing/runtime isolation and arrange disposable stack setup and teardown; the new runner does not provision or destroy the stack itself. Do not spoof CI variables or repurpose another workstream's stack. Run from the exact clean revision:
- `node scripts/int-r03-c20-local-preflight.mjs` (read-only capability probe).
- `node --test tests/int-r03-c20-*.test.mjs`
- `python tests/int-r03-c20-native-tracker.py` with the actual available Chrome binary.
- On the authorized marked stack only: `node tests/int-r03-c20-real-recruitment.mjs "$status_file" "$container"`. Stop and destroy the owned disposable stack after any failed or incomplete cleanup.

## Current execution disposition

Local Chromium wrapper exits 127 because executable is missing, Playwright imports, Docker/Supabase/psql not present and no local Docker socket. Browser attempt fails at launch. Direct real-runtime attempt correctly refuses before network or database access because this is not authorized disposable CI. New real-runtime and native scenarios are implemented but not validated in their intended runtime; no current real Auth, database, physical archive, full native-browser or storage acceptance claim. Offline guards, scenario compilation and Foundation reference validation are separately recorded. Broad current-tree historical assertions remain separate from exact historical accepted evidence.

MDM: repository traceability preserves the original 101 milestone IDs; Foundation reference checker validates 25 tables, 52 function fingerprints, 22 triggers, 77 policies, 79 ACL objects and four buckets. This is a reference-only verification and not an approved authoritative master version. Connected Drive MDM lookup located the 12 Dec handoff and group registers; targeted Gmail search yielded no approved MDM/billing/isolation evidence. No production schema query or approval assumed. Full BUILD-021/INT-R03 acceptance remains OPEN. No push, hosted run, merge, migration, deployment, live notifications or infrastructure cost.
