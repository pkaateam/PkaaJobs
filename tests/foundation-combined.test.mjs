import test from "node:test";
import assert from "node:assert/strict";
import { createFoundationClient } from "../src/services/foundation-client.mjs";
import { getFoundationSession, signInFoundation, signOutFoundation, onFoundationAuthStateChange } from "../src/services/foundation-auth.mjs";

test("configured client supports the complete synthetic auth lifecycle", async () => {
  const user = { id: "synthetic-user" };
  const session = { user };
  let current = null, listener, unsubscribed = false, factoryCalls = 0;
  const client = createFoundationClient({
    url: "https://oqpnpmlhmkrdrncczjgp.supabase.co",
    publishableKey: "sb_publishable_synthetic"
  }, () => {
    factoryCalls++;
    return { auth: {
      async getSession() { return { data: { session: current }, error: null }; },
      async signInWithPassword(credentials) {
        assert.deepEqual(credentials, { email: "candidate@example.invalid", password: " synthetic " });
        current = session;
        listener?.("SIGNED_IN", current);
        return { data: { user, session }, error: null };
      },
      async signOut() {
        current = null;
        listener?.("SIGNED_OUT", null);
        return { error: null };
      },
      onAuthStateChange(callback) {
        listener = callback;
        return { data: { subscription: { unsubscribe() { unsubscribed = true; listener = undefined; } } } };
      }
    }};
  });
  const events = [];
  const unsubscribe = onFoundationAuthStateChange(client, event => events.push(event));
  assert.equal(await getFoundationSession(client), null);
  assert.deepEqual(await signInFoundation(client, " candidate@example.invalid ", " synthetic "), { user, session });
  assert.equal(await getFoundationSession(client), session);
  await signOutFoundation(client);
  assert.equal(await getFoundationSession(client), null);
  assert.deepEqual(events, [{ event: "SIGNED_IN", session, user }, { event: "SIGNED_OUT", session: null, user: null }]);
  unsubscribe();
  assert.equal(unsubscribed, true);
  assert.equal(factoryCalls, 1);
});
