import test from "node:test";
import assert from "node:assert/strict";
import { createFoundationClient, validateFoundationClientConfig } from "../src/services/foundation-client.mjs";

const url = "https://oqpnpmlhmkrdrncczjgp.supabase.co";
const publishableKey = "sb_publishable_synthetic_public_key";
function legacyJwt(role) {
  const payload = btoa(JSON.stringify({ role })).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `header.${payload}.signature`;
}

test("accepts only the approved Foundation project URL", () => {
  assert.deepEqual(validateFoundationClientConfig({ url, publishableKey }), { url });
  assert.throws(() => validateFoundationClientConfig({ url: "https://attacker.supabase.co", publishableKey }), /does not match/);
  assert.throws(() => validateFoundationClientConfig({ url: `${url}/other`, publishableKey }), /does not match/);
  assert.throws(() => validateFoundationClientConfig({ url: "http://oqpnpmlhmkrdrncczjgp.supabase.co", publishableKey }), /does not match/);
});

test("accepts a publishable key or legacy anon JWT only", () => {
  assert.deepEqual(validateFoundationClientConfig({ url, publishableKey: legacyJwt("anon") }), { url });
  assert.throws(() => validateFoundationClientConfig({ url, publishableKey: legacyJwt("service_role") }), /server-only/);
  assert.throws(() => validateFoundationClientConfig({ url, publishableKey: "sb_secret_synthetic" }), /server-only/);
  assert.throws(() => validateFoundationClientConfig({ url, publishableKey: "not-a-key" }), /publishable key or a legacy anon key/);
  assert.throws(() => validateFoundationClientConfig({ url, publishableKey: " " }), /key is required/);
});

test("requires configuration and a supplied SDK factory", () => {
  assert.throws(() => validateFoundationClientConfig(null), /config is required/);
  assert.throws(() => createFoundationClient({ url, publishableKey }), /factory is required/);
});

test("passes approved settings and browser session options to injected SDK factory", () => {
  let args;
  const client = { auth: {} };
  const result = createFoundationClient({ url, publishableKey }, (...values) => { args = values; return client; });
  assert.equal(result, client);
  assert.equal(args[0], url);
  assert.equal(args[1], publishableKey);
  assert.deepEqual(args[2], { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
});

test("does not accept malformed legacy tokens or non-anon roles", () => {
  assert.throws(() => validateFoundationClientConfig({ url, publishableKey: "a.b.c" }), /publishable key or a legacy anon key/);
  assert.throws(() => validateFoundationClientConfig({ url, publishableKey: legacyJwt("authenticated") }), /publishable key or a legacy anon key/);
});
