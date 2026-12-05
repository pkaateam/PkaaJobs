# PkaaJobs V1.0 — Communication release and rollback checklist

Status: REVIEW ONLY / NOT READY. Branch: develop/build-006-authentication.
No hosted changes, paid infrastructure, merge, deployment, or protected account actions authorized.

## Verified isolated quota and native website milestones — 5 December 2026 (Cambodia time)

Exact revision `5f83f077dd2dc1ef178f83836cb9d82cf673eb77`:
- Authentication verification: https://github.com/pkaateam/PkaaJobs/actions/runs/47394984871 — success.
- Isolated Supabase runtime: https://github.com/pkaateam/PkaaJobs/actions/runs/47394984751 — success.
- Exact layout acceptance: https://github.com/pkaateam/PkaaJobs/actions/runs/47394985101 — success.

The isolated PostgreSQL quota acceptance confirmed concurrent final daily reservations, cross-session and cross-operation enforcement, HTTP 429 without block-state changes, moderator read/write bucket separation, unchanged moderation audit after denial, and independent minute/day rollover with backward-clock refusal. The static tests confirmed admission rollback and commit-before-business ordering. These satisfy the isolated quota-boundary evidence, not hosted capacity, alerting, or approved production limits.

Exact revision `2bd818366c87c9faaf616a145000297184c7feb9` passed authentication (47452893404), runtime (47452893267), and layout (47452893328). Subsequent native website runtime evidence:
- https://github.com/pkaateam/PkaaJobs/actions/runs/47453343279 — success at `8b6ab7988fcf1e6e437926de9d64caa5563aef96`: actual website sign-in, scoped inbox and thread retrieval, role isolation, logout and disposable participant session rotation.
- https://github.com/pkaateam/PkaaJobs/actions/runs/47453513957 — success at `b2cd4b7e566d806f73d9c2fd9c047d4efdd03e58`: additionally verifies dashboard close/reopen cleanup. Authentication/layout cancelled on both these revisions.

Later acceptance exposed a terminal-application composer defect and an injected fixture reload assertion defect. Corrections are committed, but require new successful CI; do not treat earlier successful journeys as proof of those changes. CR-05 remains open for active native website submission/recovery, native moderation, and exact-revision acceptance. CR-01 remains open for the current branch head.

## Durable admission evidence update — 5 December 2026 (Cambodia time)

Exact revision `ce9080ed319226c76a962b8d3f920bb4040b2f7a`:
- Isolated Supabase runtime: https://github.com/pkaateam/PkaaJobs/actions/runs/47392103557 — success.
- Authentication verification and exact layout acceptance were cancelled for this revision; CR-01 is not satisfied on this SHA.

The tested local runner installs the communication-admission review SQL after the session-lock fragment and explicitly selects durableAdmission: true instead of the permissive callback. The runtime log confirms authenticated desktop/mobile conversation retrieval and read confirmation, receipt owner isolation, interrupted-response recovery across a real document reload, candidate block/unblock/report, moderator review/audit and independent persisted state verification. These real-provider journeys therefore passed through durable admission in the isolated environment. This does not certify the separate synthetic admission transaction regressions, the concurrent quota boundary tests, minute/day rollover, hosted rate limits or production capacity; each requires its own completed evidence.

The proposed fixed UTC quotas remain unapproved for production. No automatic deletion, notification delivery, release gate activation or hosted migration is authorized. CR-04 and CR-06 remain open for full quota/operations acceptance and hosted configuration, and CR-05 remains open for full native website Auth plus communication integration.

## Latest verified communication acceptance — 4 December 2026

Exact tested revision `f355d0eabf10b7b889e29ccda8efe5576f952e5b`:
- Authentication verification: https://github.com/pkaateam/PkaaJobs/actions/runs/47389294839 — success.
- Isolated Supabase runtime: https://github.com/pkaateam/PkaaJobs/actions/runs/47389294490 — success.
- Exact layout acceptance: https://github.com/pkaateam/PkaaJobs/actions/runs/47389294446 — success.

