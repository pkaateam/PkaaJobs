import test from "node:test";
import assert from "node:assert/strict";
import { PostgresDurableExecutionStore } from "./postgres-store.mjs";

function fakePool({ failAt } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql) {
      const normalized = sql.trim().replace(/\s+/g, " ");
      calls.push(normalized);
      if (failAt && normalized.startsWith(failAt)) throw new Error("injected database failure");
      if (normalized === "SELECT max_concurrent FROM c07_proposal.admission_scopes WHERE scope = $1 FOR UPDATE") {
        return { rows: [{ max_concurrent: 2 }], rowCount: 1 };
      }
      if (normalized.startsWith("SELECT 1 FROM c07_proposal.execution_locks")) return { rows: [], rowCount: 0 };
      if (normalized.startsWith("SELECT count(*)::integer AS active_count")) {
        return { rows: [{ active_count: 0 }], rowCount: 1 };
      }
      if (normalized.startsWith("INSERT INTO c07_proposal.execution_locks")) {
        return { rows: [{ fencing_token: "9", expires_at: new Date("2026-12-21T00:00:00.000Z") }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() { released = true; }
  };
  return { pool: { connect: async () => client }, calls, wasReleased: () => released };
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
