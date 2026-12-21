/**
 * C07 — Durable Execution Lock (isolated proposal).
 *
 * This module is intentionally unregistered. It coordinates an atomic durable
 * store adapter; it does not provide persistence itself and must not be wired
 * into application routes until a real transactional adapter is independently
 * reviewed.
 */
const MAX_SAFE_LEASE_MS = 15 * 60 * 1000;

function requiredString(value, name) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value.trim();
}

function validActor(actor) {
  return actor && typeof actor.id === "string" && actor.id.trim() !== "";
}

export class LockDeniedError extends Error {
  constructor(message = "Execution lock authorization denied") {
    super(message);
    this.name = "LockDeniedError";
  }
}

export class LockBusyError extends Error {
  constructor(message = "Execution is already locked or admission capacity is full") {
    super(message);
    this.name = "LockBusyError";
  }
}

export class DurableExecutionLock {
  constructor({ store, authorize, clock = Date.now, createToken, maxLeaseMs = MAX_SAFE_LEASE_MS }) {
    if (!store || typeof store.tryAcquire !== "function" ||
        typeof store.renew !== "function" || typeof store.release !== "function") {
      throw new TypeError("store must implement atomic tryAcquire, renew and release");
    }
    if (typeof authorize !== "function") throw new TypeError("authorize must be provided");
    if (typeof clock !== "function") throw new TypeError("clock must be a function");
    if (typeof createToken !== "function") throw new TypeError("createToken must be provided");
    if (!Number.isSafeInteger(maxLeaseMs) || maxLeaseMs < 1 || maxLeaseMs > MAX_SAFE_LEASE_MS) {
      throw new RangeError("maxLeaseMs is outside the permitted range");
    }
    this.store = store;
    this.authorize = authorize;
    this.clock = clock;
    this.createToken = createToken;
    this.maxLeaseMs = maxLeaseMs;
  }

  async acquire({ actor, scope, resourceId, action, leaseMs, maxConcurrent = 1 }) {
    if (!validActor(actor)) throw new LockDeniedError("Authenticated actor is required");
    scope = requiredString(scope, "scope");
    resourceId = requiredString(resourceId, "resourceId");
    action = requiredString(action, "action");
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > this.maxLeaseMs) {
      throw new RangeError("leaseMs is outside the permitted range");
    }
    if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 1000) {
      throw new RangeError("maxConcurrent must be between 1 and 1000");
    }

    const permitted = await this.authorize({ actor, scope, resourceId, action });
    if (permitted !== true) throw new LockDeniedError();

    const now = this.#now();
    const token = requiredString(this.createToken(), "lock token");
    const key = JSON.stringify([scope, resourceId]);
    const result = await this.store.tryAcquire({
      key, scope, resourceId, actorId: actor.id, action, token,
      now, leaseMs, maxConcurrent
    });
    if (!result || result.acquired !== true) throw new LockBusyError();

    if (!Number.isSafeInteger(result.fencingToken) || result.fencingToken < 1) {
      throw new Error("Store contract violation: fencingToken is required");
    }
    return Object.freeze({
      key, scope, resourceId, actorId: actor.id, action, token,
      fencingToken: result.fencingToken, expiresAt: result.expiresAt ?? now + leaseMs
    });
  }

  async renew({ actor, handle, leaseMs }) {
    this.#validateHandle(actor, handle);
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > this.maxLeaseMs) {
      throw new RangeError("leaseMs is outside the permitted range");
    }
    const permitted = await this.authorize({
      actor, scope: handle.scope, resourceId: handle.resourceId, action: handle.action
    });
    if (permitted !== true) throw new LockDeniedError();
    const now = this.#now();
    const expiresAt = now + leaseMs;
    const renewed = await this.store.renew({
      key: handle.key, scope: handle.scope, resourceId: handle.resourceId,
      actorId: actor.id, action: handle.action, token: handle.token,
      fencingToken: handle.fencingToken, now, leaseMs
    });
    if (!(renewed === true || renewed?.renewed === true)) throw new LockBusyError("Lock is expired, stale, or no longer owned");
    return Object.freeze({ ...handle, expiresAt: renewed?.expiresAt ?? expiresAt });
  }

  async release({ actor, handle }) {
    this.#validateHandle(actor, handle);
    const permitted = await this.authorize({
      actor, scope: handle.scope, resourceId: handle.resourceId, action: handle.action
    });
    if (permitted !== true) throw new LockDeniedError();
    return this.store.release({
      key: handle.key, scope: handle.scope, resourceId: handle.resourceId,
      actorId: actor.id, action: handle.action, token: handle.token,
      fencingToken: handle.fencingToken, now: this.#now()
    });
  }

  #now() {
    const now = this.clock();
    if (!Number.isSafeInteger(now) || now < 0) {
      throw new TypeError("clock must return a non-negative safe-integer timestamp");
    }
    return now;
  }

  #validateHandle(actor, handle) {
    if (!validActor(actor) || !handle || actor.id !== handle.actorId ||
        typeof handle.key !== "string" || handle.key.trim() === "" ||
        typeof handle.scope !== "string" || handle.scope.trim() === "" ||
        typeof handle.resourceId !== "string" || handle.resourceId.trim() === "" ||
        typeof handle.action !== "string" || handle.action.trim() === "" ||
        typeof handle.token !== "string" || handle.token.trim() === "" ||
        !Number.isSafeInteger(handle.fencingToken) || handle.fencingToken < 1 ||
        !Number.isSafeInteger(handle.expiresAt) || handle.expiresAt < 0) {
      throw new LockDeniedError("Lock handle does not belong to the authenticated actor or is malformed");
    }
  }
}
