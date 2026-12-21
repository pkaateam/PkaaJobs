/**
 * Isolated C07 writer exercise. Only a marker in c07_proposal can be written.
 * There is deliberately no Git, CI, product, callback or network executor.
 */
import { randomUUID } from "node:crypto";
import {
  boundedLease, changeLease, inScope, lockedLease, reserve, withinLease, writerScope
} from "./postgres-lease.mjs";

const effects = new Set(["write", "dispatch", "rerun"]);
const operations = new Set(["acquire", "renew", "release", "revoke", ...effects]);
const channels = new Set(["manual", "scheduled", "api", "git", "automation"]);
const fields = ["repository", "branch", "baseSha", "decisionId", "packageId", "purpose"];
const label = value => typeof value === "string" && /^synthetic-[a-z0-9-]{1,80}$/.test(value);
const fence = n => Number.isSafeInteger(n) && n > 0;

function bindingOf(policy) {
  return {
    repository: policy.repository, branch: policy.branch, baseSha: policy.base_sha,
    decisionId: policy.decision_id, packageId: policy.package_id, purpose: policy.purpose,
    principal: policy.principal, controller: policy.controller
  };
}

async function journal(client, event) {
  const result = await client.query(
    `INSERT INTO c07_proposal.writer_events
      (actor_id, operation, channel, binding, observed_branch, observed_sha,
       fencing_token, lease_until, request_id, outcome)
     VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10)`,
    [event.actor, event.operation, event.channel, event.binding, event.policy?.observed_branch,
      event.policy?.observed_sha, event.fencingToken, event.deadline, event.requestId, event.outcome]
  );
  if (result.rowCount !== 1) throw new Error("Missing synthetic audit record");
}

async function stageEffect(client, input, operation, requestId) {
  const result = await client.query(
    `INSERT INTO c07_proposal.synthetic_effects (request_id, fencing_token, operation)
     SELECT $7, fencing_token, $8 FROM c07_proposal.execution_locks
      WHERE scope = $1 AND resource_id = $2 AND actor_id = $3 AND action = $4
        AND lock_token = $5 AND fencing_token = $6 AND expires_at > clock_timestamp()
     ON CONFLICT (request_id) DO NOTHING`,
    [input.scope, input.resourceId, input.actorId, input.action, input.token,
      input.fencingToken, requestId, operation]
  );
  return result.rowCount === 1 ? { recorded: true } : null;
}

export class SyntheticWriterGate {
  #pool;
  #identify;
  #observeHead;

  constructor({ pool, identify, observeHead }) {
    if (typeof pool?.connect !== "function" || typeof identify !== "function") {
      throw new TypeError("Test pool and identity resolver required");
    }
    this.#pool = pool;
    this.#identify = identify;
    if (observeHead !== undefined && typeof observeHead !== "function") throw new TypeError("Invalid head observer");
    this.#observeHead = observeHead;
  }

