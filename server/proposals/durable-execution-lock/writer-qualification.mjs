import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { SyntheticWriterGate } from "./synthetic-writer.mjs";
import { writerScope } from "./postgres-lease.mjs";

const binding = Object.freeze({
  repository: "synthetic/PkaaJobs", branch: "synthetic/review", baseSha: "a".repeat(40),
  decisionId: "synthetic-c07", packageId: "synthetic-lock", purpose: "write"
});
const session = Symbol("synthetic session");
const controller = Symbol("synthetic controller");
const identify = async key => key === session ? "synthetic-owner"
  : key === controller ? "synthetic-controller" : "synthetic-stranger";
const gateFor = pool => new SyntheticWriterGate({ pool, identify });
let serial = 0;
const request = (operation, handle, options = {}) => ({
  operation, handle, session, channel: "manual", binding, leaseMs: 30_000,
  requestId: `synthetic-request-${++serial}`, ...options
});

// Interpose only at the injected pg boundary. Real SQL still runs on one
// checked-out session, with all waits measured by the disposable database.
function intercepted(pool, query) {
  return gateFor({
    async connect() {
      const client = await pool.connect();
      return {
        query: (sql, params) => query(client, sql, params),
        release: destroy => client.release(destroy)
      };
    }
  });
}

export async function qualifyWriter(t, pools, url) {
  const [db, observer] = pools;
  const gates = pools.map(gateFor);
  const run = (...args) => gates[0].request(request(...args));
  const acquire = async options => {
    const grant = await run("acquire", null, options);
    assert.equal(grant.allowed, true);
    assert.ok(grant.handle.fencingToken > 0);
    return grant.handle;
  };
  const countEffects = async () => (await observer.query(
    "SELECT count(*)::integer AS n FROM c07_proposal.synthetic_effects"
  )).rows[0].n;
  const owner = async () => (await observer.query(
    `SELECT fencing_token, expires_at::text AS deadline, acquired_at::text AS acquired,
            expires_at > clock_timestamp() AS active
       FROM c07_proposal.execution_locks WHERE scope=$1`, [writerScope]
  )).rows[0];
  const release = async (handle, options) => assert.equal((await run("release", handle, options)).allowed, true);
  const deny = async (operation, handle, options) => assert.equal((await run(operation, handle, options)).allowed, false);

  await t.test("missing policy fails closed and one approved principal wins across four pools", async () => {
    assert.equal((await run("acquire")).reason, "no-policy");
    await db.query(
      `INSERT INTO c07_proposal.writer_policy
        (principal, controller, repository, branch, base_sha, decision_id, package_id,
         purpose, observed_branch, observed_sha, suspended)
       VALUES ('synthetic-owner','synthetic-controller',$1,$2,$3,$4,$5,$6,$2,$3,false)`,
      [binding.repository, binding.branch, binding.baseSha, binding.decisionId, binding.packageId, binding.purpose]
    );
    await deny("acquire", null, { session: "untrusted" });
    const contenders = await Promise.all(gates.map(gate => gate.request(request("acquire"))));
    const grants = contenders.filter(r => r.allowed);
    assert.equal(grants.length, 1);
    const { handle } = grants[0];
    const initial = await owner();
    for (const op of ["renew", "release", "write", "revoke"]) {
      await deny(op, handle, { session: "untrusted" });
    }
    await deny("revoke", handle);
    await deny("write", { ...handle, token: "different" });
    await deny("dispatch", handle);
    assert.deepEqual(await owner(), initial);
    assert.equal(await countEffects(), 0);
    await release(handle);
  });

  await t.test("all six bindings and independent branch and SHA observations are mandatory", async () => {
    const handle = await acquire();
    for (const key of Object.keys(binding)) {
      const wrong = { binding: { ...binding, [key]: "other" } };
      for (const op of ["acquire", "renew", "release", "write"]) {
        assert.equal((await run(op, handle, wrong)).reason, "binding-mismatch");
      }
    }
    for (const column of ["observed_branch", "observed_sha"]) {
      await db.query(`UPDATE c07_proposal.writer_policy SET ${column}='different'`);
      for (const op of ["acquire", "renew", "release", "write"]) {
        assert.equal((await run(op, handle)).reason, "head-drift");
      }
      await db.query("UPDATE c07_proposal.writer_policy SET observed_branch=branch, observed_sha=base_sha");
    }
    await db.query("UPDATE c07_proposal.writer_policy SET decision_id='synthetic-new'");
    const changed = { binding: { ...binding, decisionId: "synthetic-new" } };
    await deny("write", handle, changed);
    await deny("renew", handle, changed);
    await db.query("UPDATE c07_proposal.writer_policy SET decision_id=$1", [binding.decisionId]);
    assert.equal(await countEffects(), 0);
    await release(handle);
  });

  await t.test("suspension blocks effects and only the controller can revoke the current generation", async () => {
    const first = await acquire();
    const { handle } = await run("renew", first);
    assert.equal(first.fencingToken, handle.fencingToken);
    await db.query("UPDATE c07_proposal.writer_policy SET suspended=true");
    for (const op of ["acquire", "renew", "release", "write"]) {
      assert.equal((await run(op, handle)).reason, "suspended");
    }
    assert.equal((await run("revoke", { fencingToken: handle.fencingToken }, { session: controller })).allowed, true);
    await db.query("UPDATE c07_proposal.writer_policy SET suspended=false");
    const replacement = await acquire();
    assert.ok(replacement.fencingToken > handle.fencingToken);
    await deny("revoke", handle, { session: controller });
    for (const op of ["renew", "release", "write"]) await deny(op, handle);
    assert.equal((await owner()).fencing_token, String(replacement.fencingToken));
    await release(replacement);
  });

  await t.test("manual, scheduled, API, Git and automatic synthetic routes require a current fence", async () => {
    for (const purpose of ["write", "dispatch", "rerun"]) {
      await db.query("UPDATE c07_proposal.writer_policy SET purpose=$1", [purpose]);
      const options = { binding: { ...binding, purpose } };
      const old = await acquire(options);
      await release(old, options);
      const handle = await acquire(options);
      const start = await countEffects();
      for (const channel of ["manual", "scheduled", "api", "git", "automation"]) {
        const route = { ...options, channel };
        await deny(purpose, null, route);
        await deny(purpose, old, route);
        await deny(purpose, { ...handle, fencingToken: old.fencingToken }, route);
        const same = request(purpose, handle, route);
        const results = await Promise.all(gates.map(gate => gate.request(same)));
        assert.equal(results.filter(r => r.allowed).length, 1);
      }
      assert.equal(await countEffects(), start + 5);
      await release(handle, options);
    }
    await db.query("UPDATE c07_proposal.writer_policy SET purpose='write'");
  });

  await t.test("client loss preserves exclusion until expiry and leaves a higher, auditable replacement", async () => {
    const shortLived = new pg.Pool({ connectionString: url, max: 1 });
    let first;
    try {
      first = await gateFor(shortLived).request(request("acquire", null, { leaseMs: 500 }));
    } finally {
      await shortLived.end();
    }
    assert.equal(first.allowed, true);
    const old = await owner();
    await deny("acquire");
    await db.query("SELECT pg_sleep_until($1::timestamptz)", [old.deadline]);
    const next = await acquire();
    assert.ok(next.fencingToken > first.handle.fencingToken);
    assert.notEqual((await owner()).acquired, old.acquired);
    await deny("write", first.handle);
    await deny("renew", first.handle);
    await deny("release", first.handle);
    await release(next);
  });

  await t.test("provider and audit failures roll back effects, and lost commit responses cannot replay", async () => {
    const handle = await acquire();
    const initial = await countEffects();
    const attempt = request("write", handle);
    const unavailable = gateFor({ connect: async () => { throw new Error("offline"); } });
    await assert.rejects(unavailable.request(attempt), /offline/);
    const broken = intercepted(db, async (client, sql, params) => {
      if (sql.includes("INSERT INTO c07_proposal.writer_events")) throw new Error("journal unavailable");
      return client.query(sql, params);
    });
    await assert.rejects(broken.request(attempt), /journal unavailable/);
    assert.equal(await countEffects(), initial);
    const lost = intercepted(db, async (client, sql, params) => {
      const result = await client.query(sql, params);
      if (sql === "COMMIT") throw new Error("lost acknowledgement");
      return result;
    });
    await assert.rejects(lost.request(attempt), /lost acknowledgement/);
    assert.equal((await gates[1].request(attempt)).allowed, false);
    assert.equal(await countEffects(), initial + 1);
    await release(handle);
  });

  await t.test("an independently held row lock cannot extend renewal or release authority", async () => {
    for (const operation of ["renew", "release", "write"]) {
      const handle = await acquire({ leaseMs: 300 });
      const before = await owner();
      const blocker = await observer.connect();
      let attempt;
      let reachedRowWait = false;
      try {
        await blocker.query("BEGIN");
        await blocker.query(
          "SELECT 1 FROM c07_proposal.execution_locks WHERE scope=$1 FOR UPDATE", [writerScope]
        );
        const waiting = intercepted(db, async (client, sql, params) => {
          if (sql.includes("FROM c07_proposal.execution_locks") && sql.includes("FOR UPDATE")) {
            reachedRowWait = true;
            const pending = client.query(sql, params);
            try {
              const state = await blocker.query(
                "SELECT clock_timestamp() < $1::timestamptz AS live", [before.deadline]
              );
              assert.equal(state.rows[0].live, true);
              await blocker.query("SELECT pg_sleep_until($1::timestamptz)", [before.deadline]);
            } finally {
              await blocker.query("COMMIT");
            }
            return pending;
          }
          return client.query(sql, params);
        });
        attempt = await waiting.request(request(operation, handle));
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
      }
      assert.equal(reachedRowWait, true);
      assert.equal(attempt.allowed, false);
      assert.deepEqual(await owner(), { ...before, active: false });
    }
  });

  await t.test("36/36 delayed write, renewal and release attempts roll back after expiry", async () => {
    const initial = await countEffects();
    let delayed = 0;
    let priorFence = 0;
    for (let i = 0; i < 12; i++) {
      for (const operation of ["write", "renew", "release"]) {
        // A short grant can expire while a CI runner is setting up the
        // client, before the intended post-journal delay is even reached.
        // Allow setup time, then require proof of a live-to-expired crossing.
        const handle = await acquire({ leaseMs: 1000 });
        const label = `${operation} iteration ${i + 1}`;
        const atStart = delayed;
        assert.ok(handle.fencingToken > priorFence);
        priorFence = handle.fencingToken;
        const before = await owner();
        assert.equal(before.active, true, label + " expired before test setup");
        const slow = intercepted(pools[i % pools.length], async (client, sql, params) => {
          const result = await client.query(sql, params);
          if (sql.includes("INSERT INTO c07_proposal.writer_events") && params.at(-1) === "accepted") {
            const start = await client.query(
              "SELECT clock_timestamp() < $1::timestamptz AS live", [before.deadline]
            );
            assert.equal(start.rows[0].live, true, label + " expired before journal delay");
            const delay = delayed === 0 ? 2500 : 2;
            await client.query(
              "SELECT pg_sleep_until($1::timestamptz + $2 * interval '1 millisecond')",
              [before.deadline, delay]
            );
            const end = await client.query(
              "SELECT clock_timestamp() >= $1::timestamptz AS expired", [before.deadline]
            );
            assert.equal(end.rows[0].expired, true, label + " did not cross expiry");
            delayed++;
          }
          return result;
        });
        const attempt = request(operation, handle);
        assert.equal((await slow.request(attempt)).allowed, false);
        assert.equal(delayed, atStart + 1, label + " must pass the journal delay exactly once");
        assert.deepEqual(await owner(), { ...before, active: false });
        const { rows } = await observer.query(
          "SELECT outcome FROM c07_proposal.writer_events WHERE request_id=$1", [attempt.requestId]
        );
        assert.deepEqual(rows, [{ outcome: "lease-or-request-rejected" }]);
      }
    }
    assert.equal(delayed, 36);
    t.diagnostic("D10 observed all 36 live-to-expired crossings after the journal insert");
    assert.equal(await countEffects(), initial);
    const current = await acquire();
    assert.ok(current.fencingToken > priorFence);
    await release(current);
  });

  await t.test("the server rejects a delayed COMMIT after the last successful client check", async () => {
    const initial = await countEffects();
    for (const operation of ["acquire", "write", "renew", "release", "revoke", "dispatch", "rerun"]) {
      const purpose = ["dispatch", "rerun"].includes(operation) ? operation : "write";
      await db.query("UPDATE c07_proposal.writer_policy SET purpose=$1", [purpose]);
      const options = { binding: { ...binding, purpose } };
      const acquiring = operation === "acquire";
      const handle = acquiring ? null : await acquire({ ...options, leaseMs: 300 });
      const before = await owner();
      let waited = false;
      const delayed = intercepted(db, async (client, sql, params) => {
        if (sql === "COMMIT" && !waited) {
          const { rows: [guard] } = await client.query(
            `SELECT last_guard_deadline > clock_timestamp() AS live,
                    last_guard_deadline::text AS deadline
               FROM c07_proposal.admission_scopes WHERE scope=$1`, [writerScope]
          );
          assert.equal(guard.live, true);
          await client.query("SELECT pg_sleep_until($1::timestamptz)", [guard.deadline]);
          waited = true;
        }
        return client.query(sql, params);
      });
      const attempt = request(operation, handle, {
        ...options, session: operation === "revoke" ? controller : session,
        leaseMs: acquiring ? 300 : 30_000
      });
      assert.deepEqual(await delayed.request(attempt), { allowed: false, reason: "expired-at-commit" });
      assert.equal(waited, true);
      assert.deepEqual(await owner(), before ? { ...before, active: false } : undefined);
      const { rows } = await observer.query(
        "SELECT outcome FROM c07_proposal.writer_events WHERE request_id=$1", [attempt.requestId]
      );
      assert.deepEqual(rows, [{ outcome: "expired-at-commit" }]);
    }
    assert.equal(await countEffects(), initial);
    await db.query("UPDATE c07_proposal.writer_policy SET purpose='write'");
  });

  await t.test("a fresh pool reads correlated lifecycle events without the secret token", async () => {
    const handle = await acquire();
    await run("renew", handle);
    await release(handle);
    const fresh = new pg.Pool({ connectionString: url, max: 1 });
    try {
      const { rows } = await fresh.query(
        "SELECT * FROM c07_proposal.writer_events ORDER BY event_id"
      );
      for (const op of ["acquire", "renew", "release", "revoke", "write", "dispatch", "rerun"]) {
        assert.ok(rows.some(row => row.operation === op && row.outcome === "accepted"));
      }
      assert.ok(rows.some(row => row.operation === "expire" && row.outcome === "replaced"));
      assert.ok(rows.some(row => row.outcome === "unauthorized"));
      assert.ok(rows.some(row => row.outcome === "head-drift"));
      const events = rows.filter(row => row.fencing_token === String(handle.fencingToken));
      assert.deepEqual(events.map(row => row.operation), ["acquire", "renew", "release"]);
      for (const event of events) {
        assert.equal(event.actor_id, "synthetic-owner");
        assert.equal(event.binding.decisionId, binding.decisionId);
        assert.equal(event.binding.packageId, binding.packageId);
        assert.equal(event.binding.repository, binding.repository);
        assert.equal(event.binding.branch, binding.branch);
        assert.equal(event.binding.baseSha, binding.baseSha);
        assert.ok(event.recorded_at instanceof Date && event.lease_until instanceof Date);
      }
      assert.equal(JSON.stringify(rows).includes(handle.token), false);
    } finally {
      await fresh.end();
    }
  });

  // D07: exercise the database directly as well as the normal synthetic
  // gate. Even a buggy caller must not commit a partial or rewritten record.
  await t.test("D07 accepted evidence is atomic, uniquely correlated and append-only", async () => {
    const handle = await acquire();
    const good = request("write", handle);
    assert.equal((await gates[0].request(good)).allowed, true);
    const getEvidence = async id => (await observer.query(
      `SELECT
        (SELECT count(*)::int FROM c07_proposal.synthetic_effects WHERE request_id=$1) AS markers,
        (SELECT count(*)::int FROM c07_proposal.writer_events WHERE request_id=$1 AND outcome='accepted') AS accepted,
        (SELECT count(*)::int FROM c07_proposal.writer_events WHERE request_id=$1 AND outcome<>'accepted') AS denied`, [id]
    )).rows[0];
    assert.deepEqual(await getEvidence(good.requestId), { markers: 1, accepted: 1, denied: 0 });

    const { rows: [event] } = await observer.query(
      "SELECT * FROM c07_proposal.writer_events WHERE request_id=$1 AND outcome='accepted'", [good.requestId]
    );
    const marker = (client, id) => client.query(
      "INSERT INTO c07_proposal.synthetic_effects(request_id,fencing_token,operation) VALUES ($1,$2,'write')",
      [id, handle.fencingToken]
    );
    const acceptance = (client, id, patch = {}) => {
      const value = { ...event, ...patch };
      return client.query(
        `INSERT INTO c07_proposal.writer_events
          (actor_id, operation, channel, binding, observed_branch, observed_sha, fencing_token,
           lease_until, request_id, outcome)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,'accepted')`,
        [value.actor_id, value.operation, value.channel, JSON.stringify(value.binding),
          value.observed_branch, value.observed_sha, value.fencing_token, value.lease_until, id]
      );
    };
    const rejectCommit = async (id, stage) => {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await stage(client, id);
        // A separate session cannot see uncommitted evidence.
        assert.deepEqual(await getEvidence(id), { markers: 0, accepted: 0, denied: 0 });
        await assert.rejects(client.query("COMMIT"),
          error => error.code === "23514" && error.constraint === "c07_effect_journal_pair");
      } finally {
        try { await client.query("ROLLBACK"); } finally { client.release(); }
      }
      assert.deepEqual(await getEvidence(id), { markers: 0, accepted: 0, denied: 0 });
    };

    await rejectCommit("synthetic-d07-orphan-marker", marker);
    await rejectCommit("synthetic-d07-orphan-acceptance", acceptance);
    await rejectCommit("synthetic-d07-wrong-fence", async (client, id) => {
      await marker(client, id);
      await acceptance(client, id, { fencing_token: handle.fencingToken + 1 });
    });
    await rejectCommit("synthetic-d07-wrong-operation", async (client, id) => {
      await marker(client, id);
      await acceptance(client, id, { operation: "dispatch", binding: { ...event.binding, purpose: "dispatch" } });
    });
    await rejectCommit("synthetic-d07-drifted-observation", async (client, id) => {
      await marker(client, id);
      await acceptance(client, id, { observed_sha: "e".repeat(40) });
    });
    await rejectCommit("synthetic-d07-wrong-principal", async (client, id) => {
      await marker(client, id);
      await acceptance(client, id, { actor_id: "synthetic-stranger" });
    });
    await rejectCommit("synthetic-d07-expired-acceptance", async (client, id) => {
      await marker(client, id);
      await acceptance(client, id, { lease_until: new Date(0) });
    });

    const rejectStatement = async (sql, args = [], constraint = "c07_append_only", code = "23514") => {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await assert.rejects(client.query(sql, args),
          error => error.code === code && error.constraint === constraint);
      } finally {
        try { await client.query("ROLLBACK"); } finally { client.release(); }
      }
    };
    await rejectStatement(
      `INSERT INTO c07_proposal.writer_events
        (actor_id, operation, channel, binding, observed_branch, observed_sha, fencing_token,
         lease_until, request_id, outcome)
       SELECT actor_id, operation, channel, binding, observed_branch, observed_sha, fencing_token,
         lease_until, request_id, outcome FROM c07_proposal.writer_events
       WHERE request_id=$1 AND outcome='accepted'`,
      [good.requestId], "writer_events_one_accepted_effect", "23505");
    for (const table of ["synthetic_effects", "writer_events"]) {
      await rejectStatement(`UPDATE c07_proposal.${table} SET recorded_at=clock_timestamp() WHERE request_id=$1`, [good.requestId]);
      await rejectStatement(`DELETE FROM c07_proposal.${table} WHERE request_id=$1`, [good.requestId]);
      await rejectStatement(`TRUNCATE c07_proposal.${table}`);
    }

    // Denial records still append for repeated effects, without changing the
    // historical accepted row or allowing another marker.
    for (let i = 0; i < 2; i++) assert.equal((await gates[1].request(good)).allowed, false);
    assert.deepEqual(await getEvidence(good.requestId), { markers: 1, accepted: 1, denied: 2 });
    const { rows: [after] } = await observer.query(
      "SELECT * FROM c07_proposal.writer_events WHERE request_id=$1 AND outcome='accepted'", [good.requestId]
    );
    assert.deepEqual(after, event);
    await release(handle);
    const unmatched = await observer.query(
      `SELECT request_id FROM c07_proposal.synthetic_effects
        FULL JOIN (SELECT request_id, fencing_token, operation FROM c07_proposal.writer_events
          WHERE outcome='accepted' AND operation IN ('write','dispatch','rerun')) AS a
        USING(request_id,fencing_token,operation)
        WHERE synthetic_effects.request_id IS NULL OR a.request_id IS NULL`
    );
    assert.deepEqual(unmatched.rows, []);
    t.diagnostic("D07: seven commit rejections, duplicate acceptance and six rewrite attempts verified");
  });

  await t.test("D08 independent LOGIN observer can reconcile but cannot mutate or read secrets", async () => {
    // A new login in the fresh test service. A real authentication boundary:
    // no SET ROLE from the owner, no relying on default_transaction_read_only.
    // Generated SQL identifiers and password contain only safe hex characters.
    const role = "c07_observer_" + randomUUID().replaceAll("-", "");
    const password = randomUUID().replaceAll("-", "");
    assert.match(role, /^c07_observer_[a-f0-9]{32}$/);
    assert.match(password, /^[a-f0-9]{32}$/);
    const handle = await acquire();
    const accepted = request("write", handle);
    assert.equal((await gates[0].request(accepted)).allowed, true);
    assert.equal((await gates[0].request(accepted)).allowed, false);
    let created = false;
    let reviewer;
    const target = new URL(url);
    assert.equal(target.hostname, "127.0.0.1");
    assert.equal(target.port, "5432");
    assert.equal(target.pathname, "/c07_isolated_test");
    try {
      await db.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`);
      created = true;
      await db.query(`GRANT USAGE ON SCHEMA c07_proposal TO ${role}`);
      await db.query(`GRANT SELECT ON c07_proposal.observed_receipts, c07_proposal.observed_events,
        c07_proposal.observed_leases TO ${role}`);
      target.username = role;
      target.password = password;
      reviewer = new pg.Client({ connectionString: target.toString(), connectionTimeoutMillis: 2000 });
      await reviewer.connect();
      const { rows: [identity] } = await reviewer.query(
        `SELECT current_user AS role, session_user AS login, rolsuper, rolcreaterole, rolcreatedb,
                rolreplication, rolbypassrls, rolinherit
           FROM pg_roles WHERE rolname=current_user`
      );
      assert.deepEqual(identity, { role, login: role, rolsuper: false, rolcreaterole: false,
        rolcreatedb: false, rolreplication: false, rolbypassrls: false, rolinherit: false });
      assert.equal((await reviewer.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "off");
      const { rows: [receipt] } = await reviewer.query(
        "SELECT * FROM c07_proposal.observed_receipts WHERE request_id=$1", [accepted.requestId]
      );
      assert.equal(receipt.request_id, accepted.requestId);
      assert.equal(receipt.operation, "write");
      assert.equal(receipt.fencing_token, String(handle.fencingToken));
      assert.equal(receipt.actor_id, "synthetic-owner");
      assert.equal(receipt.decision_id, binding.decisionId);
      assert.equal(receipt.package_id, binding.packageId);
      assert.equal(receipt.observed_branch, binding.branch);
      assert.equal(receipt.observed_sha, binding.baseSha);
      const { rows: events } = await reviewer.query(
        "SELECT * FROM c07_proposal.observed_events WHERE request_id=$1 ORDER BY event_id", [accepted.requestId]
      );
      assert.deepEqual(events.map(e => e.outcome), ["accepted", "lease-or-request-rejected"]);
      const { rows: [lease] } = await reviewer.query(
        "SELECT * FROM c07_proposal.observed_leases WHERE fencing_token=$1", [handle.fencingToken]
      );
      assert.equal(lease.active, true);
      assert.equal(lease.actor_id, "synthetic-owner");
      for (const row of [receipt, ...events, lease]) {
        assert.ok(!Object.hasOwn(row, "lock_token") && !Object.hasOwn(row, "binding"));
        assert.equal(JSON.stringify(row).includes(handle.token), false);
      }

      // Even with a normal writable transaction, the independently authenticated
      // role has no base-table, sequence, policy, mutation or DDL capability.
      const attempts = [
        "SELECT * FROM c07_proposal.execution_locks",
        "SELECT * FROM c07_proposal.writer_policy",
        "SELECT * FROM c07_proposal.writer_events",
        "SELECT * FROM c07_proposal.synthetic_effects",
        "SELECT * FROM c07_proposal.admission_scopes",
        "SELECT nextval('c07_proposal.fencing_token_seq')",
        "INSERT INTO c07_proposal.synthetic_effects(request_id,fencing_token,operation) VALUES ('synthetic-d08-bypass',1,'write')",
        "UPDATE c07_proposal.writer_policy SET suspended=false",
        "DELETE FROM c07_proposal.writer_events",
        "TRUNCATE c07_proposal.synthetic_effects",
        "UPDATE c07_proposal.observed_events SET outcome='accepted'",
        "ALTER TABLE c07_proposal.writer_events DISABLE TRIGGER ALL",
        "CREATE TABLE c07_proposal.observer_bypass (n integer)",
        "SET ROLE c07_test"
      ];
      for (const sql of attempts) {
        await reviewer.query("BEGIN");
        try {
          await assert.rejects(reviewer.query(sql), error => error.code === "42501", sql);
        } finally {
          await reviewer.query("ROLLBACK");
        }
      }

      await release(handle);
      assert.equal((await reviewer.query(
        "SELECT count(*)::int AS n FROM c07_proposal.observed_leases WHERE fencing_token=$1",
        [handle.fencingToken]
      )).rows[0].n, 0);
      assert.equal((await reviewer.query(
        "SELECT count(*)::int AS n FROM c07_proposal.observed_receipts WHERE request_id=$1",
        [accepted.requestId]
      )).rows[0].n, 1);
      t.diagnostic("D08: authenticated restricted observer reconciled receipt, denial and lease; 14 privilege bypass attempts rejected");
    } finally {
      if (reviewer) await reviewer.end();
      if (created) {
        await db.query(`REVOKE SELECT ON c07_proposal.observed_receipts, c07_proposal.observed_events,
          c07_proposal.observed_leases FROM ${role}`);
        await db.query(`REVOKE USAGE ON SCHEMA c07_proposal FROM ${role}`);
        await db.query(`DROP ROLE ${role}`);
        assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname=$1", [role])).rows[0].n, 0);
      }
    }
  });

  await t.test("D11 signed identity, real local Git head and separately authenticated downstream resource", async () => {
    const { qualifySignedAuthority } = await import("./signed-authority-qualification.mjs");
    await qualifySignedAuthority(t, db, url, binding);
  });
}
