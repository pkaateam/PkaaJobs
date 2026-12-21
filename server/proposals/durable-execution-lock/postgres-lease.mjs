// Internal transaction primitives shared by the proposal store and synthetic writer.
export class AdmissionConfigurationError extends Error {
  constructor(message) { super(message); this.name = "AdmissionConfigurationError"; }
}

function timestampMs(value) {
  if (value == null) throw new Error("Missing database timestamp");
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isSafeInteger(ms) || ms < 0) throw new Error("Invalid database timestamp");
  return ms;
}

export const writerScope = "c07:synthetic-writer";

export function boundedLease(ms) {
  if (!Number.isSafeInteger(ms) || ms < 1 || ms > 900_000) throw new RangeError("Invalid leaseMs");
}

export async function inScope(pool, scope, work) {
  const client = await pool.connect();
  let discard = false;
  let committing = false;
  try {
    // Take a fresh snapshot after waiting for the previous scope holder.
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    // Set server-side limits before taking a scope/row lock. A disconnected
    // client with an open transaction must not hold admission indefinitely.
    // A caller still requires bounded pool connect/query handling; these
    // settings only govern work once PostgreSQL receives the statements.
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '5s'");
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('c07:scope:' || $1, 0))", [scope]);
    const result = await work(client);
    committing = true;
    const receipt = await client.query("COMMIT");
    if (receipt.command !== "COMMIT") throw new Error("Missing COMMIT acknowledgement");
    return result;
  } catch (error) {
    discard = committing;
    try { await client.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function lockedLease(client, { scope, resourceId }) {
  // Do not evaluate expiry until after any row-level wait has finished.
  const result = await client.query(
    `SELECT fencing_token, expires_at::text AS deadline, action, actor_id
       FROM c07_proposal.execution_locks
      WHERE scope = $1 AND resource_id = $2 FOR UPDATE`, [scope, resourceId]
  );
  return result.rows[0];
}

// Include staged changes and their audit in the same expiry decision. Retain
// the original row and scope locks on rollback. Never round timestamps in JS.
export async function withinLease(client, scope, prior, stage, extraDeadlines = []) {
  await client.query("SAVEPOINT lease_change");
  const result = await stage();
  if (!result) {
    await client.query("ROLLBACK TO SAVEPOINT lease_change");
    return null;
  }
  const deadlines = [...extraDeadlines];
  if (prior) deadlines.push(prior.deadline);
  if (result.acquired || result.renewed) deadlines.push(result.deadline);
  if (!deadlines.length || deadlines.some(d => typeof d !== "string" || !d)) {
    throw new Error("Missing lease deadline");
  }
  const check = await client.query(
    `UPDATE c07_proposal.admission_scopes
        SET last_guard_deadline = (SELECT min(d) FROM unnest($1::timestamptz[]) AS dates(d))
      WHERE scope = $2 AND clock_timestamp() < ALL($1::timestamptz[])
        AND EXISTS (
          SELECT 1 FROM pg_trigger WHERE tgrelid = 'c07_proposal.admission_scopes'::regclass
            AND tgname = 'c07_lease_deadline' AND tgenabled IN ('O', 'A')
            AND tgdeferrable AND tginitdeferred
            AND tgfoid = 'c07_proposal.check_deadline_at_commit()'::regprocedure
        )
      RETURNING true AS valid`, [deadlines, scope]
  );
  if (check.rows[0]?.valid === true) return result;
  await client.query("ROLLBACK TO SAVEPOINT lease_change");
  return null;
}

export async function reserve(client, input) {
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
       acquired_at = clock_timestamp(), expires_at = EXCLUDED.expires_at
     WHERE c07_proposal.execution_locks.expires_at <= clock_timestamp()
     RETURNING fencing_token, expires_at, expires_at::text AS deadline`,
    [input.scope, input.resourceId, input.actorId, input.action, input.token, input.leaseMs]
  );
  if (result.rowCount !== 1) return { acquired: false };
  const fencingToken = Number(result.rows[0].fencing_token);
  if (!Number.isSafeInteger(fencingToken) || fencingToken < 1) {
    throw new Error("PostgreSQL fencing token exceeds the JavaScript safe-integer range");
  }
  return { acquired: true, fencingToken, expiresAt: timestampMs(result.rows[0].expires_at), deadline: result.rows[0].deadline };
}

export async function changeLease(client, input, operation) {
  if (operation === "renew") {
    const result = await client.query(
      `UPDATE c07_proposal.execution_locks
          SET expires_at = clock_timestamp() + ($7 * interval '1 millisecond')
        WHERE scope = $1 AND resource_id = $2 AND actor_id = $3
          AND action = $4 AND lock_token = $5 AND fencing_token = $6
          AND expires_at > clock_timestamp()
        RETURNING expires_at, expires_at::text AS deadline`,
      [input.scope, input.resourceId, input.actorId, input.action, input.token, input.fencingToken, input.leaseMs]
    );
    return result.rowCount === 1
      ? { renewed: true, expiresAt: timestampMs(result.rows[0].expires_at), deadline: result.rows[0].deadline }
      : { renewed: false };
  }
  if (operation !== "release") throw new Error("Unknown lease operation");
  const result = await client.query(
    `DELETE FROM c07_proposal.execution_locks
      WHERE scope = $1 AND resource_id = $2 AND actor_id = $3
        AND action = $4 AND lock_token = $5 AND fencing_token = $6
        AND expires_at > clock_timestamp()`,
    [input.scope, input.resourceId, input.actorId, input.action, input.token, input.fencingToken]
  );
  return { released: result.rowCount === 1 };
}
