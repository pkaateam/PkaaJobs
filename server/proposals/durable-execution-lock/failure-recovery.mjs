// Exercise the public gate and independently reconcile rows through a
// different read-only session. No imports of internal lease or SQL helpers.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Socket } from "node:net";
import pg from "pg";
import { SyntheticWriterGate } from "./synthetic-writer.mjs";
import { withRecoveryServer, until } from "./recovery-fixture.mjs";
import { withPartitionProxy } from "./partition-proxy.mjs";

const session = Symbol("holder");
const identify = async actor => actor === session ? "synthetic-d06" : "synthetic-other";
const binding = {
  repository: "synthetic/PkaaJobs", branch: "synthetic/recovery", baseSha: "d".repeat(40),
  decisionId: "synthetic-d06", packageId: "synthetic-c07", purpose: "write"
};
let sequence = 0;
function request(operation, handle, options) {
  return { operation, handle, session, binding, channel: "api", leaseMs: 120000,
    requestId: `synthetic-d06-${++sequence}`, ...options };
}

async function connect(server, options = {}) {
  const client = new pg.Client({ ...server.config(), ...options });
  // The two planned process exits also close idle observer sockets.
  client.on("error", () => {});
  await client.connect();
  return client;
}

async function submit(server, input, intercept) {
  const stream = new Socket();
  const client = await connect(server, { stream });
  try {
    assert.equal(stream.remoteAddress, "127.0.0.1");
    const pool = {
      async connect() {
        return {
          query(sql, args) {
            if (stream.destroyed) throw new Error("D06 test connection already closed");
            return intercept ? intercept(client, stream, sql, args) : client.query(sql, args);
          },
          release() {} // Each request owns one connection, closed below.
        };
      }
    };
    return await new SyntheticWriterGate({ pool, identify }).request(input);
  } finally {
    await client.end();
  }
}

