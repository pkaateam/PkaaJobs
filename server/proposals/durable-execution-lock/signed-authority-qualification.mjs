import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { SyntheticWriterGate } from "./synthetic-writer.mjs";
import { createSignedIntentVerifier, signSyntheticIntent } from "./signed-intent.mjs";

// A real local Git head, independent signing keys and a separate database
// LOGIN for a downstream marker resource. No remote, external workflow,
// product route or release authority is configured.
export async function qualifySignedAuthority(t, db, url, originalBinding) {
  const root = await mkdtemp(join(tmpdir(), "c07-local-head-"));
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "C07", GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "C07", GIT_COMMITTER_EMAIL: "test@example.invalid" };
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", timeout: 5000 }).trim();
  const role = "c07_resource_" + randomUUID().replaceAll("-", "");
  const password = randomUUID().replaceAll("-", "");
  assert.match(role, /^c07_resource_[a-f0-9]{32}$/);
  assert.match(password, /^[a-f0-9]{32}$/);
  const target = new URL(url);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.port, "5432");
  assert.equal(target.pathname, "/c07_isolated_test");
  let created = false;
  let consumer;
  let policyChanged = false;
  try {
    git("init", "-q", "-b", "fixture");
    git("commit", "--allow-empty", "-qm", "approved synthetic head");
    const baseSha = git("rev-parse", "refs/heads/fixture");
    assert.match(baseSha, /^[0-9a-f]{40}$/);
    const binding = { ...originalBinding, branch: "synthetic/fixture", baseSha, purpose: "write" };
    await db.query("UPDATE c07_proposal.writer_policy SET branch=$1, observed_branch=$1, base_sha=$2, observed_sha=$2, purpose='write', suspended=false",
      [binding.branch, binding.baseSha]);
    policyChanged = true;
    const holder = generateKeyPairSync("ed25519");
    const controller = generateKeyPairSync("ed25519");
    const outsider = generateKeyPairSync("ed25519");
    const identify = createSignedIntentVerifier([
      { keyId: "synthetic-holder-key", principal: "synthetic-owner", publicKey: holder.publicKey },
      { keyId: "synthetic-controller-key", principal: "synthetic-controller", publicKey: controller.publicKey },
      { keyId: "synthetic-outsider-key", principal: "synthetic-outsider", publicKey: outsider.publicKey }
    ]);
    const observeHead = async requested => {
      assert.equal(requested.repository, "synthetic/PkaaJobs");
      assert.equal(requested.branch, "synthetic/fixture");
      return { ...requested, sha: git("rev-parse", "refs/heads/fixture") };
    };
    const gate = new SyntheticWriterGate({ pool: db, identify, observeHead });
    let seq = 0;
    const request = (operation, handle, options = {}) => ({
      operation, handle, channel: "api", binding, leaseMs: 30000,
      requestId: `synthetic-d11-${++seq}`, ...options
    });
    function signed(input, key = holder, keyId = "synthetic-holder-key", options = {}) {
      return { ...input, session: signSyntheticIntent(input, { keyId, privateKey: key.privateKey, ...options }) };
    }
    const submit = input => gate.request(signed(input));
    const acquire = async (options = {}) => {
      const input = signed(request("acquire", null, options));
      const result = await gate.request(input);
      assert.equal(result.allowed, true);
      assert.equal((await gate.request(input)).reason, "intent-replayed");
      return { handle: result.handle, input };
    };

    const acquisition = request("acquire");
    assert.equal((await gate.request({ ...acquisition, session: "synthetic-owner" })).allowed, false);
    assert.equal((await gate.request(signed(acquisition, outsider, "synthetic-outsider-key"))).reason, "unauthorized");
    assert.equal((await gate.request(signed(acquisition, outsider, "synthetic-holder-key"))).allowed, false);
    assert.equal((await gate.request(signed(acquisition, holder, "synthetic-holder-key",
      { issuedAt: Date.now() - 10000, ttlMs: 1000 }))).allowed, false);
    assert.equal((await gate.request({ ...signed(acquisition), channel: "git" })).allowed, false);
    const missingObserver = new SyntheticWriterGate({ pool: db, identify });
    assert.equal((await missingObserver.request(signed(acquisition))).reason, "identity-observer-required");

    const first = await acquire();
    const handle = first.handle;
    git("commit", "--allow-empty", "-qm", "unapproved local head");
    const drift = request("write", handle);
    assert.equal((await submit(drift)).reason, "independent-head-drift");
    git("update-ref", "refs/heads/fixture", baseSha);

    // Expire an otherwise valid signed assertion after staging acceptance.
    // The PostgreSQL deadline, not only the Node verifier, must reject it.
    const expiryInput = signed(request("write", handle), holder, "synthetic-holder-key", { ttlMs: 1000 });
    let delayed = false;
    const slow = new SyntheticWriterGate({
      identify, observeHead,
      pool: {
        async connect() {
          const client = await db.connect();
          return {
            async query(sql, args) {
              const result = await client.query(sql, args);
              if (!delayed && sql.includes("INSERT INTO c07_proposal.writer_events") && args?.at(-1) === "accepted") {
                delayed = true;
                await client.query("SELECT pg_sleep_until($1::timestamptz)",
                  [new Date(expiryInput.session.expiresAt + 10).toISOString()]);
              }
              return result;
            },
            release: destroy => client.release(destroy)
          };
        }
      }
    });
    assert.equal((await slow.request(expiryInput)).allowed, false);
    assert.equal(delayed, true);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM c07_proposal.synthetic_effects WHERE request_id=$1",
      [expiryInput.requestId])).rows[0].n, 0);

    const firstEffect = signed(request("write", handle));
    assert.equal((await gate.request(firstEffect)).allowed, true);
    assert.equal((await gate.request(firstEffect)).reason, "intent-replayed");
    const pending = signed(request("write", handle));
    assert.equal((await gate.request(pending)).allowed, true);

    // A separately authenticated consumer can call only the narrowly scoped
    // receipt function; no direct policy, lease or resource writes are granted.
    await db.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`);
    created = true;
    await db.query(`GRANT USAGE ON SCHEMA c07_proposal TO ${role}`);
    await db.query(`GRANT EXECUTE ON FUNCTION c07_proposal.deliver_synthetic_receipt(text,bigint) TO ${role}`);
    target.username = role;
    target.password = password;
    consumer = new pg.Client({ connectionString: target.toString(), query_timeout: 5000 });
    await consumer.connect();
    assert.equal((await consumer.query("SELECT current_user AS role")).rows[0].role, role);
    const deliver = async (id, fence) => (await consumer.query(
      "SELECT c07_proposal.deliver_synthetic_receipt($1,$2) AS outcome", [id, fence]
    )).rows[0].outcome;
    assert.equal(await deliver("synthetic-missing", handle.fencingToken), "denied");
    assert.equal(await deliver(firstEffect.requestId, handle.fencingToken + 100000), "denied");
    assert.equal(await deliver(firstEffect.requestId, handle.fencingToken), "delivered");
    assert.equal(await deliver(firstEffect.requestId, handle.fencingToken), "duplicate");
    for (const sql of [
      "SELECT * FROM c07_proposal.execution_locks",
      "SELECT * FROM c07_proposal.writer_policy",
      "INSERT INTO c07_proposal.downstream_deliveries(request_id,fencing_token,operation) VALUES ('synthetic-bypass',1,'write')",
      "UPDATE c07_proposal.downstream_highwater SET highest_fence=1",
      "DELETE FROM c07_proposal.downstream_deliveries",
      "SET ROLE c07_test"
    ]) await assert.rejects(consumer.query(sql), error => error.code === "42501");

    // Revocation still works during suspension. The old accepted but
    // undelivered receipt is stale immediately, even before a successor.
    await db.query("UPDATE c07_proposal.writer_policy SET suspended=true");
    assert.equal(await deliver(pending.requestId, handle.fencingToken), "denied");
    const revoke = signed(request("revoke", { fencingToken: handle.fencingToken }), controller, "synthetic-controller-key");
    assert.equal((await gate.request(revoke)).allowed, true);
    await db.query("UPDATE c07_proposal.writer_policy SET suspended=false");
    assert.equal(await deliver(pending.requestId, handle.fencingToken), "denied");
    assert.equal((await gate.request(first.input)).reason, "intent-replayed");
    const next = await acquire();
    assert.ok(next.handle.fencingToken > handle.fencingToken);
    assert.equal(await deliver(pending.requestId, handle.fencingToken), "denied");
    const nextEffect = signed(request("write", next.handle));
    assert.equal((await gate.request(nextEffect)).allowed, true);
    assert.equal(await deliver(nextEffect.requestId, next.handle.fencingToken), "delivered");
    assert.equal(await deliver(firstEffect.requestId, handle.fencingToken), "denied");
    const { rows } = await db.query("SELECT request_id,fencing_token FROM c07_proposal.downstream_deliveries ORDER BY fencing_token");
    assert.deepEqual(rows, [
      { request_id: firstEffect.requestId, fencing_token: String(handle.fencingToken) },
      { request_id: nextEffect.requestId, fencing_token: String(next.handle.fencingToken) }
    ]);
    assert.equal((await db.query("SELECT highest_fence FROM c07_proposal.downstream_highwater")).rows[0].highest_fence,
      String(next.handle.fencingToken));
    assert.equal((await submit(request("release", next.handle))).allowed, true);

    // A downstream caller can see a staged function result inside an explicit
    // transaction, but that is not a durable receipt. Force COMMIT beyond the
    // actual database deadline and verify both target row and high-water
    // update roll back, using the independent owner session for observation.
    const expiring = await acquire({ leaseMs: 1800 });
    const expiringEffect = signed(request("write", expiring.handle));
    assert.equal((await gate.request(expiringEffect)).allowed, true);
    await consumer.query("BEGIN");
    try {
      assert.equal(await deliver(expiringEffect.requestId, expiring.handle.fencingToken), "delivered");
      assert.equal((await db.query(
        "SELECT count(*)::int AS n FROM c07_proposal.downstream_deliveries WHERE request_id=$1",
        [expiringEffect.requestId])).rows[0].n, 0);
      await db.query("SELECT pg_sleep_until($1::timestamptz)",
        [new Date(expiring.handle.expiresAt + 20).toISOString()]);
      await assert.rejects(consumer.query("COMMIT"),
        error => error.code === "23514" && error.constraint === "c07_lease_deadline");
    } finally {
      await consumer.query("ROLLBACK");
    }
    assert.equal((await db.query(
      "SELECT count(*)::int AS n FROM c07_proposal.downstream_deliveries WHERE request_id=$1",
      [expiringEffect.requestId])).rows[0].n, 0);
    assert.equal((await db.query("SELECT highest_fence FROM c07_proposal.downstream_highwater")).rows[0].highest_fence,
      String(next.handle.fencingToken));
    const recovery = await acquire();
    assert.ok(recovery.handle.fencingToken > expiring.handle.fencingToken);
    assert.equal(await deliver(expiringEffect.requestId, expiring.handle.fencingToken), "denied");
    assert.equal((await submit(request("release", recovery.handle))).allowed, true);
    t.diagnostic("D11 signed request, database expiry, independent local Git head, controller revocation, downstream fence/replay, delayed-COMMIT rollback and six denied direct capabilities verified");
  } finally {
    if (consumer) await consumer.end().catch(() => {});
    if (created) {
      await db.query(`REVOKE EXECUTE ON FUNCTION c07_proposal.deliver_synthetic_receipt(text,bigint) FROM ${role}`);
      await db.query(`REVOKE USAGE ON SCHEMA c07_proposal FROM ${role}`);
      await db.query(`DROP ROLE ${role}`);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname=$1", [role])).rows[0].n, 0);
    }
    if (policyChanged) await db.query(
      "UPDATE c07_proposal.writer_policy SET branch=$1, observed_branch=$1, base_sha=$2, observed_sha=$2, purpose=$3, suspended=false",
      [originalBinding.branch, originalBinding.baseSha, originalBinding.purpose]);
    await rm(root, { recursive: true, force: true });
  }
}
