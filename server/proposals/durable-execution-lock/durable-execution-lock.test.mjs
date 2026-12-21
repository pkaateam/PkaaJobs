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
      records.set(input.key, { ...input, fencingToken });
      return { acquired: true, fencingToken };
    },
    async renew(input) {
      const current = records.get(input.key);
      if (!current || current.actorId !== input.actorId || current.token !== input.token ||
          current.fencingToken !== input.fencingToken || current.expiresAt <= input.now) return false;
      records.set(input.key, { ...current, expiresAt: input.expiresAt });
      return true;
    },
    async release(input) {
      const current = records.get(input.key);
      if (!current || current.actorId !== input.actorId || current.token !== input.token ||
          current.fencingToken !== input.fencingToken) return false;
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
