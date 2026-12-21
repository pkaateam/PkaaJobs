import test from "node:test";
import assert from "node:assert/strict";
import { PostgresDurableExecutionStore } from "./postgres-store.mjs";

function fakePool({ failAt, valid = true, command = "COMMIT", rollbackFails = false } = {}) {
  const calls = [];
  let released = false;
  let discarded = false;
  const client = {
    async query(sql) {
      const normalized = sql.trim().replace(/\s+/g, " ");
      calls.push(normalized);
      if (normalized === "ROLLBACK" && rollbackFails) throw new Error("rollback failed");
      if (failAt && normalized.startsWith(failAt)) throw new Error("injected database failure");
      if (normalized === "COMMIT") return { command };
      if (normalized.startsWith("UPDATE c07_proposal.admission_scopes")) return { rows: [{ valid }] };
      if (normalized === "SELECT max_concurrent FROM c07_proposal.admission_scopes WHERE scope = $1 FOR UPDATE") {
        return { rows: [{ max_concurrent: 2 }], rowCount: 1 };
      }
      if (normalized.startsWith("SELECT 1 FROM c07_proposal.execution_locks")) return { rows: [], rowCount: 0 };
      if (normalized.startsWith("SELECT count(*)::integer AS active_count")) {
        return { rows: [{ active_count: 0 }], rowCount: 1 };
      }
      if (normalized.startsWith("INSERT INTO c07_proposal.execution_locks")) {
        return { rows: [{ fencing_token: "9", deadline: "2026-12-21T00:00:00.000Z", expires_at: new Date("2026-12-21T00:00:00.000Z") }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release(destroy) { released = true; discarded = destroy; }
  };
  return { pool: { connect: async () => client }, calls, wasReleased: () => released, wasDiscarded: () => discarded };
}

const request = {
  scope: "unit-scope", resourceId: "unit-resource", actorId: "actor",
  action: "test", token: "opaque-token", leaseMs: 1000, maxConcurrent: 2
};

test("rolls back and releases the connection when a transaction statement fails", async () => {
  const fixture = fakePool({ failAt: "SELECT count(*)::integer AS active_count" });
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  await assert.rejects(store.tryAcquire(request), /injected database failure/);
  assert.ok(fixture.calls.includes("ROLLBACK"));
  assert.equal(fixture.wasReleased(), true);
});

test("does not report acquisition success when COMMIT outcome is ambiguous", async () => {
  const fixture = fakePool({ failAt: "COMMIT" });
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  await assert.rejects(store.tryAcquire(request), /injected database failure/);
  assert.ok(fixture.calls.includes("ROLLBACK"));
  assert.equal(fixture.wasReleased(), true);
});

test("a grant that expires during staging is discarded before commit", async () => {
  const fixture = fakePool({ valid: false });
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  assert.equal((await store.tryAcquire(request)).acquired, false);
  assert.ok(fixture.calls.includes("ROLLBACK TO SAVEPOINT lease_change"));
  assert.equal(fixture.calls.at(-1), "COMMIT");
});

test("a ROLLBACK command tag cannot be mistaken for COMMIT", async () => {
  const fixture = fakePool({ command: "ROLLBACK" });
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  await assert.rejects(store.tryAcquire(request), /COMMIT acknowledgement/);
  assert.equal(fixture.wasDiscarded(), true);
});

test("failed rollback discards the connection and preserves the original error", async () => {
  const fixture = fakePool({ failAt: "INSERT INTO", rollbackFails: true });
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  await assert.rejects(store.tryAcquire(request), /injected database failure/);
  assert.equal(fixture.wasDiscarded(), true);
});

test("direct adapter calls cannot use the writer scope or malformed lease parameters", async () => {
  const fixture = fakePool();
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  await assert.rejects(store.tryAcquire({ ...request, scope: "c07:synthetic-writer" }), /Reserved/);
  await assert.rejects(store.tryAcquire({ ...request, leaseMs: 900001 }), RangeError);
  await assert.rejects(store.renew({ ...request, fencingToken: "9" }), TypeError);
  await assert.rejects(store.release({ ...request, token: " " }), TypeError);
  assert.equal(fixture.calls.length, 0);
});

test("server-side transaction limits are installed before any admission lock", async () => {
  const fixture = fakePool();
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  assert.equal((await store.tryAcquire(request)).acquired, true);
  assert.deepEqual(fixture.calls.slice(0, 4), [
    "BEGIN ISOLATION LEVEL READ COMMITTED",
    "SET LOCAL idle_in_transaction_session_timeout = '5s'",
    "SET LOCAL lock_timeout = '10s'",
    "SET LOCAL statement_timeout = '15s'"
  ]);
  assert.match(fixture.calls[4], /^SELECT pg_advisory_xact_lock/);
});

test("timeout setup failure rolls back before acquiring any scope lock", async () => {
  const fixture = fakePool({ failAt: "SET LOCAL idle_in_transaction_session_timeout" });
  const store = new PostgresDurableExecutionStore({ pool: fixture.pool });
  await assert.rejects(store.tryAcquire(request), /injected database failure/);
  assert.ok(fixture.calls.includes("ROLLBACK"));
  assert.ok(!fixture.calls.some(sql => sql.includes("pg_advisory_xact_lock")));
});

test("signed evidence checkpoints reject tampered prefix, truncation and substituted signer", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { sealEvidence, verifyEvidence } = await import("./evidence-checkpoint.mjs");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const e = ["1", "time", "synthetic-owner", "write", "api", "11", "synthetic-id", "accepted"];
  const r = ["1", "synthetic-id", "11", "write", "synthetic-owner", "api", "decision", "package",
    "synthetic/branch", "a".repeat(40), "marker", "time", "expiry"];
  const snapshot = { events: [e], receipts: [r] };
  const anchor = sealEvidence(snapshot, "synthetic/unit", privateKey);
  const verify = candidate => verifyEvidence(anchor, candidate, "synthetic/unit", publicKey);
  assert.equal(verify(snapshot), true);
  assert.equal(verify({ events: [...snapshot.events, ["2", "time2", "synthetic-owner", "acquire", "api", "12", null, "accepted"]], receipts: [r] }), true);
  assert.equal(verify({ events: [], receipts: [] }), false);
  assert.equal(verify({ events: [e], receipts: [] }), false);
  assert.equal(verify({ events: [e], receipts: [[...r.slice(0, 10), "altered", ...r.slice(11)]] }), false);
  assert.equal(verify({ events: [[...e.slice(0, 7), "denied"]], receipts: [r] }), false);
  assert.equal(verifyEvidence({ ...anchor, eventsHash: "0".repeat(64) }, snapshot, "synthetic/unit", publicKey), false);
  assert.equal(verifyEvidence(anchor, snapshot, "synthetic/unit", generateKeyPairSync("ed25519").publicKey), false);
  assert.throws(() => sealEvidence({ events: [e, e], receipts: [r] }, "synthetic/unit", privateKey));
});

test("signed intent binds operation, channel, request, revision, lease and holder handle", async () => {
  const { createSignedIntentVerifier, signSyntheticIntent } = await import("./signed-intent.mjs");
  const { generateKeyPairSync } = await import("node:crypto");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = "synthetic-unit-key";
  const verify = createSignedIntentVerifier([{ keyId, principal: "synthetic-unit-owner", publicKey }]);
  const input = { operation: "renew", channel: "api", requestId: "synthetic-unit-intent",
    binding: { repository: "synthetic/PkaaJobs", branch: "synthetic/unit", baseSha: "a".repeat(40),
      decisionId: "decision", packageId: "package", purpose: "write" },
    handle: { token: "secret", fencingToken: 9 }, leaseMs: 1000 };
  const proof = signSyntheticIntent(input, { keyId, privateKey });
  assert.equal((await verify(proof, input)).principal, "synthetic-unit-owner");
  for (const change of [{ operation: "release" }, { channel: "git" }, { requestId: "synthetic-other" },
    { binding: { ...input.binding, baseSha: "b".repeat(40) } }, { leaseMs: 2000 },
    { handle: { ...input.handle, fencingToken: 10 } }, { handle: { ...input.handle, token: "other" } }]) {
    assert.equal(await verify(proof, { ...input, ...change }), null);
  }
  assert.equal(await verify({ ...proof, expiresAt: proof.expiresAt + 1 }, input), null);
  assert.equal(await verify(signSyntheticIntent(input, { keyId, privateKey, issuedAt: Date.now() - 10000, ttlMs: 100 }), input), null);
});
