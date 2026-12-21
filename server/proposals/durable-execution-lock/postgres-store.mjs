/**
 * Isolated adapter. A pg-compatible pool is injected by the caller.
 * No connections are created on import and no migrations run here.
 */
import {
  boundedLease, changeLease, inScope, lockedLease, reserve, withinLease, writerScope
} from "./postgres-lease.mjs";
export { AdmissionConfigurationError } from "./postgres-lease.mjs";

function snapshot(request) {
  const input = Object.freeze({ ...request });
  for (const field of ["scope", "resourceId", "actorId", "action", "token"]) {
    const value = input[field];
    if (typeof value !== "string" || !value || value !== value.trim() || value.includes("\0")) {
      throw new TypeError(`Invalid ${field}`);
    }
  }
  if (input.scope === writerScope) throw new Error("Reserved synthetic writer scope");
  return input;
}

export class PostgresDurableExecutionStore {
  constructor({ pool }) {
    if (!pool || typeof pool.connect !== "function") throw new TypeError("A pg-compatible pool is required");
    this.pool = pool;
  }

  async tryAcquire(request) {
    const input = snapshot(request);
    boundedLease(input.leaseMs);
    if (!Number.isSafeInteger(input.maxConcurrent) || input.maxConcurrent < 1 || input.maxConcurrent > 1000) {
      throw new RangeError("Invalid admission capacity");
    }
    return inScope(this.pool, input.scope, async client => {
      await lockedLease(client, input);
      const grant = await withinLease(client, input.scope, null, async () => {
        const result = await reserve(client, input);
        return result.acquired ? result : null;
      });
      return grant
        ? { acquired: true, fencingToken: grant.fencingToken, expiresAt: grant.expiresAt }
        : { acquired: false };
    });
  }

  async #change(request, operation) {
    const input = snapshot(request);
    if (operation === "renew") boundedLease(input.leaseMs);
    if (!Number.isSafeInteger(input.fencingToken) || input.fencingToken < 1) {
      throw new TypeError("Invalid fencingToken");
    }
    return inScope(this.pool, input.scope, async client => {
      const current = await lockedLease(client, input);
      if (!current) return null;
      return withinLease(client, input.scope, current, async () => {
        const result = await changeLease(client, input, operation);
        return result.renewed || result.released ? result : null;
      });
    });
  }

  async renew(request) {
    const result = await this.#change(request, "renew");
    return result ? { renewed: true, expiresAt: result.expiresAt } : { renewed: false };
  }

  async release(request) {
    return (await this.#change(request, "release"))?.released === true;
  }
}