Real provider-issued synthetic sessions, scoped database connections and the actual communication handlers passed browser integration at 1440px and 390px. The active mobile scenario recorded one employer message, deliberately interrupted the response after commit, reloaded the actual browser document, recovered the receipt without resubmission, confirmed incoming read state, blocked/unblocked, reported and resolved the report with audit evidence. Independent server-side checks confirmed persisted message history, zero unread count, removed block and matching audit. Real provider logout removed the scoped Auth session and denied seven restricted requests without changing history or block state. Negative permission errors are expected for denial cases.

This is isolated fixture acceptance, not a hosted deployment or full website authentication test. The browser bridge injects genuine synthetic credentials; the host website's login, role selection and gated workspace integration are not exercised together with these communication handlers. The fixture admission callback is permissive, so durable admission and quota/availability operations remain release blockers. The exact revision satisfies CR-01; subsequent changes require exact-revision reruns.

## Verified integrated acceptance — 4 December 2026

Exact tested revision `d6b0577d0435a2b4150c0694be29ab4e2b6e0f77`:
- Authentication verification: https://github.com/pkaateam/PkaaJobs/actions/runs/47374943778 — success.
- Isolated Supabase runtime: https://github.com/pkaateam/PkaaJobs/actions/runs/47374943629 — success. Actual provider-issued synthetic credentials, separate dedicated database logins, historical conversation and moderator evidence, denied direct REST access, message recording, receipt lookup, thread retrieval, explicit read markers, read replay, invalid and foreign marker denial, unread count and message history preservation. Expired session denied six restricted requests; no message or block recorded and fixture expiry restored.
- Exact layout acceptance: https://github.com/pkaateam/PkaaJobs/actions/runs/47374943612 — success.

The read-marker permission issue is resolved in this tested revision through the narrow existing private routine; direct marker INSERT is revoked for participant capability and API roles retain no execution path. SQLSTATE 42501 in the negative tests is expected denial, not a failed acceptance.
These results satisfy the exact-revision CI portion of CR-01 for this SHA only. They are not a deployment approval. At that earlier revision, browser transport and real provider logout remained unverified; the newer evidence above supersedes those limitations for the isolated bridge. CR-02 through CR-08 remain open as specified below. Re-run all required checks on any later candidate SHA, including documentation changes.

## Evidence baseline
Exact revision 1d37c74fb72991cf3c6dd8d07a8e272f1618e20a:
- Authentication verification: https://github.com/pkaateam/PkaaJobs/actions/runs/47358070132 — success, including PostgreSQL communication multi-connection and capability checkout checks.
- Isolated Supabase runtime: https://github.com/pkaateam/PkaaJobs/actions/runs/47358069991 — success for existing isolated workflows, not proof of hosted communication.
- Exact layout acceptance: https://github.com/pkaateam/PkaaJobs/actions/runs/47358070259 — success for that revision.
- Subsequent communication browser fixture introduced at ff5808c17a5468a11947cee3503ec5313a28c9c2. Layout run 47364157447 cancelled; communication browser step skipped. Do not treat as passed.
- Candidate revision must be frozen and all required evidence repeated against that exact SHA.

## Configuration and release blockers

