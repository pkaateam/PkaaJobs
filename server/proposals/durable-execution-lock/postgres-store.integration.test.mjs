import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { PostgresDurableExecutionStore, AdmissionConfigurationError } from "./postgres-store.mjs";

const url = process.env.C07_TEST_DATABASE_URL;
test("PostgreSQL adapter: independent connections enforce exclusivity, capacity and fencing", {
  skip: !url && "C07_TEST_DATABASE_URL is not configured"
}, async t => {
  const pools = Array.from({ length: 4 }, () => new pg.Pool({ connectionString: url, max: 4 }));
  const stores = pools.map(pool => new PostgresDurableExecutionStore({ pool }));
  const suffix = `ci-${process.pid}-${Date.now()}`;
  const scope = `integration-${suffix}`;
  const actor = "c07-integration-actor";
  const lease = 30_000;

  try {
    const schema = await readFile(new URL("./postgres-schema.sql", import.meta.url), "utf8");
    await pools[0].query(schema);

    await t.test("same resource admits exactly one owner across independent pools", async () => {
      const results = await Promise.all(stores.map((store, i) => store.tryAcquire({
        scope, resourceId: "same-resource", actorId: actor + i, action: "test",
        token: `same-${i}`, leaseMs: lease, maxConcurrent: 4
      })));
      assert.equal(results.filter(x => x.acquired).length, 1);
    });

    await t.test("scope capacity is atomic across distinct resources", async () => {
      const capScope = scope + "-capacity";
      const results = await Promise.all(stores.concat(stores).map((store, i) => store.tryAcquire({
        scope: capScope, resourceId: `resource-${i}`, actorId: actor,
        action: "test", token: `capacity-${i}`, leaseMs: lease, maxConcurrent: 3
      })));
      assert.equal(results.filter(x => x.acquired).length, 3);
      const count = await pools[0].query(
        "SELECT count(*)::integer AS n FROM c07_proposal.execution_locks WHERE scope=$1 AND expires_at > clock_timestamp()",
        [capScope]
      );
      assert.equal(count.rows[0].n, 3);
    });

    await t.test("admission capacity is fixed for a scope", async () => {
      await assert.rejects(stores[0].tryAcquire({
        scope, resourceId: "policy-mismatch", actorId: actor, action: "test",
        token: "mismatch", leaseMs: lease, maxConcurrent: 5
      }), AdmissionConfigurationError);
    });

    await t.test("expiry takeover increases fencing token and stale owner cannot release", async () => {
      const expiryScope = scope + "-expiry";
      const first = await stores[0].tryAcquire({
        scope: expiryScope, resourceId: "resource", actorId: actor, action: "test",
        token: "old-owner", leaseMs: 1, maxConcurrent: 1
      });
      await new Promise(resolve => setTimeout(resolve, 20));
      const second = await stores[1].tryAcquire({
        scope: expiryScope, resourceId: "resource", actorId: actor, action: "test",
        token: "new-owner", leaseMs: lease, maxConcurrent: 1
      });
      assert.equal(first.acquired, true);
      assert.equal(second.acquired, true);
      assert.ok(second.fencingToken > first.fencingToken);
      assert.equal(await stores[2].release({
        scope: expiryScope, resourceId: "resource", actorId: actor, action: "test",
        token: "old-owner", fencingToken: first.fencingToken
      }), false);
    });

    await t.test("renewal and release require the exact current owner and fencing token", async () => {
      const raceScope = scope + "-renew";
      const current = await stores[0].tryAcquire({
        scope: raceScope, resourceId: "resource", actorId: actor, action: "test",
        token: "current-owner", leaseMs: lease, maxConcurrent: 1
      });
      assert.equal((await stores[1].renew({
        scope: raceScope, resourceId: "resource", actorId: actor, action: "test",
        token: "wrong-token", fencingToken: current.fencingToken, leaseMs: lease
      })).renewed, false);
      assert.equal((await stores[1].renew({
        scope: raceScope, resourceId: "resource", actorId: actor, action: "different-action",
        token: "current-owner", fencingToken: current.fencingToken, leaseMs: lease
      })).renewed, false);
      assert.equal(await stores[2].release({
        scope: raceScope, resourceId: "resource", actorId: actor, action: "test",
        token: "wrong-token", fencingToken: current.fencingToken
      }), false);
      assert.equal(await stores[2].release({
        scope: raceScope, resourceId: "resource", actorId: actor, action: "different-action",
        token: "current-owner", fencingToken: current.fencingToken
      }), false);
      assert.equal((await stores[3].renew({
        scope: raceScope, resourceId: "resource", actorId: actor, action: "test",
        token: "current-owner", fencingToken: current.fencingToken, leaseMs: lease
      })).renewed, true);
    });

    await t.test("renewal and expiry takeover cannot both win the same lease race", async () => {
      const raceScope = scope + "-takeover-race";
      const first = await stores[0].tryAcquire({
        scope: raceScope, resourceId: "resource", actorId: actor, action: "test",
        token: "race-owner", leaseMs: 150, maxConcurrent: 1
      });
      await new Promise(resolve => setTimeout(resolve, 120));
      const outcomes = await Promise.all([
        stores[1].renew({
          scope: raceScope, resourceId: "resource", actorId: actor, action: "test",
          token: "race-owner", fencingToken: first.fencingToken, leaseMs: lease
        }),
        stores[2].tryAcquire({
          scope: raceScope, resourceId: "resource", actorId: actor, action: "test",
          token: "takeover-owner", leaseMs: lease, maxConcurrent: 1
        })
      ]);
      const renewed = outcomes[0].renewed === true;
      const takenOver = outcomes[1].acquired === true;
      assert.notEqual(renewed, takenOver);
    });

    // A fresh pool models a restarted adapter process; committed rows and sequence state remain durable.
    await t.test("fencing sequence survives a new pool instance", async () => {
      const restartScope = scope + "-restart";
      const before = await stores[0].tryAcquire({
        scope: restartScope, resourceId: "resource", actorId: actor, action: "test",
        token: "before", leaseMs: 1, maxConcurrent: 1
      });
      await new Promise(resolve => setTimeout(resolve, 20));
      const restartedPool = new pg.Pool({ connectionString: url, max: 2 });
      try {
        const restartedStore = new PostgresDurableExecutionStore({ pool: restartedPool });
        const after = await restartedStore.tryAcquire({
          scope: restartScope, resourceId: "resource", actorId: actor, action: "test",
          token: "after", leaseMs: lease, maxConcurrent: 1
        });
        assert.ok(after.fencingToken > before.fencingToken);
      } finally {
        await restartedPool.end();
      }
    });
  } finally {
    for (const pool of pools) {
      await pool.query("DELETE FROM c07_proposal.execution_locks WHERE scope LIKE $1", [scope + "%"]).catch(() => {});
      await pool.query("DELETE FROM c07_proposal.admission_scopes WHERE scope LIKE $1", [scope + "%"]).catch(() => {});
    }
    await Promise.all(pools.map(pool => pool.end()));
  }
});