async function observe(server) {
  const db = await connect(server, { options: "-c default_transaction_read_only=on" });
  assert.equal((await db.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "on");
  const rows = async (sql, args) => (await db.query(sql, args)).rows;
  return {
    close: () => db.end(),
    async counts(id) {
      const [row] = await rows(
        `SELECT (SELECT count(*)::int FROM c07_proposal.synthetic_effects WHERE request_id=$1) AS effects,
                (SELECT count(*)::int FROM c07_proposal.writer_events
                  WHERE request_id=$1 AND outcome='accepted') AS accepted,
                (SELECT count(*)::int FROM c07_proposal.writer_events
                  WHERE request_id=$1 AND outcome<>'accepted') AS denied`, [id]);
      return [row.effects, row.accepted, row.denied];
    },
    leases: () => rows(`SELECT actor_id, fencing_token, acquired_at::text, expires_at::text
      FROM c07_proposal.execution_locks ORDER BY fencing_token`),
    async active() {
      const [row] = await rows("SELECT count(*)::int AS n FROM c07_proposal.execution_locks WHERE expires_at>clock_timestamp()");
      return row.n;
    },
    async finishedStage(pid) {
      const result = await rows(`SELECT 1 FROM pg_stat_activity WHERE pid=$1
        AND state='idle in transaction' AND query LIKE 'UPDATE c07_proposal.admission_scopes%'`, [pid]);
      return result.length === 1;
    },
    async blockedCommit(pid, blocker) {
      const result = await rows(`SELECT 1 FROM pg_stat_activity WHERE pid=$1
        AND query='COMMIT' AND state='active' AND wait_event_type='Lock'
        AND $2=ANY(pg_blocking_pids(pid))`, [pid, blocker]);
      return result.length === 1;
    },
    async gone(pid) {
      return !(await rows("SELECT 1 FROM pg_stat_activity WHERE pid=$1", [pid])).length;
    },
    async verifyJournal() {
      const unmatched = await rows(`SELECT request_id FROM c07_proposal.synthetic_effects AS e
        FULL JOIN (SELECT request_id, fencing_token, operation FROM c07_proposal.writer_events
          WHERE outcome='accepted' AND operation IN ('write','dispatch','rerun')) AS a
        USING (request_id, fencing_token, operation)
        WHERE e.request_id IS NULL OR a.request_id IS NULL`);
      assert.deepEqual(unmatched, []);
      const duplicates = await rows(`SELECT request_id FROM c07_proposal.writer_events
        WHERE outcome='accepted' AND operation IN ('write','dispatch','rerun')
        GROUP BY request_id HAVING count(*) > 1`);
      assert.deepEqual(duplicates, []);
    }
  };
}

// Pause the receiving socket before the command is sent. Do not fabricate a
// pg error or read any protocol bytes. Prove server progress via the observer.
async function interrupted(server, input, match, interrupt) {
  let reached = false;
  let fault;
  const attempt = submit(server, input, async (client, socket, sql, args) => {
    if (!match(sql) || reached) return client.query(sql, args);
    reached = true;
    socket.pause();
    const command = client.query(sql, args);
    command.catch(() => {}); // Handle disconnect while the observer is working.
    try {
      await interrupt(client.processID);
    } catch (error) {
      fault = error;
    } finally {
      socket.destroy();
    }
    return command;
  });
  await assert.rejects(attempt, /connection terminated|ECONNRESET|socket hang up|EPIPE/i);
  if (fault) throw fault;
  assert.equal(reached, true);
}

async function prepare(db) {
  await db.query(await readFile(new URL("./postgres-schema.sql", import.meta.url), "utf8"));
  await db.query(`INSERT INTO c07_proposal.writer_policy
    (principal, controller, repository, branch, base_sha, decision_id, package_id,
     purpose, observed_branch, observed_sha, suspended)
    VALUES ('synthetic-d06','synthetic-supervisor',$1,$2,$3,$4,$5,'write',$2,$3,false)`,
    [binding.repository, binding.branch, binding.baseSha, binding.decisionId, binding.packageId]);
  // One disposable-database barrier. It holds the transaction inside COMMIT
  // until the server exits. No change to the proposal's own constraint.
  await db.query(`CREATE FUNCTION c07_proposal.d06_barrier() RETURNS trigger LANGUAGE plpgsql AS $d06$
    BEGIN
      PERFORM pg_advisory_xact_lock(70606);
      RETURN NULL;
    END;
    $d06$;
    CREATE CONSTRAINT TRIGGER a_d06_barrier AFTER UPDATE ON c07_proposal.admission_scopes
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION c07_proposal.d06_barrier()`);
}

export async function qualifyRecovery(t) {
  await withRecoveryServer(t, async server => {
    let db = await connect(server);
    let audit = await observe(server);
    const run = input => submit(server, input);
    const acquire = async (options = {}) => {
      const result = await run(request("acquire", null, options));
      assert.equal(result.allowed, true);
      return result.handle;
    };
    const restart = async () => {
      await Promise.all([db.end(), audit.close()]);
      await server.restart();
      db = await connect(server);
      audit = await observe(server);
    };
    // Later scenarios depend on a recovered server. Stop on the first fault.
    const scenario = async (name, verify) => {
      let completed = false;
      await t.test(name, async () => { await verify(); completed = true; });
      assert.ok(completed, name + " did not complete");
    };

    try {
      await prepare(db);
      const handle = await acquire();
      const original = await audit.leases();
      assert.equal(original.length, 1);
      assert.equal(original[0].fencing_token, String(handle.fencingToken));
      const before = request("write", handle);
      assert.equal((await run(before)).allowed, true);
      assert.deepEqual(await audit.counts(before.requestId), [1, 1, 0]);

      await scenario("D06 TCP interruption after staging rolls back the marker and its acceptance", async () => {
        const staged = request("write", handle);
        let serverPid;
        await interrupted(server, staged, sql => sql.startsWith("UPDATE c07_proposal.admission_scopes"),
          async pid => {
            serverPid = pid;
            await until(() => audit.finishedStage(pid), "staged operation before COMMIT");
          });
        await until(() => audit.gone(serverPid), "disconnected transaction rollback");
        assert.deepEqual(await audit.counts(staged.requestId), [0, 0, 0]);
        assert.deepEqual(await audit.leases(), original);
        assert.equal((await run(staged)).allowed, true);
        assert.deepEqual(await audit.counts(staged.requestId), [1, 1, 0]);
      });

      await scenario("D06 TCP interruption after durable commit cannot replay the same effect", async () => {
        const lost = request("write", handle);
        await interrupted(server, lost, sql => sql === "COMMIT", async () => {
          await until(async () => (await audit.counts(lost.requestId))[0] === 1, "visible committed effect");
        });
        assert.deepEqual(await audit.counts(lost.requestId), [1, 1, 0]);
        assert.equal((await run(lost)).allowed, false);
        assert.deepEqual(await audit.counts(lost.requestId), [1, 1, 1]);
      });

      await scenario("D06 crash during a blocked COMMIT restores only prior durable state", async () => {
        const blocked = request("write", handle);
        await db.query("SELECT pg_advisory_lock(70606)");
        await interrupted(server, blocked, sql => sql === "COMMIT", async pid => {
          await until(() => audit.blockedCommit(pid, db.processID), "COMMIT blocked inside PostgreSQL");
          assert.deepEqual(await audit.counts(blocked.requestId), [0, 0, 0]);
          await server.crash();
        });
        await restart();
        assert.deepEqual(await audit.counts(blocked.requestId), [0, 0, 0]);
        assert.deepEqual(await audit.counts(before.requestId), [1, 1, 0]);
        assert.deepEqual(await audit.leases(), original);
        assert.equal(await audit.active(), 1);
        assert.equal((await run(request("acquire"))).allowed, false);
        await audit.verifyJournal();
      });

      await scenario("D06 crash after commit and before acknowledgement preserves one effect", async () => {
        const committed = request("write", handle);
        await interrupted(server, committed, sql => sql === "COMMIT", async () => {
          await until(async () => (await audit.counts(committed.requestId))[0] === 1, "commit before second crash");
          assert.deepEqual(await audit.counts(committed.requestId), [1, 1, 0]);
          await server.crash();
        });
        await restart();
        assert.deepEqual(await audit.counts(committed.requestId), [1, 1, 0]);
        assert.deepEqual(await audit.leases(), original);
        assert.equal((await run(committed)).allowed, false);
        assert.deepEqual(await audit.counts(committed.requestId), [1, 1, 1]);
        await audit.verifyJournal();
      });

      await scenario("D06 observed expiry permits exactly one higher fence after two restarts", async () => {
        const renewal = await run(request("renew", handle, { leaseMs: 1000 }));
        assert.equal(renewal.allowed, true);
        assert.equal(await audit.active(), 1);
        assert.equal((await run(request("acquire"))).allowed, false);
        await until(async () => await audit.active() === 0, "database-observed expiry");
        const contenders = await Promise.all(Array.from({ length: 4 }, () => run(request("acquire"))));
        const winners = contenders.filter(result => result.allowed);
        assert.equal(winners.length, 1);
        const successor = winners[0].handle;
        assert.ok(successor.fencingToken > handle.fencingToken);
        for (const op of ["renew", "write", "release"]) {
          assert.equal((await run(request(op, handle))).allowed, false);
        }
        assert.equal((await audit.leases())[0].fencing_token, String(successor.fencingToken));
        assert.equal((await run(request("release", successor))).allowed, true);
      });

      await scenario("D06 observer reconciles 15 synthetic channel and action combinations", async () => {
        let checked = 0;
        for (const purpose of ["write", "dispatch", "rerun"]) {
          const approved = { ...binding, purpose };
          await db.query("UPDATE c07_proposal.writer_policy SET purpose=$1", [purpose]);
          const stale = await acquire({ binding: approved });
          assert.equal((await run(request("release", stale, { binding: approved }))).allowed, true);
          const current = await acquire({ binding: approved });
          for (const channel of ["manual", "scheduled", "git", "api", "automation"]) {
            const route = { binding: approved, channel };
            for (const bad of [{ handle: null }, { handle: stale }, { session: "unauthorized" },
              { binding: { ...approved, baseSha: "e".repeat(40) } }]) {
              const event = request(purpose, current, { ...route, ...bad });
              assert.equal((await run(event)).allowed, false);
              assert.deepEqual(await audit.counts(event.requestId), [0, 0, 1]);
            }
            const good = request(purpose, current, route);
            assert.equal((await run(good)).allowed, true);
            assert.equal((await run(good)).allowed, false);
            assert.deepEqual(await audit.counts(good.requestId), [1, 1, 1]);
            checked++;
          }
          assert.equal((await run(request("release", current, { binding: approved }))).allowed, true);
        }
        assert.equal(checked, 15);
        assert.equal(await audit.active(), 0);
        await audit.verifyJournal();
      });

      // D09. The proxy drops real TCP bytes for an interval covering both
      // client query timeout and database lease expiry. A second direct
      // connection observes backend state and proves safe takeover.
      for (const mode of ["both", "response"]) {
        await scenario(`D09 sustained ${mode} partition preserves fencing and receipt reconciliation`, async () => {
          await db.query("UPDATE c07_proposal.writer_policy SET purpose='write'");
          const old = await acquire({ leaseMs: 3500 });
          const pending = request("write", old);
          let client;
          let discarded = false;
          let successor;
          try {
            await withPartitionProxy(server.config(), async proxy => {
              client = await connect(server, proxy.config);
              const pid = client.processID;
              const pool = {
                async connect() {
                  return {
                    async query(sql, args) {
                      if (mode === "response" && sql === "COMMIT" && !proxy.mode) {
                        proxy.partition("response");
                      }
                      const result = await client.query(sql, args);
                      if (mode === "both" && sql.startsWith("UPDATE c07_proposal.admission_scopes") && !proxy.mode) {
                        // The real staging statement finished but COMMIT has
                        // not been sent. Establish the partition at this point.
                        await until(() => audit.finishedStage(pid), "partitioned transaction staging complete");
                        proxy.partition("both");
                      }
                      return result;
                    },
                    release(discard) { discarded = discard; }
                  };
                }
              };
              const gate = new SyntheticWriterGate({ pool, identify });
              const attempt = gate.request(pending);
              const failed = assert.rejects(attempt, /query read timeout|connection terminated|timeout/i);
              await until(() => proxy.mode === mode, "sustained partition established");
              if (mode === "response") {
                await until(async () => (await audit.counts(pending.requestId))[0] === 1,
                  "commit visible despite partition");
              }
              await failed;
              assert.equal(discarded, true);
              // The TCP path has not healed. For a staged transaction the
              // backend must disappear due to the server idle deadline.
              if (mode === "both") {
                assert.ok(proxy.dropped().request > 0);
                await until(() => audit.gone(pid), "partitioned backend idle transaction timeout", 12000);
                assert.deepEqual(await audit.counts(pending.requestId), [0, 0, 0]);
              } else {
                assert.ok(proxy.dropped().response > 0);
                assert.deepEqual(await audit.counts(pending.requestId), [1, 1, 0]);
              }
              await until(async () => await audit.active() === 0, "database-observed lease expiry");
              assert.equal(proxy.mode, mode);
              const attempts = await Promise.all(Array.from({ length: 4 }, () => run(request("acquire"))));
              const winners = attempts.filter(result => result.allowed);
              assert.equal(winners.length, 1);
              successor = winners[0].handle;
              assert.ok(successor.fencingToken > old.fencingToken);
            });
          } finally {
            // The proxy has already destroyed both halves; close the pg client.
            if (client) await client.end().catch(() => {});
          }
          assert.ok(successor);
          for (const op of ["write", "renew", "release"]) {
            assert.equal((await run(request(op, old))).allowed, false);
          }
          const replay = request("write", successor, { requestId: pending.requestId });
          assert.equal((await run(replay)).allowed, mode === "both");
          assert.deepEqual(await audit.counts(pending.requestId), mode === "both" ? [1, 1, 0] : [1, 1, 1]);
          assert.equal((await run(request("release", successor))).allowed, true);
          await audit.verifyJournal();
          t.diagnostic(`D09 ${mode}: real TCP drops, server-side recovery, higher-fence takeover and replay reconciled`);
        });
      }

      // Must run last: deliberate privileged corruption belongs ONLY to
      // this owned disposable recovery container, which is then removed.
      await scenario("D10 independently signed evidence detects privileged prefix tampering", async () => {
        const { qualifyCheckpoint } = await import("./checkpoint-qualification.mjs");
        await qualifyCheckpoint(t, server, db, async () => {
          const current = await acquire();
          assert.equal((await run(request("write", current))).allowed, true);
          assert.equal((await run(request("release", current))).allowed, true);
          await audit.verifyJournal();
        });
      });
    } finally {
      await Promise.all([db.end(), audit.close()]);
    }
  });
}
