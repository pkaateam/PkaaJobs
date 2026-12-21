// C07 synthetic signed intent contract. Keys are explicitly supplied by the
// isolated verifier, never by the request or a database policy row.
import { createHash, sign, verify } from "node:crypto";

const domain = "pkaajobs-c07-synthetic-intent-v1";
const label = value => typeof value === "string" && /^synthetic-[a-z0-9-]{1,80}$/.test(value);
const keys = ["repository", "branch", "baseSha", "decisionId", "packageId", "purpose"];
const ops = new Set(["acquire", "renew", "release", "revoke", "write", "dispatch", "rerun"]);
const channels = new Set(["manual", "scheduled", "api", "git", "automation"]);

function contextOf(request) {
  const { operation, channel, binding, requestId, leaseMs, handle } = request;
  if (!ops.has(operation) || !channels.has(channel) || !label(requestId) ||
      !keys.every(k => typeof binding?.[k] === "string" && binding[k].length <= 200) ||
      binding.repository !== "synthetic/PkaaJobs" || !/^synthetic\/[a-z0-9-]+$/.test(binding.branch) ||
      !/^[0-9a-f]{40}$/.test(binding.baseSha)) throw new TypeError("Invalid synthetic intent context");
  const fence = handle?.fencingToken ?? null;
  if (fence !== null && (!Number.isSafeInteger(fence) || fence <= 0)) throw new TypeError("Invalid fence");
  const token = handle?.token ?? null;
  if (token !== null && (typeof token !== "string" || token.length > 256)) throw new TypeError("Invalid token");
  const lease = ["acquire", "renew"].includes(operation) ? leaseMs : null;
  if (lease !== null && (!Number.isSafeInteger(lease) || lease <= 0 || lease > 900000)) throw new TypeError("Invalid lease");
  return [operation, channel, requestId, ...keys.map(key => binding[key]), fence,
    token === null ? null : createHash("sha256").update(token).digest("hex"), lease];
}

function payload(proof, request) {
  return Buffer.from(JSON.stringify([domain, proof.keyId, proof.issuedAt, proof.expiresAt, contextOf(request)]));
}

export function signSyntheticIntent(request, { keyId, privateKey, issuedAt = Date.now(), ttlMs = 10000 }) {
  if (!label(keyId) || privateKey?.asymmetricKeyType !== "ed25519" ||
      !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 30000) {
    throw new TypeError("Invalid synthetic signing parameters");
  }
  const proof = { keyId, issuedAt, expiresAt: issuedAt + ttlMs };
  return Object.freeze({ ...proof, signature: sign(null, payload(proof, request), privateKey).toString("base64") });
}

export function createSignedIntentVerifier(trustedKeys) {
  const trusted = new Map();
  for (const { keyId, principal, publicKey } of trustedKeys) {
    if (!label(keyId) || !label(principal) || publicKey?.asymmetricKeyType !== "ed25519" ||
        trusted.has(keyId)) throw new TypeError("Invalid trusted synthetic key");
    trusted.set(keyId, Object.freeze({ principal, publicKey }));
  }
  return async (session, request) => {
    try {
      const proof = Object.freeze({ ...session });
      const key = trusted.get(proof.keyId);
      const now = Date.now();
      if (!key || !Number.isSafeInteger(proof.issuedAt) || !Number.isSafeInteger(proof.expiresAt) ||
          proof.issuedAt > now || proof.expiresAt <= now ||
          proof.expiresAt - proof.issuedAt > 30000 ||
          typeof proof.signature !== "string") return null;
      const signature = Buffer.from(proof.signature, "base64");
      if (signature.length !== 64 || signature.toString("base64") !== proof.signature ||
          !verify(null, payload(proof, request), key.publicKey, signature)) return null;
      return Object.freeze({ principal: key.principal, expiresAt: proof.expiresAt, requestId: request.requestId });
    } catch { return null; }
  };
}
