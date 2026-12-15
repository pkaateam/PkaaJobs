import test from "node:test";
import assert from "node:assert/strict";
import {
  getFoundationSession,
  signInFoundation,
  signOutFoundation,
  onFoundationAuthStateChange
} from "../src/services/foundation-auth.mjs";

function clientWith(auth) { return { auth }; }

test("restores the current Foundation session or returns null", async () => {
  const session = { access_token: "synthetic", user: { id: "user-1" } };
  assert.equal(await getFoundationSession(clientWith({ getSession: async () => ({ data: { session }, error: null }) })), session);
  assert.equal(await getFoundationSession(clientWith({ getSession: async () => ({ data: { session: null }, error: null }) })), null);
});

test("requires an injected configured client and supported Auth method", async () => {
  await assert.rejects(getFoundationSession({}), /configured Foundation Supabase client/);
  await assert.rejects(getFoundationSession(clientWith({})), /getSession is unavailable/);
});

test("propagates session restoration errors", async () => {
  await assert.rejects(getFoundationSession(clientWith({ getSession: async () => ({ data: {}, error: new Error("session read denied") }) })), /session read denied/);
});

test("signs in with validated credentials and returns only user and session", async () => {
  const user = { id: "user-1" }, session = { access_token: "synthetic" };
  let supplied;
  const result = await signInFoundation(clientWith({ signInWithPassword: async value => { supplied = value; return { data: { user, session }, error: null }; } }), " owner@example.test ", " secret ");
  assert.deepEqual(supplied, { email: "owner@example.test", password: " secret " });
  assert.deepEqual(result, { user, session });
});

test("rejects blank credentials and propagates sign-in errors", async () => {
  const auth = { signInWithPassword: async () => ({ data: {}, error: new Error("invalid credentials") }) };
  await assert.rejects(signInFoundation(clientWith(auth), " ", "x"), /email is required/);
  await assert.rejects(signInFoundation(clientWith(auth), "a@example.test", "x"), /invalid credentials/);
});

test("requires a complete authenticated response", async () => {
  await assert.rejects(signInFoundation(clientWith({ signInWithPassword: async () => ({ data: { user: { id: "u" } }, error: null }) }), "a@example.test", "x"), /did not return an authenticated session/);
});

test("signs out and propagates sign-out errors", async () => {
  let called = false;
  await signOutFoundation(clientWith({ signOut: async () => { called = true; return { error: null }; } }));
  assert.equal(called, true);
  await assert.rejects(signOutFoundation(clientWith({ signOut: async () => ({ error: new Error("sign-out denied") }) })), /sign-out denied/);
});

test("forwards Auth lifecycle changes and exposes unsubscribe", () => {
  let callback, unsubscribed = false, received;
  const stop = onFoundationAuthStateChange(clientWith({ onAuthStateChange: fn => { callback = fn; return { data: { subscription: { unsubscribe() { unsubscribed = true; } } }, error: null }; } }), value => { received = value; });
  const session = { user: { id: "user-2" } };
  callback("SIGNED_IN", session);
  assert.deepEqual(received, { event: "SIGNED_IN", session, user: session.user });
  stop();
  assert.equal(unsubscribed, true);
});

test("validates lifecycle listener and subscription contract", () => {
  assert.throws(() => onFoundationAuthStateChange(clientWith({ onAuthStateChange() { return {}; } }), null), /listener/);
  assert.throws(() => onFoundationAuthStateChange(clientWith({ onAuthStateChange() { return { data: {}, error: null }; } }), () => {}), /unsubscribe/);
});
