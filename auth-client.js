/* PkaaJobs main-site Supabase Auth bridge.
 * Browser-safe: only the public publishable key is used. Never add service-role secrets here.
 */
(() => {
  'use strict';
  const SUPABASE_URL = 'https://oqpnpmlhmkrdrncczjgp.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_2Sn2WF5avI9QO7lKWSapzQ_CRDaxjYn';
  const SDK_VERSION = '2.119.2';

  if (!window.supabase?.createClient) {
    console.error('PkaaJobs Auth: Supabase SDK did not load.');
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  let lastUserId = null;

  async function getProfile(user) {
    if (!user?.id) return null;
    const { data, error } = await client.from('profiles')
      .select('id,full_name,avatar_url,phone,location,bio')
      .eq('id', user.id).maybeSingle();
    if (error) throw error;
    return data;
  }
  async function getRole(user) {
    if (!user?.id) return 'candidate';
    const { data, error } = await client.from('user_roles').select('role')
      .eq('user_id', user.id);
    if (error) throw error;
    const roles = (data || []).map(row => row.role);
    return ['admin','moderator','employer','candidate'].find(role => roles.includes(role)) || 'candidate';
  }
  async function emitAuth(user, event) {
    let profile = null, role = 'candidate';
    if (user) {
      try { profile = await getProfile(user); } catch (e) { console.warn('PkaaJobs profile read:', e.message); }
      try { role = await getRole(user); } catch (e) { console.warn('PkaaJobs role read:', e.message); }
    }
    lastUserId = user?.id || null;
    window.dispatchEvent(new CustomEvent('pkaajobs-auth-changed', { detail: { user, profile, role, event } }));
  }
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      window.dispatchEvent(new CustomEvent('pkaajobs-password-recovery'));
    }
    // Avoid awaiting database calls inside the Auth callback (which can deadlock).
    queueMicrotask(() => emitAuth(session?.user || null, event));
  });

  const PkaaAuth = {
    client,
    sdkVersion: SDK_VERSION,
    async signUp(email, password, fullName) {
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: window.location.origin + window.location.pathname,
          data: { full_name: fullName.trim() }
        }
      });
      if (error) throw error;
      if (data.user && data.session) {
        await this.saveProfile({ full_name: fullName.trim() });
      }
      return { user: data.user, session: data.session, confirmationRequired: !data.session };
    },
    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      return data; // The Auth state listener synchronizes the UI and session.
    },
    async requestPasswordReset(email) {
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + window.location.pathname + '?auth=recovery'
      });
      if (error) throw error;
      return true;
    },
    async updatePassword(password) {
      const { data, error } = await client.auth.updateUser({ password });
      if (error) throw error;
      return data;
    },
    async saveProfile(values) {
      const { data: { user }, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error('Please sign in again.');
      const allowed = {};
      for (const key of ['full_name','phone','location','bio','avatar_url']) {
        if (values[key] !== undefined) allowed[key] = values[key];
      }
      const { data, error } = await client.from('profiles').upsert({ id: user.id, ...allowed }, { onConflict: 'id' })
        .select('id,full_name,avatar_url,phone,location,bio').single();
      if (error) throw error;
      await emitAuth(user, 'PROFILE_UPDATED');
      return data;
    },
    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      // Auth state listener handles UI/session clearing.
    },
    async getSession() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data.session;
    },
    async getUser() {
      const { data, error } = await client.auth.getUser();
      if (error) throw error;
      return data.user;
    },
    async getProfile(user) { return getProfile(user); }
  };
  window.PkaaAuth = PkaaAuth;

  // Validated postMessage bridge for the sandboxed srcdoc account iframe.
  window.addEventListener('message', async (event) => {
    const frame = document.getElementById('accountFrame');
    const msg = event.data;
    if (!frame || event.source !== frame.contentWindow || !msg || msg.type !== 'pkaajobs-auth-request') return;
    const reply = (payload) => frame.contentWindow.postMessage({ type: 'pkaajobs-auth-response', requestId: msg.requestId, ...payload }, '*');
    try {
      let result;
      if (msg.action === 'signUp') result = await PkaaAuth.signUp(...msg.args);
      else if (msg.action === 'signIn') result = await PkaaAuth.signIn(...msg.args);
      else if (msg.action === 'requestPasswordReset') result = await PkaaAuth.requestPasswordReset(...msg.args);
      else if (msg.action === 'updatePassword') result = await PkaaAuth.updatePassword(...msg.args);
      else throw new Error('Unsupported authentication action.');
      if (msg.action === 'signIn' || (msg.action === 'signUp' && result?.session)) {
        document.getElementById('accountDialog')?.close();
      }
      reply({ ok: true, result: msg.action === 'signUp' ? { confirmationRequired: result.confirmationRequired, session: Boolean(result.session) } : { success: true } });
    } catch (error) {
      reply({ ok: false, error: error?.message || 'Authentication failed.' });
    }
  });

  // Keep the main page UI in sync after auth/session restoration and profile updates.
  window.addEventListener('pkaajobs-auth-changed', (event) => {
    const { user, profile, role } = event.detail || {};
    if (typeof currentUser !== 'undefined') {
      if (user) {
        const metadataName = user.user_metadata?.full_name || user.user_metadata?.name || '';
        currentUser = {
          id: user.id,
          name: profile?.full_name || metadataName || user.email?.split('@')[0] || 'User',
          email: user.email || '',
          phone: profile?.phone || '',
          role: role || 'candidate',
          discipline: '',
          exp: ''
        };
        // Only keep the non-secret display profile cache. Auth tokens remain owned by Supabase.
        try { localStorage.setItem('pkaajobs_user', JSON.stringify(currentUser)); } catch {}
      } else {
        currentUser = null;
        try { localStorage.removeItem('pkaajobs_user'); } catch {}
      }
      if (typeof updateAuthUI === 'function') updateAuthUI();
      if (typeof renderJobs === 'function') renderJobs();
    }
  });
  window.addEventListener('pkaajobs-password-recovery', () => {
    if (typeof openAccount === 'function') openAccount('updatepassword');
  });
})();
