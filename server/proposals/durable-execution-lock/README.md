# C07 durable execution lock

**Product execution remains on hold.** This directory contains an isolated PkaaJobs proposal. The only protected operation writes a marker to a disposable PostgreSQL 16 database. The module has no product route, Git writer, CI dispatcher, scheduler, production migration or release switch.

## Run the checks

The existing C07 workflow uses Node.js 20. Run the dependency-free tests from the repository root.

```sh
node --test server/proposals/durable-execution-lock/durable-execution-lock.test.mjs server/proposals/durable-execution-lock/postgres-store.unit.test.mjs
```

The PostgreSQL job supplies the test-only `pg` client, the disposable service and `C07_TEST_DATABASE_URL`. It runs the following command.

```sh
node --test server/proposals/durable-execution-lock/postgres-store.integration.test.mjs
```

Use a fresh, empty, disposable CI database for each run. The suite accepts only the test role and database at 127.0.0.1 port 5432. It installs `postgres-schema.sql` there and exercises one synthetic policy. The service is destroyed after the job. A missing database URL skips the database suite and provides no qualification evidence.

## Design and review boundaries

- `durable-execution-lock.mjs` snapshots actor and handle fields before awaiting authorization. The policy callback receives the operation and requested bounds. The store must supply the expiry timestamp and a positive safe integer fence. A handle alone grants no authority.
- `postgres-store.mjs` provides generic scoped admission. The first successful reservation fixes the per-scope limit. The public store rejects the reserved synthetic writer scope. Only the synthetic gate has a decision policy and lifecycle journal. The generic store alone does not enforce C07 governance.
- `postgres-lease.mjs` shares transactions between the two paths. A scope advisory lock serializes admission under READ COMMITTED. A row lock precedes the expiry predicate. Fences come from one non-cycling PostgreSQL sequence. Gaps after rollback are expected. Takeover refreshes the acquisition time.
- `synthetic-writer.mjs` accepts an injected test identity resolver. A single locked policy row selects a synthetic principal, independent controller, work package, decision, repository, branch, exact SHA and purpose. Mutable observed branch and SHA represent the repository in the fixture. Only the controller can revoke a specific generation, including during suspension. The gate never seeds its own policy. No real principal is designated.
- A duplicate request ID cannot commit a second marker. The journal records outcomes, identity, policy, observation, timestamps and fencing generation without storing the bearer token. The fence is the public lease identifier. Expiry is recorded on replacement. Malformed inputs can fail before a transaction. A storage outage cannot guarantee a denial record in that same store.

### Expiry and recovery

Each mutation is staged inside a savepoint. After staging the effect and audit, the transaction compares the database clock with every applicable deadline at PostgreSQL precision. An expired grant, renewal, release, revocation or action is rolled back. A rejected synthetic request can then be journaled without committing its effect. A deferred constraint trigger on the disposable admission table checks the earliest applicable deadline again inside PostgreSQL during COMMIT. A known deadline rejection rolls back the entire transaction. The synthetic gate journals that denial in a separate transaction, which can itself fail if the database is unavailable. This check cannot guarantee when the commit becomes visible or when its response arrives. It cannot make an external write atomic with the database.

A missing or ambiguous COMMIT acknowledgement raises an error and discards the connection. Reconcile durable state before retrying. The tests drop a response after a real commit and replay the same marker ID. A lost acquisition response never authorizes a caller to proceed. Wait for verified expiry or a controlled revocation if ownership cannot be established.

### Evidence for independent review

| Control | Isolated exercise |
| --- | --- |
| Atomic admission | Independent pools compete for one resource and for a shared capacity limit. |
| Competing writers | Four attempts use one policy. Only one caller can hold the grant. |
| Stale ownership | Old fences, incorrect tokens, changed actions and replaced decisions cannot mutate the resource. |
| Recovery | Closing the owning pool leaves the lease active until expiry. A replacement receives a higher fence. |
| Authority | A different session cannot acquire, renew, release, act or revoke. Suspension blocks normal operations. |
| Drift | The gate compares six requested fields, then checks observed branch and SHA independently. |
| Audit | A new pool reads lifecycle events. An injected audit failure rolls back the marker. |
| Bypass simulation | Five channel labels exercise write, dispatch and rerun markers with missing, stale and valid handles. |

The timing regression blocks the target row and separately delays the transaction after its proposed audit insert. Twelve iterations each cover write, renew and release, including one delay of 2.5 seconds beyond expiry. Each case requires an unchanged expired lease, no committed marker and only a denial for the request. Seven additional cases delay COMMIT after the client check succeeds, covering acquisition, write, renew, release, revoke, dispatch and rerun. Each requires the database constraint to reject the commit and preserve the previous state. An admission attempt can lose before expiry and a renewal can lose just after it. That ordering requires proof of expiry and immediate recovery with a higher fence.

### Outstanding acceptance

The synthetic fixtures cannot prove actual host permissions, real Git or CI enforcement, trusted identity and head observation, audit tamper resistance, network partition behavior, server restart or crash during COMMIT. A fresh pool is a client restart only. Independent technical acceptance, verified governance and a separate formal release are required before any product use. Keep this proposal unregistered.
