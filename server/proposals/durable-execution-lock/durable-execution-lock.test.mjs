import test from "node:test";
import assert from "node:assert/strict";
import { DurableExecutionLock, LockBusyError, LockDeniedError } from "./durable-execution-lock.mjs";

function fixture({ allowed = true, maxConcurrent = 1 } = {}) {
  let now = 1000;
  let serial = 0;
  let fence = 0;
  const records = new Map();
  const store = {
    async tryAcquire(input) {
      const active = [...records.values()].filter(x => x.expiresAt > input.now);
      const current = records.get(input.key);
      if (current && current.expiresAt > input.now) return { acquired: false };
      if (active.length >= input.maxConcurrent) return { acquired: false };
      const fencingToken = ++fence;
      records.set(input.key, { ...input, expiresAt: input.now + input.leaseMs, fencingToken });
      return { acquired: true, fencingToken, expiresAt: input.now + input.leaseMs };
    },
    async renew(input) {
      const current = records.get(input.key);
      if (!current || current.actorId !== input.actorId || current.action !== input.action || current.token !== input.token ||
          current.fencingToken !== input.fencingToken || current.expiresAt <= input.now) return false;
      const expiresAt = input.now + input.leaseMs;
      records.set(input.key, { ...current, expiresAt });
      return { renewed: true, expiresAt };
    },
    async release(input) {
      const current = records.get(input.key);
      if (!current || current.actorId !== input.actorId || current.action !== input.action || current.token !== input.token ||
          current.fencingToken !== input.fencingToken || current.expiresAt <= input.now) return false;
      records.delete(input.key);
      return true;
    }
  };
  const lock = new DurableExecutionLock({
    store,
    authorize: async () => allowed,
    clock: () => now,
    createToken: () => `synthetic-token-${++serial}`,
    maxLeaseMs: 5000
  });
  return { lock, records, setNow: value => { now = value; } };
}

const actor = { id: "user-1", roles: ["worker"] };
const request = { actor, scope: "job", resourceId: "job-42", action: "process", leaseMs: 1000 };

test("acquires an isolated lock with a monotonic fencing token", async () => {
  const { lock } = fixture();
  const handle = await lock.acquire(request);
  assert.equal(handle.actorId, actor.id);
  assert.equal(handle.fencingToken, 1);
  assert.equal(Object.isFrozen(handle), true);
});

test("rejects unauthorized callers before touching the store", async () => {
  const { lock, records } = fixture({ allowed: false });
  await assert.rejects(lock.acquire(request), LockDeniedError);
  assert.equal(records.size, 0);
});

test("rejects a second active owner and prevents cross-owner release", async () => {
  const { lock } = fixture();
  const handle = await lock.acquire(request);
  await assert.rejects(lock.acquire({ ...request, actor: { id: "user-2" } }), LockBusyError);
  await assert.rejects(lock.release({ actor: { id: "user-2" }, handle }), LockDeniedError);
});

test("expired lease can be reacquired with a higher fencing token", async () => {
  const { lock, setNow } = fixture();
  const first = await lock.acquire(request);
  setNow(2001);
  const second = await lock.acquire(request);
  assert.ok(second.fencingToken > first.fencingToken);
  assert.equal(await lock.release({ actor, handle: first }), false);
  assert.equal(await lock.release({ actor, handle: second }), true);
});

test("renews only the current unexpired owner lease", async () => {
  const { lock, setNow } = fixture();
  const handle = await lock.acquire(request);
  const renewed = await lock.renew({ actor, handle, leaseMs: 2000 });
  assert.equal(renewed.expiresAt, 3000);
  setNow(3000);
  await assert.rejects(lock.renew({ actor, handle: renewed, leaseMs: 1000 }), LockBusyError);
});

test("enforces lease and admission parameter bounds", async () => {
  const { lock } = fixture();
  await assert.rejects(lock.acquire({ ...request, leaseMs: 0 }), RangeError);
  await assert.rejects(lock.acquire({ ...request, maxConcurrent: 0 }), RangeError);
});

test("requires a real authorization callback and durable adapter contract", () => {
  assert.throws(() => new DurableExecutionLock({ store: {}, authorize: async () => true, createToken: () => "x" }), TypeError);
  assert.throws(() => new DurableExecutionLock({ store: {}, createToken: () => "x" }), TypeError);
});