  async request({ session, operation, channel, binding, handle, leaseMs, requestId }) {
    if (!operations.has(operation) || !channels.has(channel)) throw new TypeError("Unknown writer request");
    if (operation === "acquire" || operation === "renew") boundedLease(leaseMs);
    const expected = Object.freeze({ ...binding });
    const { token, fencingToken } = { ...handle };
    const identity = await this.#identify(session, Object.freeze({
      operation, channel, binding: expected, handle: Object.freeze({ token, fencingToken }),
      leaseMs, requestId
    }));
    // Legacy symbol identities remain synthetic fixtures only. A signed
    // identity is an exact, expiring assertion from the trusted verifier.
    const claim = identity && typeof identity === "object" ? Object.freeze({ ...identity }) : null;
    const signed = claim && label(claim.principal) && label(requestId) &&
      claim.requestId === requestId && Number.isSafeInteger(claim.expiresAt) &&
      claim.expiresAt > 0 && claim.expiresAt <= 8640000000000000;
    const actor = signed ? claim.principal : label(identity) ? identity : "unidentified";
    const identityDeadline = signed ? new Date(claim.expiresAt).toISOString() : null;

    let proposedEvent;
    return inScope(this.#pool, writerScope, async client => {
      // Read policy and the mock repository head under the same transaction.
      const { rows: [policy] } = await client.query(
        "SELECT * FROM c07_proposal.writer_policy WHERE singleton FOR UPDATE"
      );
      const approved = policy && bindingOf(policy);
      const event = {
        actor, operation, channel, policy, binding: approved,
        fencingToken: fence(fencingToken) ? fencingToken : null,
        requestId: label(requestId) ? requestId : null
      };
      const deny = async outcome => {
        await journal(client, { ...event, outcome });
        return { allowed: false, reason: outcome };
      };
      if (!policy) return deny("no-policy");
      const revoking = operation === "revoke";
      if (actor !== (revoking ? policy.controller : policy.principal)) return deny("unauthorized");
      if (!fields.every(key => expected[key] === approved[key])) return deny("binding-mismatch");
      if (signed) {
        if (!this.#observeHead) return deny("identity-observer-required");
        const currentIdentity = await client.query("SELECT clock_timestamp() < $1::timestamptz AS live", [identityDeadline]);
        if (currentIdentity.rows[0]?.live !== true) return deny("identity-expired");
        const replay = await client.query(
          "SELECT 1 FROM c07_proposal.writer_events WHERE request_id=$1 AND outcome='accepted'", [requestId]
        );
        if (replay.rowCount) return deny("intent-replayed");
      }
      if (!revoking) {
        if (policy.suspended !== false) return deny("suspended");
        if (policy.observed_branch !== policy.branch || policy.observed_sha !== policy.base_sha) {
          return deny("head-drift");
        }
        if (signed) {
          const observation = await this.#observeHead(Object.freeze({
            repository: approved.repository, branch: approved.branch
          }));
          if (observation?.repository !== approved.repository || observation.branch !== approved.branch ||
              observation.sha !== approved.baseSha) return deny("independent-head-drift");
        }
      }
      if (effects.has(operation) && (operation !== approved.purpose || !event.requestId)) {
        return deny("unapproved-effect");
      }
      const acquiring = operation === "acquire";
      if (!acquiring && (!fence(fencingToken) || (!revoking && (typeof token !== "string" || !token)))) {
        return deny("invalid-handle");
      }
      const input = {
        scope: writerScope, resourceId: policy.repository, actorId: policy.principal,
        action: JSON.stringify(approved), maxConcurrent: 1, leaseMs, fencingToken,
        token: acquiring ? randomUUID() : token
      };
      const current = await lockedLease(client, input);
      if (!acquiring && (!current || String(current.fencing_token) !== String(fencingToken))) {
        return deny("stale-fence");
      }
      // No external side effects inside the savepoint. If an audit insert or
      // marker blocks beyond expiry, discard it along with any lease change.
      const change = await withinLease(client, writerScope, acquiring ? null : current, async () => {
        let result;
        if (acquiring) {
          result = await reserve(client, input);
          if (!result.acquired) return null;
          if (current) {
            await journal(client, {
              ...event, actor: current.actor_id, operation: "expire", binding: current.action,
              fencingToken: current.fencing_token, deadline: current.deadline, outcome: "replaced"
            });
          }
        } else if (effects.has(operation)) {
          result = await stageEffect(client, input, operation, requestId);
          if (!result) return null;
        } else if (revoking) {
          // The independent controller targets the exact generation without
          // receiving the holder's secret. Suspension never prevents revocation.
          const revoked = await client.query(
            `DELETE FROM c07_proposal.execution_locks
              WHERE scope=$1 AND resource_id=$2 AND fencing_token=$3
                AND expires_at > clock_timestamp()`,
            [input.scope, input.resourceId, fencingToken]
          );
          if (revoked.rowCount !== 1) return null;
          result = { revoked: true };
        } else {
          result = await changeLease(client, input, operation);
          if (!result.renewed && !result.released) return null;
        }
        proposedEvent = {
          ...event, outcome: "accepted", fencingToken: result.fencingToken ?? fencingToken,
          deadline: result.deadline ?? current?.deadline
        };
        await journal(client, proposedEvent);
        return result;
      }, identityDeadline ? [identityDeadline] : []);
      if (!change) return deny("lease-or-request-rejected");
      if (!acquiring && operation !== "renew") return { allowed: true };
      return {
        allowed: true,
        handle: Object.freeze({
          token: input.token, fencingToken: change.fencingToken ?? fencingToken, expiresAt: change.expiresAt
        })
      };
    }).catch(async error => {
      // Only a definitive constraint rejection is a known rollback. Never
      // convert a lost acknowledgement to a denial or replay the operation.
      if (!proposedEvent || error.code !== "23514" || error.constraint !== "c07_lease_deadline") {
        throw error;
      }
      const outcome = "expired-at-commit";
      await inScope(this.#pool, writerScope, client => journal(client, { ...proposedEvent, outcome }));
      return { allowed: false, reason: outcome };
    });
  }
}
