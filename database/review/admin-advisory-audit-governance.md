# ADM-R06-H02-B05 — Advisory acknowledgment privacy governance

Status: review proposal; Founder approval and final acceptance outstanding. Not a production migration or operational policy.

## Purpose and boundary
The rule-based advisory acknowledgment is an optional request record, not evidence of independent human review, a recruitment decision, consent, or an external AI interaction. Never use it to score candidates, employers, or administrators.

## Proposed retention
Retain 30 UTC calendar days including today. The private owner-only purge removes at most 500 rows per invocation, strictly before today minus 29 days. It returns only a count. The report remains limited to seven UTC calendar days. No schedule or automatic production deletion is enabled. A future authorized operator must verify the cutoff, run bounded batches, and verify backlog clearance; a skipped locked row is retried in a subsequent authorized batch. A zero result is not proof of clearance while concurrent locks exist.

## Access and data minimization
Only the administrator identity, fixed scope, UTC day and server timestamp are stored. Identity is derived on the server. No candidate records, CVs, advisory content, free text, targets, or recruitment decisions are collected. The report provides counts without identities, filters or exports. A small administrator population can still make aggregate counts inferable; do not publish or share outside authorized administration.

The purge has no public wrapper and no grants to anon, authenticated or service_role. It is security invoker, not a new elevated capability. No modifications to business decision audit, account controls, or Telegram/Founder Bot records.

## Governance gates
Before promotion, Founder must approve duration, deletion policy and authorized operator, including account erasure requests, documented exceptions, backups and restoration safeguards. Verify actual database role grants, existing access-gate and session behavior, browser runtime, and migration plan in a non-production environment. Verify backup retention separately; deletion from the active table does not guarantee erasure from backups or logs. Do not use this proposal as a claim of legal compliance. Do not change the production release gate or schedule cleanup before approval.

## Acceptance evidence
The rollback-only SQL and disposable PostgreSQL fixture test denied API roles, exact date boundary, 500-row cap, remainder cleanup, repeat invocation, preserved current report, and rollback. Source tests cover the absence of a public purge endpoint. Record exact revision and CI results separately. MDM mapping: data minimization, restricted access, human oversight, evidence-driven acceptance, Founder-controlled release, and zero additional infrastructure cost. Final authoritative MDM reconciliation remains a release prerequisite.

## I05-C — Privacy lifecycle readiness (review only)

The advisory-specific draft is recorded in admin-advisory-lifecycle-readiness.json. The 30-day period and 500-row limit remain proposals, not approved policy. Account erasure requires manual review of identity-linked acknowledgment records, applicable holds and exceptions, authorization, and separate backup and log disposition. Do not claim complete erasure from active-row removal or disposable fixture cleanup. Restored copies require a separate approved reconciliation before any operational use. No operator is appointed, no deletion is enabled, and no hosted recovery is approved. Keep the existing production gate disabled. Do not alter business audit or Founder Bot records. The platform retention register remains a separate draft; this scoped record does not approve it.
