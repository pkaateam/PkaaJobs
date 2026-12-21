// Synthetic evidence checkpoint. No private key or trusted anchor is read
// from the audited database. The caller must retain them independently.
import { createHash, sign, verify } from "node:crypto";

const effectOps = new Set(["write", "dispatch", "rerun"]);
const domain = "pkaajobs-c07-synthetic-evidence-v1";
const namespacePattern = /^synthetic\/[a-z0-9-]{1,80}$/;

function validateRows(rows, width) {
  if (!Array.isArray(rows)) throw new TypeError("Invalid evidence rows");
  let prior = 0n;
  return rows.map(row => {
    if (!Array.isArray(row) || row.length !== width ||
        row.some(value => value !== null && typeof value !== "string") ||
        !/^[1-9][0-9]*$/.test(row[0] ?? "")) throw new TypeError("Invalid evidence row");
    const id = BigInt(row[0]);
    if (id <= prior) throw new Error("Evidence order or duplicate identity");
    prior = id;
    return [...row];
  });
}

function normalized(snapshot) {
  const events = validateRows(snapshot?.events, 8);
  const receipts = validateRows(snapshot?.receipts, 13);
  const accepted = events.filter(row => row[7] === "accepted" && effectOps.has(row[3]));
  if (accepted.length !== receipts.length) throw new Error("Missing or orphaned evidence receipt");
  for (let i = 0; i < accepted.length; i++) {
    const e = accepted[i];
    const r = receipts[i];
    // Receipt ID, request, fence, operation, actor, channel, acceptance time.
    if (e[0] !== r[0] || e[6] !== r[1] || e[5] !== r[2] || e[3] !== r[3] ||
        e[2] !== r[4] || e[4] !== r[5] || e[1] !== r[11]) {
      throw new Error("Receipt and acceptance mismatch");
    }
  }
  return { events, receipts };
}

const digest = rows => createHash("sha256").update(JSON.stringify(rows)).digest("hex");
function payload(anchor) {
  return Buffer.from(JSON.stringify([
    domain, anchor.namespace, anchor.events, anchor.receipts, anchor.eventsHash, anchor.receiptsHash
  ]));
}

export async function captureEvidence(reader) {
  // One statement supplies a consistent MVCC snapshot. IDs and timestamps
  // remain text (no JavaScript bigint rounding or millisecond truncation).
  const result = await reader.query(`SELECT
    COALESCE((SELECT jsonb_agg(jsonb_build_array(
      event_id::text, (recorded_at AT TIME ZONE 'UTC')::text, actor_id, operation, channel,
      fencing_token::text, request_id, outcome) ORDER BY event_id)
      FROM c07_proposal.observed_events), '[]'::jsonb) AS events,
    COALESCE((SELECT jsonb_agg(jsonb_build_array(
      event_id::text, request_id, fencing_token::text, operation, actor_id, channel,
      decision_id, package_id, observed_branch, observed_sha,
      (marker_at AT TIME ZONE 'UTC')::text, (accepted_at AT TIME ZONE 'UTC')::text,
      (lease_until AT TIME ZONE 'UTC')::text) ORDER BY event_id)
      FROM c07_proposal.observed_receipts), '[]'::jsonb) AS receipts`);
  if (result.rows.length !== 1) throw new Error("Missing evidence snapshot");
  return normalized(result.rows[0]);
}

export function sealEvidence(snapshot, namespace, privateKey) {
  if (!namespacePattern.test(namespace) || privateKey?.asymmetricKeyType !== "ed25519") {
    throw new TypeError("Synthetic namespace and Ed25519 signing key required");
  }
  const { events, receipts } = normalized(snapshot);
  const anchor = {
    namespace, events: events.length, receipts: receipts.length,
    eventsHash: digest(events), receiptsHash: digest(receipts)
  };
  return Object.freeze({ ...anchor, signature: sign(null, payload(anchor), privateKey).toString("base64") });
}

export function verifyEvidence(anchor, snapshot, expectedNamespace, trustedPublicKey) {
  try {
    if (!namespacePattern.test(expectedNamespace) || anchor?.namespace !== expectedNamespace ||
        trustedPublicKey?.asymmetricKeyType !== "ed25519" ||
        !Number.isSafeInteger(anchor.events) || anchor.events < 0 ||
        !Number.isSafeInteger(anchor.receipts) || anchor.receipts < 0 ||
        !/^[0-9a-f]{64}$/.test(anchor.eventsHash) || !/^[0-9a-f]{64}$/.test(anchor.receiptsHash) ||
        typeof anchor.signature !== "string") return false;
    const signature = Buffer.from(anchor.signature, "base64");
    if (signature.length !== 64 || signature.toString("base64") !== anchor.signature ||
        !verify(null, payload(anchor), trustedPublicKey, signature)) return false;
    const { events, receipts } = normalized(snapshot);
    return events.length >= anchor.events && receipts.length >= anchor.receipts &&
      digest(events.slice(0, anchor.events)) === anchor.eventsHash &&
      digest(receipts.slice(0, anchor.receipts)) === anchor.receiptsHash;
  } catch {
    return false;
  }
}