test("simultaneous acquisition attempts for one resource admit exactly one owner", async () => {
  const { lock, records } = fixture();
  const actors = [{ id: "racer-1" }, { id: "racer-2" }];
  const results = await Promise.allSettled(
    actors.map(racingActor => lock.acquire({ ...request, actor: racingActor }))
  );

  const acquired = results.filter(result => result.status === "fulfilled");
  const rejected = results.filter(result => result.status === "rejected");
  assert.equal(acquired.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof LockBusyError);
  assert.equal(records.size, 1);
});

test("concurrent distinct-resource attempts respect shared admission capacity", async () => {
  const { lock, records } = fixture();
  const results = await Promise.allSettled([
    lock.acquire({ ...request, resourceId: "job-alpha" }),
    lock.acquire({ ...request, resourceId: "job-beta" })
  ]);

  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const rejected = results.find(result => result.status === "rejected");
  assert.ok(rejected.reason instanceof LockBusyError);
  assert.equal(records.size, 1);
});

test("stale fencing owner cannot renew or release the replacement lease", async () => {
  const { lock, setNow, records } = fixture();
  const first = await lock.acquire(request);
  setNow(2001);
  const replacement = await lock.acquire(request);

  await assert.rejects(
    lock.renew({ actor, handle: first, leaseMs: 1000 }),
    LockBusyError
  );
  assert.equal(await lock.release({ actor, handle: first }), false);
  assert.equal(records.get(first.key).fencingToken, replacement.fencingToken);
  assert.equal(await lock.release({ actor, handle: replacement }), true);
});


test("rejects invalid clock values before renew or release reaches the adapter", async () => {
  const { lock, setNow } = fixture();
  const handle = await lock.acquire(request);
  setNow(Number.NaN);
  await assert.rejects(lock.renew({ actor, handle, leaseMs: 1000 }), TypeError);
  await assert.rejects(lock.release({ actor, handle }), TypeError);
});

test("rejects malformed lock handles before authorization or store access", async () => {
  let authorizationCalls = 0;
  const guarded = new DurableExecutionLock({
    store: {
      tryAcquire: async () => ({ acquired: false }),
      renew: async () => { throw new Error("store should not be called"); },
      release: async () => { throw new Error("store should not be called"); }
    },
    authorize: async () => { authorizationCalls++; return true; },
    clock: () => 1000,
    createToken: () => "test-token"
  });
  const handle = await fixture().lock.acquire(request);
  await assert.rejects(
    guarded.renew({ actor, handle: { ...handle, action: "" }, leaseMs: 1000 }),
    LockDeniedError
  );
  assert.equal(authorizationCalls, 0);
});

test("identity and lease fields cannot change while authorization is pending", async () => {
  const { lock, records } = fixture();
  const mutable = { ...actor };
  const pending = lock.acquire({ ...request, actor: mutable });
  mutable.id = "swapped";
  const handle = { ...await pending };
  assert.equal(handle.actorId, actor.id);
  const renew = lock.renew({ actor, handle, leaseMs: 2000 });
  handle.token = "swapped";
  const renewed = await renew;
  assert.equal(renewed.token, records.get(handle.key).token);
  const copy = { ...renewed };
  const release = lock.release({ actor, handle: copy });
  copy.key = "swapped";
  assert.equal(await release, true);
});

test("key substitution and unauthorized operations leave the current lease intact", async () => {
  const { lock, records } = fixture();
  const seen = [];
  lock.authorize = async ({ operation }) => {
    seen.push(operation);
    return operation === "acquire";
  };
  const handle = await lock.acquire(request);
  await assert.rejects(lock.release({ actor, handle: { ...handle, resourceId: "other" } }), LockDeniedError);
  await assert.rejects(lock.renew({ actor, handle, leaseMs: 1000 }), LockDeniedError);
  await assert.rejects(lock.release({ actor, handle }), LockDeniedError);
  assert.deepEqual(seen, ["acquire", "renew", "release"]);
  assert.equal(records.size, 1);
});

test("invalid store receipts cannot fall back to client time or imply success", async () => {
  const { lock } = fixture();
  const handle = await lock.acquire(request);
  lock.store.tryAcquire = async () => ({ acquired: true, fencingToken: 2 });
  lock.store.renew = async () => ({ renewed: true, expiresAt: Number.NaN });
  lock.store.release = async () => ({ released: true });
  await assert.rejects(lock.acquire(request), /expiresAt/);
  await assert.rejects(lock.renew({ actor, handle, leaseMs: 1000 }), /expiresAt/);
  await assert.rejects(lock.release({ actor, handle }), /release receipt/);
});
