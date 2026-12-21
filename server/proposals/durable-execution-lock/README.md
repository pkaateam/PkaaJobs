# C07 — Durable Execution Lock (isolated implementation)

Status: isolated proposal implementation; not registered or connected to application execution paths.

## Security and execution boundaries
- Every acquire, renew, and release is gated by an injected authorization callback.
- Lock ownership is bound to the authenticated actor ID, scoped resource, action, opaque token, and monotonically increasing fencing token.
- Lease durations and admission limits are bounded and validated.
- Renew/release operations are conditional on the current owner, token, fencing token, and lease state.
- The module contains no database client, credentials, network calls, route registration, job dispatch, or production side effects.

## Durable adapter contract (mandatory before integration)
The store adapter must implement `tryAcquire`, `renew`, and `release` as atomic transactional operations against durable storage. `tryAcquire` must enforce both per-key exclusivity and the requested active-admission limit in the same transaction, and return a strictly increasing fencing token for each successful acquisition. `renew` and `release` must use compare-and-set predicates covering key, actor, opaque token, fencing token, and expiry. A process-local mutex or in-memory map is not an acceptable production adapter.

## Synthetic verification
Run with Node.js 20 or later:

```sh
node --test server/proposals/durable-execution-lock/durable-execution-lock.test.mjs
```

The test adapter is intentionally in-memory and synthetic. Passing these tests verifies the module's orchestration and stale-owner protections only; it does not prove database durability, cross-process atomicity, database isolation, deployment readiness, or production acceptance.

## Explicit non-goals
- No application integration or route registration.
- No schema, SQL, RLS, trigger, secret, or database changes.
- No production deployment, data mutation, or user-facing execution behavior.
- Product execution hold remains in force until independent technical acceptance and formal release.
