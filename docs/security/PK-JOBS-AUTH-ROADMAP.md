# PK-JOBS-AUTH — Authentication & Identity Roadmap

**Project:** PkaaJobs  
**Document:** Authentication & Identity Implementation Tracking  
**Version:** 1.0  
**Status:** Active — implementation and verification in progress  
**Platform:** Existing Supabase project (free-tier-first)  
**Repository:** pkaateam/PkaaJobs  
**Development branch:** phase1/supabase-auth

## Rules

- Preserve existing user data, job listings, applications, and website features.
- No destructive database changes.
- No service-role or secret keys in frontend code, repository, logs, or screenshots.
- Prefer additive, reviewed changes; avoid unnecessary paid services.
- Do not mark an item complete without implementation evidence and tests.
- Separate code-reported status from independently verified status.
- Security and access-control enforcement must be server/database-side, not trusted solely to the UI.
- Founder approval is required before merging, production-impacting changes, or destructive operations.

## Status definitions

- **NOT STARTED** — no verified implementation.
- **IN PROGRESS** — work exists, verification incomplete.
- **NEEDS REVIEW** — implementation reported or found, but security/functional evidence incomplete.
- **TESTING** — actively undergoing test cases.
- **COMPLETE** — acceptance criteria met and evidence recorded.
- **DEFERRED** — intentionally postponed with documented reason.

## Phase A — Core Authentication (Foundation)

| ID | Submodule | Priority | Initial status | Acceptance criteria |
|---|---|---|---|---|
| AUTH-01 | Registration | Required | NEEDS REVIEW | Valid signup; validation; duplicate-account-safe messaging; verification flow; no unauthorized profile/role changes |
| AUTH-02 | Login | Required | NEEDS REVIEW | Valid credentials authenticate; invalid credentials rejected; safe error messaging; account state respected |
| AUTH-04 | Account Verification | Required | NEEDS REVIEW | Email verification configured; confirmation link redirects to allowed website; unverified-account behavior tested |
| AUTH-05 | Password Recovery | Required | NEEDS REVIEW | Recovery request does not disclose account existence; valid recovery flow; update password; expired/invalid links rejected |
| AUTH-06 | Session Management | Required | NEEDS REVIEW | Session restores after reload; refresh works; logout clears session; recovery and account security events behave safely |
| AUTH-13 | Security Protection | Required | IN PROGRESS | Origin/message validation; password policy; safe error handling; abuse protection; no client-trusted CAPTCHA or role control |

### Phase A test evidence

- [ ] Registration with valid data
- [ ] Registration with invalid email
- [ ] Password policy enforcement
- [ ] Duplicate registration response
- [ ] Email confirmation and redirect
- [ ] Login success
- [ ] Login failure
- [ ] Recovery request
- [ ] Password update from recovery link
- [ ] Session persistence after refresh
- [ ] Logout and subsequent protected access
- [ ] Security review of iframe messaging and form validation
- [ ] Verify no secrets in frontend/repository

## Phase B — Identity & Authorization (Access Control)

| ID | Submodule | Priority | Initial status | Acceptance criteria |
|---|---|---|---|---|
| AUTH-07 | Account Management | Required | IN PROGRESS | Profile ownership; allowed fields only; email/password changes follow secure flows; account status controls |
| AUTH-08 | Role Management | Required | NEEDS REVIEW | Roles assigned only by trusted process; no self-promotion; role changes audited |
| AUTH-09 | Permission Management | Required | NEEDS REVIEW | Least privilege; server/database-side enforcement; RLS policies tested against unauthorized users |
| AUTH-10 | Company Membership | Required | NOT STARTED | Company-scoped memberships; membership roles; tenant isolation; invite/revoke lifecycle |

### Phase B test evidence

- [ ] User A cannot read/update User B profile
- [ ] User cannot change their own role
- [ ] Candidate cannot access employer-only operations
- [ ] Employer cannot access another company's private records
- [ ] Membership revocation removes access
- [ ] Anonymous access restrictions verified
- [ ] RLS policies checked for SELECT/UPDATE/INSERT/DELETE and ownership boundaries

## Phase C — Account Security (Advanced Protection)

| ID | Submodule | Priority | Initial status | Acceptance criteria |
|---|---|---|---|---|
| AUTH-11 | Multi-Factor Authentication (MFA) | Recommended | NOT STARTED | MFA enrollment and challenge/recovery tested; privileged accounts receive stronger requirements; free-tier compatibility documented |
| AUTH-12 | Device Management | Required | NOT STARTED | Users can view/manage available sessions or devices where supported; revoke/logout; limitations documented |
| AUTH-14 | Authentication Audit Logs | Required | NOT STARTED | Security events recorded with safe metadata; access restricted; retention and privacy defined |

### Phase C test evidence

- [ ] MFA enrollment and verification
- [ ] MFA recovery/factor removal safeguards
- [ ] Session/device listing accuracy
- [ ] Revocation takes effect
- [ ] Audit events for signup, login, failed login (where available), recovery, logout, role changes, membership changes, deactivation
- [ ] No passwords, tokens, secrets, or unnecessary personal data in logs

## Phase D — Account Lifecycle

| ID | Submodule | Priority | Initial status | Acceptance criteria |
|---|---|---|---|---|
| AUTH-15 | Account Deactivation & Deletion | Required | NOT STARTED | Clear distinction between deactivate and delete; reauthentication/confirmation; access revoked; retention/deletion policy; dependent data handled safely |
| AUTH-03 | Social Authentication | Recommended / Optional | DEFERRED | Provider selected, redirect allowlists configured, account-linking risks reviewed, email/password remains available |

### Phase D test evidence

- [ ] Deactivation stops access without unintended data loss
- [ ] Reactivation policy tested
- [ ] Deletion request confirmation and reauthentication
- [ ] Session revocation before/with deletion
- [ ] Data-retention and application/job ownership rules reviewed
- [ ] Social login provider configuration and callback tested, if enabled
- [ ] Safe account-linking behavior verified

## Initial baseline (reported / previously inspected)

- Existing Supabase project is used; do not migrate projects as part of this roadmap.
- PR #2 on `phase1/supabase-auth` reports browser Supabase Auth signup/login, recovery, session restore, sign-out, profile reads/writes by authenticated UUID, and role reads.
- PR #2 reports no schema, RLS, trigger, or existing-row changes.
- Browser client uses a publishable key; no service-role key is intended in frontend.
- Database review previously reported RLS enabled on 18/18 public tables and 43 policies. RLS enablement does not prove policy correctness.
- Live signup, email verification, login, recovery, redirect allowlist, and deploy-preview tests remain pending.
- Supabase Free plan previously showed leaked-password protection unavailable; do not upgrade solely for this setting.
- Existing code review identified iframe messaging/origin validation and user-facing auth error handling as items requiring review.
- CAPTCHA-style arithmetic in the browser is not a security-grade anti-bot mechanism; do not treat it as proof of human identity or authentication security.

## Work sequence

1. Complete and test Phase A, including security review (AUTH-13).
2. Review and test Phase B, with role and company isolation.
3. Implement Phase C, prioritizing privileged-account MFA and safe session revocation.
4. Define account retention rules before Phase D deletion work.
5. Consider social providers only when needed and compatible with the zero-cost operating target.

## Change and evidence log

| Date | Change / test | Result | Evidence / commit | Approved by |
|---|---|---|---|---|
| 2026-11-30 | Roadmap integrated into auth development branch | Added checklist; no application/database changes | GitHub commit recorded after file creation | Founder review pending |

