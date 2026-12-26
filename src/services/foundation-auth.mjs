/** Foundation Auth contract for PkaaJobs.
 * The configured Supabase client is injected by the caller. This module never
 * creates a client, reads credentials, or falls back to the legacy pk_jobs API.
 */
function requireClient(client) {
  if (!client?.auth) throw new TypeError("A configured Foundation Supabase client is required");
  return client.auth;
}
function requireText(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(name + " is required");
  return value.trim();
}

/** Restore the current browser session from the injected Auth client. */
export async function getFoundationSession(client) {
  const auth = requireClient(client);
  if (typeof auth.getSession !== "function") throw new TypeError("Foundation Auth getSession is unavailable");
  const { data, error } = await auth.getSession();
  if (error) throw error;
  return data?.session ?? null;
}

/** Sign in using Foundation Auth; caller owns UI and error presentation. */
export async function signInFoundation(client, email, password) {
  const auth = requireClient(client);
  if (typeof auth.signInWithPassword !== "function") throw new TypeError("Foundation password sign-in is unavailable");
  const credentials = {
    email: requireText(email, "email"),
    password: typeof password === "string" && password.length ? password : (() => { throw new TypeError("password is required"); })()
  };
  const { data, error } = await auth.signInWithPassword(credentials);
  if (error) throw error;
  if (!data?.user || !data?.session) throw new Error("Foundation Auth did not return an authenticated session");
  return { user: data.user, session: data.session };
}

/** Sign out of Foundation Auth. Does not alter legacy/local demo records. */
export async function signOutFoundation(client) {
  const auth = requireClient(client);
  if (typeof auth.signOut !== "function") throw new TypeError("Foundation Auth signOut is unavailable");
  const { error } = await auth.signOut();
  if (error) throw error;
}

/** Subscribe to Auth lifecycle events. Returns an unsubscribe function. */
export function onFoundationAuthStateChange(client, listener) {
  const auth = requireClient(client);
  if (typeof listener !== "function") throw new TypeError("Auth listener must be a function");
  if (typeof auth.onAuthStateChange !== "function") throw new TypeError("Foundation Auth state subscription is unavailable");
  const { data, error } = auth.onAuthStateChange((event, session) => {
    listener({ event, session: session ?? null, user: session?.user ?? null });
  });
  if (error) throw error;
  const unsubscribe = data?.subscription?.unsubscribe;
  if (typeof unsubscribe !== "function") throw new Error("Foundation Auth subscription did not provide unsubscribe");
  return () => unsubscribe.call(data.subscription);
}
