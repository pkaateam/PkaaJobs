# Build 006-F — Authentication verification record

Date: 2026-12-01
Source blob: 1a9b11627f7a2fb6d7ec01930511ba4c71c1290e
Status: IN PROGRESS — release gate not passed.

Static source checks passed (10/10): Foundation URL, password token endpoint, signup endpoint, recovery endpoint, user update endpoint, CAPTCHA payload, removal of mathematical CAPTCHA, translation dictionary, iframe source validation, refresh endpoint.

These are presence checks only, not functional or security tests.

## Outstanding acceptance tests
- [ ] Browser JavaScript execution and account modal regression
- [ ] Real signup and email confirmation
- [ ] Valid and invalid login
- [ ] CAPTCHA success, rejection and expiry
- [ ] Recovery email and password reset
- [ ] Session refresh, reload and logout
- [ ] Khmer, English and Chinese across both account surfaces
- [ ] Mobile and desktop visual regression
- [ ] RLS and role enforcement
- [ ] Founder review of exact tested revision

Known gaps: account handoff requires reentering password; cloud panel localization incomplete; session persistence not established; legacy vacancy schema differs from Foundation. Do not merge or deploy to production until resolved and verified.
