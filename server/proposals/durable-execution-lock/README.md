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


## Adapter qualification checklist (C07-VER-03.2)

A future adapter is not qualified by implementing the method names alone. It must provide evidence for each invariant below in an explicitly approved, isolated test environment:

| Invariant | Required storage behavior | Required qualification evidence |
| --- | --- | --- |
| Per-resource exclusivity | Competing acquisitions for the same key serialize atomically; at most one active owner is committed. | Two or more independent clients/processes race on the same key; exactly one acquisition succeeds. |
| Admission capacity | The active-count check and reservation happen in one atomic transaction for the applicable admission scope. | Independent clients race on different keys at the capacity boundary; committed active count never exceeds the limit. |
| Fencing monotonicity | Every successful acquisition receives a strictly greater fencing token for its defined scope, including after expiry and process restart. | Concurrent and sequential reacquisition tests demonstrate no duplicate or decreasing token. |
| Lease expiry | Expiry decisions use one authoritative storage-side time basis and are part of the atomic predicate. | Boundary tests around expiry, including competing takeover attempts. |
| Ownership / stale handles | Renew and release compare key, actor, opaque token, fencing token, and valid lease state atomically. | Old owner attempts renew/release after takeover; replacement ownership remains unchanged. |
| Renewal race | Renewal and takeover cannot both commit based on the same prior lease state. | Independent clients race renewal against expiry/takeover; only a state consistent with the serialized transaction order is committed. |
| Restart / durability | Committed ownership and fencing state survive client and service process restarts. | Restart tests against the isolated durable service, with persisted state inspected using approved read-only evidence. |
| Failure handling | Transaction aborts, timeouts, and ambiguous responses do not silently grant ownership. | Fault-injection tests demonstrate fail-closed behavior and safe retry semantics. |

### Required design decisions before adapter implementation

- Define whether admission capacity is global, per scope, per tenant, or another explicit partition. The maxConcurrent argument must map to a single documented atomic admission boundary.
- Define fencing-token scope and persistence. Tokens must not reset on process restart or be reused after lease expiry.
- Use authoritative storage time for expiry comparisons; do not rely on unsynchronized application host clocks for competing processes.
- Specify transaction isolation, uniqueness/constraint strategy, retry behavior, and handling of ambiguous commit outcomes for the chosen storage engine.
- Ensure downstream protected operations validate fencing tokens; issuing a token without enforcing it at the protected resource does not prevent stale workers from acting.

### Current evidence limitation

The synthetic fixture executes in one Node.js process and stores records in a JavaScript Map. Its Promise.all tests verify coordinator behavior under concurrent asynchronous calls, but the fixture's store methods perform synchronous in-memory mutations and do not simulate independent processes, database transaction isolation, network partitions, or durable commits. These tests must not be described as proof of storage-level concurrency safety.

No storage engine or isolated environment is selected or authorized in this milestone. Adapter implementation and live durability qualification remain blocked until that environment and its test boundaries are explicitly approved.


## C07-VER-04 — PostgreSQL adapter proposal

The isolated adapter is implemented in `postgres-store.mjs`. It accepts an injected `pg`-compatible pool and does not create connections, read environment variables, or apply schema changes. The proposal schema is in `postgres-schema.sql`; it is deliberately outside the application's migration directories.

### Transaction and admission model

- Admission capacity is **per scope**. The first acquisition persists `max_concurrent` for that scope; later calls with a different value fail with `AdmissionConfigurationError`. This prevents callers from raising their own admission ceiling.
- Every acquire, renew, and release transaction takes a transaction-scoped PostgreSQL advisory lock for the scope. Acquisitions therefore serialize capacity checks and reservations across independent database sessions.
- Active leases and lease expiry are evaluated with PostgreSQL `clock_timestamp()`; the application host clock is not authoritative for durable lease decisions.
- A PostgreSQL sequence allocates fencing tokens. Sequence values are non-transactional and may contain gaps; they are not reused after rollback or service restart.
- Renew and release compare scope, resource, actor, action, opaque token and fencing token. Expired or stale handles cannot change the current lease.
- Adapter operations own their transactions and always attempt rollback after a failed operation. A lost connection during COMMIT remains an ambiguous outcome; callers must not interpret a timeout as proof that acquisition failed or succeeded. Recovery must re-read authoritative state using the exact token and fencing token before retrying.

### Isolated PostgreSQL qualification

The GitHub Actions workflow now has a separate PostgreSQL 16 service job. It creates an ephemeral test database for the run and exercises independent pool connections for:
1. same-resource acquisition races;
2. per-scope admission capacity races across distinct resources;
3. immutable scope admission policy;
4. expiry takeover and higher fencing token;
5. stale-token renew/release rejection;
6. persistence of sequence state across a newly created pool.

This is isolated CI infrastructure, not the user's local PostgreSQL instance. The current development runtime does not have `psql`, `postgres`, Docker, or Podman available, so a local database qualification has not been performed here.

### Qualification boundary

The PostgreSQL tests provide database-session concurrency evidence in the ephemeral CI database. They do not establish behavior under real network partitions, forced server crash during COMMIT, multi-host clock/availability failures, or downstream fencing enforcement by a protected job resource. Those remain independent acceptance requirements. The adapter is still an isolated proposal and is not registered in application execution paths.


### Transaction failure checks

`postgres-store.unit.test.mjs` uses a controlled fake pool to verify that a failed transactional statement triggers rollback and connection release, and that a simulated connection loss at COMMIT is surfaced as an error rather than reported as a successful acquisition. This is fail-closed coordinator evidence only; it cannot determine whether a real server committed before a network failure. An ambiguous COMMIT must be reconciled by querying durable state with the exact acquisition token before any retry.