| Gate | Required evidence | Disposition |
| --- | --- | --- |
| CR-01 source and CI | Exact SHA, authentication, isolated runtime and layout including communication Chromium scenarios | Passed for recorded SHA; open for any new SHA |
| CR-02 account gate | Approved active-session/account predicate, verified credential issuer/audience/signature/expiry and actual session revocation, no activation of protected suspension | Isolated expiry/logout passed; hosted approval/configuration open |
| CR-03 database cutover | Review-only SQL compiled and tested; dependency order, permissions inventory and provider compatibility verified; dedicated roles, no broad grants or API membership | Isolated cutover passed; open for hosted |
| CR-04 connection and admission | Separate server-only login identities, pinned physical connections, least privilege, role guard, durable rate admission, verified role selection and secret management | Isolated connection guard, real-provider durable admission and quota boundaries passed on recorded revisions; hosted role/secret configuration and capacity verification open |
| CR-05 real end-to-end | Real isolated Auth + real communication HTTP + database roles + website mounted with explicit fixture-only gates; all three roles, cross-role denial and logout cleanup; browser mobile/desktop | Isolated bridge and historical native website authentication/inbox passed on recorded revisions; current lifecycle corrections, active native writes and moderation remain open |
| CR-06 safety and privacy | Explicit approved retention, reporting and incident handling, uncertain-send reconciliation across reloads, block/send races, session revocation, audit privacy, limits and abuse monitoring | Isolated recovery, moderation and revocation passed; retention/incident policy and monitoring open |
| CR-07 operations | Restore drill, measured recovery time, rollback rehearsal, availability and quota verification, incident contact | Open |
| CR-08 release decision | Founder-approved exact SHA and explicit deployment/cutover authorization; no silent beta or scope omission | Open |

## Proposed sequencing (not executable deployment instructions)

1. Freeze the exact candidate and record the required workflow results and scope. Verify that all communication and protected suspension gates are closed in the checked source.
2. Rehearse the complete sequence on an isolated environment only: application-messaging.sql, communication-direct-access-barrier.sql, communication-server-capabilities.sql, communication-scoped-locks.sql, communication-session-locks.sql, communication-admission.sql. The approved account-gate dependency must be independently verified before the last step; the review proposal is not a hosted migration. Do not restore browser grants to resolve a failed adapter.
3. Review privilege and function ownership inventories and explicit deny tests. Dedicated login roles must be distinct and limited to their assigned NOLOGIN capability. Do not use a service-role key or database owner connection. No credentials in source, logs or browser configuration.
4. Verify that the same physical connection carries verified role, transaction-local claims, locks, query results, and confirmed commit. Failed/uncertain connection operations must discard the connection. Verify role separation, admission and concurrency using actual server wiring, not a mocked transport.
5. Validate all user journeys in the isolated environment with generated synthetic identities. Dual-role users remain excluded from the website until server-side role selection is reviewed. No actual user data, paid services or external notifications in acceptance fixtures.
6. Obtain the founder's specific approval for the reviewed exact release and cutover; only then consider enabling the hosted gates, subject to all organization-wide release requirements.

## Rollback and failure handling

- If any gate is unconfirmed: keep all communication feature gates closed; do not attempt a hosted cutover.
- For a future approved cutover, first disable route admission and website entry points. Stop new writes and reconcile any in-flight/uncertain receipts. Preserve messages, read markers, reports, audit events and idempotency records.
- Revoke dedicated login access only through the reviewed change procedure after in-flight operations are resolved. Do not drop communication tables, erase audit records, re-enable legacy direct browser mutations, bypass RLS, or activate suspension controls as a workaround.
- Restore the previous approved application artifact and compatible configuration; independently verify recruitment, account login, notifications and administrator access. Database recovery must follow a rehearsed, separately approved restore plan; no blind reversal of schema or loss of newly committed messages.
- Record the exact revision, incident identifier, bounded diagnostic facts and owner decision. Never record raw tokens, report body, CV data or connection strings.
- Reopening requires renewed full acceptance and authorization, not only a green CI status.

## Acceptance interpretation

The offline Chromium scenario uses real DOM and synthetic API responses. The multi-connection PostgreSQL fixture executes review SQL against synthetic Auth records. The verified integrated runtime also uses a loopback Chromium communication bridge with real local provider Auth, restricted HTTP handlers and dedicated database connections. Existing full website authentication workflows still use communication gates disabled. The bridge is not proof of the full website path required by CR-05. No production readiness, formal MDM certification, external email/Telegram delivery, actual interview scheduling, or business/revenue acceptance is asserted.
