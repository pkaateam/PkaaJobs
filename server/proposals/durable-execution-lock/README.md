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

### D06 failure recovery and independent observations

The existing isolated push and PR job also runs `failure-recovery.mjs`. A new test-only PostgreSQL 16 process uses the job's cached image and an anonymous data volume. The fixture checks the runner, repository, event and branch. It publishes a random loopback port, validates its container ID and ownership label before interruption, and removes that container and volume on completion. It never targets the workflow service or an externally supplied connection. No credentials from a product are needed.

The client calls the public synthetic writer. A separate read-only session checks the effect table, acceptance and denial events, current leases and server transaction state. It does not use internal lease helpers. D06 requires six scenarios.

| Interruption or check | Required observation |
| --- | --- |
| TCP cut after staging | The disconnected transaction leaves no effect or false acceptance. One reconciled retry succeeds. |
| TCP cut after commit | The original client sees a transport error. Another session observes one committed effect. Replay cannot duplicate it. |
| Crash during COMMIT | A test-only deferred barrier and the server activity view establish the transaction is blocked inside COMMIT before the abrupt stop. Recovery retains earlier commits and discards the blocked change. |
| Crash before client acknowledgement | Another connection sees the commit before the stop. Recovery retains the marker and acceptance, then rejects replay. |
| Recovery and fencing | Both restarts preserve the cluster identity and show write-ahead log recovery. Expiry admits one of four clients with a higher fence and denies the old holder. |
| Synthetic route matrix | A read-only observer reconciles each of five channel labels and three marker types. Missing, stale, unauthorized and wrong-revision requests are denied. A valid request succeeds once and a replay is denied. |

A skipped recovery test is missing evidence. A process crash on a single disposable server does not simulate volume loss or multi-host failover. Socket cuts test interrupted transport. They do not cover a sustained partition. No real Git push, workflow dispatch or rerun is performed by the synthetic writer. A separate database session establishes an independent observation of committed state. It does not confer reviewer approval.

### D07 synthetic evidence integrity

The proposal-only schema adds a unique accepted-effect request index and two
deferred, reciprocal constraint triggers. A marker and its single acceptance
must have the same request ID, fence and operation, with matching recorded
principal, synthetic purpose, observed branch/SHA and lease deadline.
The gate still performs its existing policy and lease checks. UPDATE, DELETE
and TRUNCATE of either evidence table are rejected by statement triggers;
new denials remain appendable without duplicating the historical acceptance.

The existing PostgreSQL qualification suite now tests ordinary SQL attempts
to commit marker-only, acceptance-only, wrong-fence, wrong-operation,
wrong-observation, wrong-principal and expired-acceptance pairs. A separate
session verifies rolled-back rows never become visible, duplicate acceptance
is rejected, six rewrite attempts fail, and a normal effect plus repeat
denials remains correlated. D06 recovery tests remain mandatory unchanged.

These constraints protect against partial writes and ordinary DML rewrites.
They are **not privileged tamper resistance**: a schema owner could change or
disable constraints, or fabricate both matching rows. Trusted identity,
restricted database capabilities, independent tamper-evident retention, and
real action-boundary enforcement remain release prerequisites. No external
writer, scheduler or CI dispatcher is added.

### D08 least-privilege synthetic evidence observer

Three security-barrier views expose only allowlisted receipt, lifecycle and
current writer lease fields. None expose the bearer lock token or the complete
raw binding. The proposal revokes PUBLIC access to its schema, tables/views
and sequences. No product identity or default reviewer grant is installed.

In the disposable PostgreSQL job, a freshly generated nonsuperuser LOGIN
receives schema USAGE and SELECT on the three views only. A separate authenticated
connection (not an owner connection using SET ROLE or a read-only transaction
flag) reconciles a committed receipt, replay denial and lease release. The test
requires fourteen direct reads, mutations, DDL and role elevation attempts to
fail with insufficient privilege; its temporary login and grants are removed.

The reader does not grant or revoke locks and is not the independent human
reviewer. The trusted writer and privileged database owner remain in the
synthetic test boundary. Production role provisioning, downstream resource
fencing, independent tamper-evident storage and sustained network partition
qualification remain outstanding. Product execution remains on hold.

