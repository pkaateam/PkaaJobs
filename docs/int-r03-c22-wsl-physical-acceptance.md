# INT-R03-C22 — physical integrated runtime acceptance

Parent: 2e8d009df6f646da44e9f3ee87eaf6f32c55807e (C21). The C20 CI-only entrypoints and exact historical tests are unchanged. No application host, database reference, production migration, alert delivery, infrastructure or Founder Bot changes. This local runner never claims GitHub CI identity or approves authoritative MDM.

## Operator-owned dedicated WSL2 execution

This is an independent local physical acceptance path, not a waiver of mandatory hosted exact-revision CI. It requires a dedicated WSL2 distribution and Docker daemon with **no existing containers**, no shared/Founder Bot services, default local Unix socket, unused local ports 54321–54329, Node, Python 3 with Playwright, a working Chromium/Chrome executable, and the previously pinned Supabase CLI 2.122.1. Local Docker images may need to be downloaded by the operator; no hosted service, account link, paid resource or deployment is created. Do not use Docker Desktop's shared daemon if it contains other projects. Do not reuse a production or other workstream's project, config, credentials or container. Do not emulate GitHub environment variables. If a prerequisite is missing, stop; this runner does not silently install software or substitute a fake runtime.

Use the delivered Git bundle (not the source-only ZIP) to preserve exact commit history, including the pinned historical native browser fixture. Verify the delivered SHA before execution:
```bash
git clone -b local/build-021-int-r03-c22 /path/to/PkaaJobs-INT-R03-C22.bundle pkaa-c22
cd pkaa-c22
git status --porcelain
git rev-parse HEAD
# Set SHA to the exact C22 commit printed in the delivery evidence, not an unreviewed revision.
export PK_C22_EXPECTED_SHA='<C22 full commit SHA>'
export PK_C22_LOCAL_OPT_IN=dedicated-wsl2-synthetic-only
export CHROME_BIN=/usr/bin/chromium
set -o pipefail
node scripts/int-r03-c22-wsl-acceptance.mjs | tee ../c22-physical.log
```

The guarded runner rejects external configuration or CI variables, runs the prior and new real Chromium synthetic DOM scenarios, verifies a dedicated local Docker daemon, creates a fresh disposable Supabase project and strictly loopback-published network, checks exact database/gateway membership, installs only the existing reviewed Foundation reconstruction in the fresh local fixture, and binds REST to the same local database by a random marker before creating synthetic accounts. The C20 native scenario is derived from its pinned exact historical source, replacing only the independent local authorization; original CSP, Auth, scenario and cleanup remain. The real runner adds owner-scoped preferences saved with all notification modes disabled, unrelated read/write denial, fresh-session persistence, and preference rows in the same physical PostgreSQL data archive. Existing application, history, private PDF, post-restore isolation, checksum and structural checks remain. No live messages are sent. No broader disaster recovery claim: data archive covers four synthetic tables, not a whole-instance backup.

The runner removes its marked disposable stack on normal completion or caught failure. On interrupted execution or failed cleanup, do not retry or reuse the isolated daemon until the operator has inspected and removed only the owned C22 project/network. The runner withholds raw provider output and deletes temporary credential JSON; fixed log phases are intentional.

## Evidence disposition
Cloud environment lacks Chromium runtime, Docker, PostgreSQL and Supabase CLI. WSL2 is not mounted/accessed from the cloud. Local authorization refusal is expected here. Code and synthetic guard tests are executed, but a real WSL2 run is not yet executed or certified. MDM schema reference/traceability alone is not authoritative approval. Hosted CI is held until actual billing/runtime isolation verification and authorized branch execution. Full INT-R03 remains open.
