/**
 * Safe Foundation browser-client factory seam.
 * The SDK factory and public configuration are supplied by the host application.
 * No API key is embedded, persisted, logged, or returned by this module.
 */
const FOUNDATION_URL = "https://oqpnpmlhmkrdrncczjgp.supabase.co";

function readLegacyAnonRole(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const decoded = globalThis.atob(padded);
    return JSON.parse(decoded).role ?? null;
  } catch {
    return null;
  }
}

function validatePublicKey(key) {
  if (typeof key !== "string" || !key.trim()) throw new TypeError("Foundation publishable key is required");
  const value = key.trim();
  if (value.startsWith("sb_publishable_")) return value;
  if (value.startsWith("sb_secret_") || value.toLowerCase().includes("service_role")) {
    throw new TypeError("A server-only Supabase key cannot be used in the browser");
  }
  const legacyRole = readLegacyAnonRole(value);
  if (legacyRole === "anon") return value;
  if (legacyRole === "service_role") throw new TypeError("A server-only Supabase key cannot be used in the browser");
  throw new TypeError("Foundation key must be a publishable key or a legacy anon key");
}

/** Validate caller-supplied settings without returning the key. */
export function validateFoundationClientConfig(config) {
  if (!config || typeof config !== "object") throw new TypeError("Foundation client config is required");
  let url;
  try { url = new URL(config.url); } catch { throw new TypeError("Foundation project URL is invalid"); }
  if (url.origin !== FOUNDATION_URL || url.pathname !== "/" || url.search || url.hash) {
    throw new TypeError("Foundation project URL does not match the approved project");
  }
  validatePublicKey(config.publishableKey);
  return Object.freeze({ url: FOUNDATION_URL });
}

/** Create one configured browser client through the SDK factory supplied by the host. */
export function createFoundationClient(config, createClient) {
  const safeConfig = validateFoundationClientConfig(config);
  if (typeof createClient !== "function") throw new TypeError("An approved Supabase createClient factory is required");
  const key = validatePublicKey(config.publishableKey);
  return createClient(safeConfig.url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });
}