### D09 sustained TCP partition and bounded database transactions

The shared transaction primitive sets local server limits before acquiring
admission locks: five seconds idle-in-transaction, ten seconds lock wait, and
fifteen seconds statement execution. Setting any limit unsuccessfully fails
closed before admission. The pool must still provide bounded connection and
client query handling; server deadlines cannot guarantee a reply over a broken
network.

The private D06 container also serves a loopback byte-dropping proxy which
keeps the client socket open during a partition. The two new scenarios cover
a bidirectional partition before COMMIT and a server-to-client partition
after a visible commit. Direct observation verifies server idle timeout
releases the uncommitted transaction, a committed receipt survives lost
acknowledgement, one of four contenders obtains a higher fence after expiry
while the link is still partitioned, and the previous holder and committed
request replay cannot duplicate effects. No firewall or external network is
changed. The test is one isolated cluster, not multi-host database failover.

### D10 independent signed evidence checkpoint

A restricted login captures the allowlisted event and receipt views in one
consistent snapshot, preserving bigint IDs and microsecond timestamps as text.
An independently supplied Ed25519 key signs the SHA-256 digests and counts of
the ordered prefixes with a fixed domain and synthetic namespace. The verifier
uses a separately trusted public key and rejects malformed, missing,
reordered, altered or truncated history. Future legitimate appends retain a
valid prefix; the new suffix is not sealed until a subsequent checkpoint.

The D10 fixture fsyncs the anchor to a private temporary file outside the
audited disposable database. It verifies a legitimate append and then, only
inside the owned recovery container, temporarily disables the two append-only
triggers as its privileged owner to demonstrate detection of an edited actor,
a one-microsecond marker edit and an event deletion. The test restores the
rewritten records; the intentionally deleted synthetic event is discarded
with the private container. Guards are re-enabled in the same transactions.
The independent read login, temporary file and container are removed.

The signature proves consistency with an already trusted anchor, not the
truth of data before the anchor. A production reviewer must manage an
independent signing key and durable external anchor retention; a malicious
owner could fabricate an unsealed suffix or corrupt history before sealing.
No production retention service, credentials or release permission are added.

### D11 signed authority and fenced downstream synthetic resource

The optional signed-intent path maps preconfigured Ed25519 public keys to
synthetic principals and binds the signature to request ID, operation,
channel, six policy fields, requested lease duration and exact handle
(including the token digest). It rejects wrong keys, altered context,
expired claims and already accepted intent IDs. The database checks the
identity expiry and includes it in the staged and deferred COMMIT deadline.
Existing symbol identities are retained exclusively for earlier synthetic
tests. Signed requests require an independent head observer. The regression
uses a real temporary local Git repository; drift rejects the operation even
when the database's mock observation has not changed.

The downstream procedure consumes a committed synthetic receipt only
under the exact still-current policy, fence and receipt deadline. It locks
the same admission scope, persists a monotonic resource high-water fence and
one delivery per request, then sets the deferred database deadline guard.
EXECUTE is revoked from PUBLIC; the temporary downstream login has only
schema USAGE and EXECUTE, not direct table or policy access. Tests exercise
invalid/replayed signed intents, delayed proof expiry, actual local ref drift,
suspension, signed controller revocation, stale receipt rejection, duplicate
delivery rejection, higher-fence delivery, rollback of target and high-water on
a delayed COMMIT, and denied direct database access.
The temporary local repository and login are removed.

The downstream resource is a PostgreSQL marker, not GitHub or a product
executor. Its receipt is trustworthy only after confirmed COMMIT. An
independent head observation is not an atomic compare-and-set on an external
host; a real protected resource must enforce that condition itself. Actual
production identity/key provisioning, ref/host protection, historical
workflow permissions, multi-host failover and independent acceptance remain
separate release prerequisites.

### Outstanding acceptance

The synthetic fixtures cannot prove actual host permissions, real Git or CI enforcement, production identity and head observation, privileged production audit retention, multi-host failover or production crash recovery. A fresh pool alone is a client restart. D06 additionally exercises server process failure inside disposable CI. Independent technical acceptance, verified governance and a separate formal release are required before any product use. Keep this proposal unregistered.
