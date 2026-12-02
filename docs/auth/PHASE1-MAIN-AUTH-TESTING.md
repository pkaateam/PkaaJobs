# PkaaJobs Phase 1 — Main-site Supabase Auth

Status: **Implementation branch only; browser testing pending**  
Branch: `feature/supabase-main-auth-phase1`  
Project: Foundation (`oqpnpmlhmkrdrncczjgp`)

## What changed
- The main account dialog now calls the existing Supabase Auth project for email/password signup and login.
- Signup asks for a full name and sends it as `full_name` user metadata.
- Email-confirmation signup handles the no-session response and displays a check-email message.
- Forgot-password requests use `resetPasswordForEmail`.
- Recovery sessions display a new-password form and call `updateUser({ password })`.
- The main page restores the persisted Supabase session and loads the profile and role.
- Profile name and phone updates save to `public.profiles`.
- Sign-out calls Supabase Auth and clears the local account-display cache.
- The existing account modal design, CAPTCHA question, local saved-job/application state, and other site modules are preserved.
- The account iframe remains sandboxed. It communicates through a source-validated `postMessage` bridge; it is not granted `allow-same-origin`.

## Safe configuration required before browser testing
In Supabase Dashboard → Authentication → URL Configuration:
1. Set Site URL to the Netlify site's current root URL: `https://pkaajobs-pkaateam.netlify.app` (confirm the active production domain before launch).
2. Add redirect allow-list entries:
   - `https://pkaajobs-pkaateam.netlify.app/**`
   - `https://**--pkaajobs-pkaateam.netlify.app/**` (Netlify deploy-preview wildcard)
   - `http://localhost:3000/**` (only if local testing is used)
3. Keep email confirmations enabled for real accounts.
4. Review the confirmation and password-reset email templates to ensure they return users to the allowed redirect target. Do not disable verification for launch.

## Browser test checklist (use a test email only)
- [ ] SDK loads and `window.PkaaAuth` is initialized.
- [ ] Signup validates name, email, password, confirmation, and CAPTCHA.
- [ ] Signup creates a Supabase Auth user; profile trigger stores full name and candidate role.
- [ ] Confirmation email arrives and link returns to the allowed site origin.
- [ ] Unverified user cannot sign in (expected while confirmation is enabled).
- [ ] Confirmed test user signs in; header and account menu show the real user.
- [ ] Sign-in submits the email/password action, while recovery mode submits the password-update action (mode-specific form routing).
- [ ] Reload restores the session and profile.
- [ ] Profile name/phone edits update `public.profiles` for the signed-in UUID only.
- [ ] Password-reset request returns a generic success message (avoid revealing whether an address exists).
- [ ] Recovery link returns to the site; recovery screen updates password; new password works.
- [ ] Sign-out revokes the session and returns the page to guest state.
- [ ] Two accounts do not share profile names/phones or the local account cache.
- [ ] Saved jobs and other existing browser-local features still work.
- [ ] Mobile viewport and keyboard focus checks.

## Testing boundary
No signup, reset-email, password, profile mutation, database migration, production deployment, or production code change has been performed as part of the code implementation. Browser-based live verification is pending the preview and redirect configuration. The public publishable key is intentionally included in browser code; no service-role or secret key is used.
