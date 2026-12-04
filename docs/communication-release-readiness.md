# PkaaJobs V1.0 — Communication release and rollback checklist

Status: REVIEW ONLY / NOT READY. Branch: develop/build-006-authentication.
No hosted changes, paid infrastructure, merge, deployment, or protected account actions authorized.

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
| CR-01 source and CI | Exact SHA, authentication, isolated runtime and layout including communication Chromium scenarios | Open for current SHA |
| CR-02 account gate | Approved active-session/account predicate, verified credential issuer/audience/signature/expiry and actual session revocation, no activation of protected suspension | Open |
| CR-03 database cutover | Review-only SQL compiled and tested; dependency order, permissions inventory and provider compatibility verified; dedicated roles, no broad grants or API membership | Open for hosted |
| CR-04 connection and admission | Separate server-only login identities, pinned physical connections, least privilege, role guard, durable rate admission, verified role selection and secret management | Open |
| CR-05 real end-to-end | Real isolated Auth + real communication HTTP + database roles + website mounted with explicit fixture-only gates; all three roles, cross-role denial and logout cleanup; browser mobile/desktop | Open |
| CR-06 safety and privacy | Explicit approved retention, reporting and incident handling, uncertain-send reconciliation across reloads, block/send races, session revocation, audit privacy, limits and abuse monitoring | Open |
| CR-07 operations | Restore drill, measured recovery time, rollback rehearsal, availability and quota verification, incident contact | Open |
| CR-08 release decision | Founder-approved exact SHA and explicit deployment/cutover authorization; no silent beta or scope omission | Open |

## Proposed sequencing (not executable deployment instructions)

1. Freeze the exact candidate and record the required workflow results and scope. Verify that all communication and protected suspension gates are closed in the checked source.
2. Rehearse the complete sequence on an isolated environment only: application-messaging.sql, communication-direct-access-barrier.sql, communication-server-capabilities.sql, communication-scoped-locks.sql, communication-session-locks.sql. The approved account-gate dependency must be independently verified before the last step; the review proposal is not a hosted migration. Do not restore browser grants to resolve a failed adapter.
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

The offline Chromium scenario uses real DOM and synthetic API responses. The multi-connection PostgreSQL fixture executes review SQL against synthetic Auth records. Existing isolated Supabase runtime tests exercise real local Auth/REST/Storage and browser workflows with separate communication gates disabled. These complementary results are useful but not a substitute for CR-05. No production readiness, formal MDM certification, external email/Telegram delivery, actual interview scheduling, or business/revenue acceptance is asserted.
