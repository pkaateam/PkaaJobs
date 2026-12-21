/**
 * Isolated PostgreSQL adapter. A pg-compatible Pool is injected by the caller;
 * this module does not connect, read environment variables, or run migrations.
 */
export class AdmissionConfigurationError extends Error {
  constructor(message) { super(message); this.name = "AdmissionConfigurationError"; }
}

function required(input) {
  if (!input || typeof input.scope !== "string" || !input.scope ||
      typeof input.resourceId !== "string" || !input.resourceId) {
    throw new TypeError("scope and resourceId are required");
  }
}

function timestampMs(value) {
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isSafeInteger(ms) || ms < 0) throw new Error("Invalid database timestamp");
  return ms;
}

async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* retain original error */ }
    throw error;
  } finally {
    client.release();
  }
}

export class PostgresDurableExecutionStore {
  constructor({ pool }) {
    if (!pool || typeof pool.connect !== "function") throw new TypeError("A pg-compatible pool is required");
    this.pool = pool;
  }

  async tryAcquire(input) {
    required(input);
    if (!Number.isSafeInteger(input.leaseMs) || input.leaseMs < 1 ||
        !Number.isSafeInteger(input.maxConcurrent) || input.maxConcurrent < 1 || input.maxConcurrent > 1000) {
      throw new RangeError("Invalid lease or admission capacity");
    }
    return inTransaction(this.pool, async client => {
      // One transaction-scoped lock serializes all admission decisions in this scope.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('c07:scope:' || $1, 0))", [input.scope]);
      await client.query(
        "INSERT INTO c07_proposal.admission_scopes(scope, max_concurrent) VALUES ($1, $2) ON CONFLICT (scope) DO NOTHING",
        [input.scope, input.maxConcurrent]
      );
      const policy = await client.query(
        "SELECT max_concurrent FROM c07_proposal.admission_scopes WHERE scope = $1 FOR UPDATE", [input.scope]
      );
      if (policy.rows[0].max_concurrent !== input.maxConcurrent) {
        throw new AdmissionConfigurationError("maxConcurrent differs from the persisted policy for this scope");
      }

      const current = await client.query(
        "SELECT 1 FROM c07_proposal.execution_locks WHERE scope = $1 AND resource_id = $2 AND expires_at > clock_timestamp()",
        [input.scope, input.resourceId]
      );
      if (current.rowCount) return { acquired: false };

      const capacity = await client.query(
        "SELECT count(*)::integer AS active_count FROM c07_proposal.execution_locks WHERE scope = $1 AND expires_at > clock_timestamp()",
        [input.scope]
      );
      if (capacity.rows[0].active_count >= input.maxConcurrent) return { acquired: false };

      const result = await client.query(
        `INSERT INTO c07_proposal.execution_locks
          (scope, resource_id, actor_id, action, lock_token, fencing_token, expires_at)
         VALUES ($1, $2, $3, $4, $5, nextval('c07_proposal.fencing_token_seq'),
                 clock_timestamp() + ($6 * interval '1 millisecond'))
         ON CONFLICT (scope, resource_id) DO UPDATE SET
           actor_id = EXCLUDED.actor_id, action = EXCLUDED.action,
           lock_token = EXCLUDED.lock_token, fencing_token = EXCLUDED.fencing_token,
           expires_at = EXCLUDED.expires_at
         WHERE c07_proposal.execution_locks.expires_at <= clock_timestamp()
         RETURNING fencing_token, expires_at`,
        [input.scope, input.resourceId, input.actorId, input.action, input.token, input.leaseMs]
      );
      if (result.rowCount !== 1) return { acquired: false };
      const fencingToken = Number(result.rows[0].fencing_token);
      if (!Number.isSafeInteger(fencingToken) || fencingToken < 1) {
        throw new Error("PostgreSQL fencing token exceeds the JavaScript safe-integer range");
      }
      return { acquired: true, fencingToken, expiresAt: timestampMs(result.rows[0].expires_at) };
    });
  }

  async renew(input) {
    required(input);
    if (!Number.isSafeInteger(input.leaseMs) || input.leaseMs < 1) throw new RangeError("Invalid leaseMs");
    return inTransaction(this.pool, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('c07:scope:' || $1, 0))", [input.scope]);
      const result = await client.query(
        `UPDATE c07_proposal.execution_locks
            SET expires_at = clock_timestamp() + ($7 * interval '1 millisecond')
          WHERE scope = $1 AND resource_id = $2 AND actor_id = $3
            AND action = $4 AND lock_token = $5 AND fencing_token = $6
            AND expires_at > clock_timestamp()
          RETURNING expires_at`,
        [input.scope, input.resourceId, input.actorId, input.action, input.token, input.fencingToken, input.leaseMs]
      );
      return result.rowCount === 1
        ? { renewed: true, expiresAt: timestampMs(result.rows[0].expires_at) }
        : { renewed: false };
    });
  }

  async release(input) {
    required(input);
    return inTransaction(this.pool, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('c07:scope:' || $1, 0))", [input.scope]);
      const result = await client.query(
        `DELETE FROM c07_proposal.execution_locks
          WHERE scope = $1 AND resource_id = $2 AND actor_id = $3
            AND action = $4 AND lock_token = $5 AND fencing_token = $6
            AND expires_at > clock_timestamp()`,
        [input.scope, input.resourceId, input.actorId, input.action, input.token, input.fencingToken]
      );
      return result.rowCount === 1;
    });
  }
}
