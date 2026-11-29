# PkaaJobs Full Platform Audit — Initial Baseline

**Date:** 2026-11-30  
**Source plan:** PK-JOBS-MASTER-001, Founder Review Draft, 30 Nov 2026  
**Repository:** `pkaateam/PkaaJobs`  
**Audited branch:** `main`  
**Audited revision:** `40964a2e3626989644cb0fca312ddcf05b173553`  
**Supabase project:** Foundation (`oqpnpmlhmkrdrncczjgp`) — ACTIVE_HEALTHY, PostgreSQL 17  
**Safety:** Read-only source/database inspection. No schema, records, secrets, or production settings changed.

## Executive summary

The current main-branch website is a **large single-file HTML/CSS/JavaScript prototype** (about 361 KB). It contains substantial UI and prototype workflows, but the official plan's production standard is not yet met. The repository's primary account modal explicitly reports that no account service is connected; Supabase appears in a separate optional Smart Tools/Cloud section that manually accepts a project URL and publishable key and uses REST calls for a separate feature set. This is not integrated main-site authentication.

The database Foundation has **18 public tables, all with RLS enabled**, two migrations, and private/public storage buckets. Security advisor found one warning: leaked-password protection is disabled. Performance advisor warnings include unused indexes (expected on a new pilot) and multiple permissive policies (review for performance; not automatically a security defect). No health advisor warnings were returned.

## Priority findings

### P0 — Must address before production
1. **Main website authentication is still a demo.** Main account iframe says “Verification complete. This interface preview uses no account service.” Password recovery explicitly says no reset message was sent. Main UI reads/writes a local `pkaajobs_user` value. Supabase Auth needs to replace this flow in a controlled patch.
2. **Application employer UPDATE policy may allow unintended row changes.** The employer update policy's WITH CHECK verifies ownership of the job currently referenced and a permitted job status, but does not explicitly preserve `applicant_id`, `job_id`, or immutable application identity fields. Test and tighten using a reviewed migration before production.
3. **Private application-document storage participant policy needs a path review.** Its employer-side check compares application ID to a path expression derived from `companies.name`, which appears inconsistent with the intended storage path. Verify paths and test candidate/employer/admin/unrelated-account access before enabling document workflows.
4. **Leaked-password protection is disabled** (Supabase security advisor warning). Enable if the free-tier settings permit; verify sign-up/reset behavior after enabling.
5. **Production-origin acceptance is not evidenced.** Preview evidence is not production evidence; main-branch and live-domain auth, permissions and workflows must be separately tested.

### P1 — Foundation gaps / controls
- Job insert allows `company_id IS NULL`; confirm whether company-less employer posts are intended. Plan requires private draft and verified company before founder queue/publication.
- Employer job ownership policies are owner-based but do not explicitly require a verified company at insert. Founder approval remains protected by admin policy and review-field trigger; verify the full lifecycle.
- Storage path rules and allowed file types/size are present. Verify upload replacement behavior, signed download, MIME/size enforcement and cross-user isolation.
- Review application status transition constraints; the table's CHECK constraint permits the listed statuses, but policies alone don't enforce a transition graph.
- Confirm admin MFA, Auth email templates, redirect allow-list, rate limits, session revocation, and production origin.
- Audit user-role write grants/policies and ensure role elevation remains founder-only. Current `user_roles` policies found are read-self/admin; no user write policy was found in the inspected policy list.
- Verify RLS and privileges on every public table and any views/functions, not just tables.

### P2 — Modernization / maintainability
- Split the 361 KB single-file app into modular components (or adopt a framework only after the preservation plan and build/deploy constraints are agreed).
- Remove the manual Smart Tools credential-entry pattern after its function is safely migrated; avoid parallel/duplicate account state.
- Replace browser-local prototype state for applications, profile, employer/company, saved jobs, alerts and notifications with authenticated server-backed records where specified. Plan migrations carefully and do not delete users' device-local data without an approved migration.
- Improve mobile navigation, consistent design tokens, accessible forms, keyboard/focus states, error/loading/empty states, Khmer/English UI consistency, and tests.
- Add free CI checks (lint/static security checks, test scripts, build validation) and a deployment preview workflow, if compatible with the repository.

## Feature-preservation matrix (initial evidence)

Status labels follow the official plan: Implemented and tested / Implemented but not tested / Partially implemented / Prototype only / Approved for implementation / Proposed for founder decision / Not implemented / Unable to verify.

| Official module / feature | Main-branch evidence | Initial status | Gap / next validation |
|---|---|---|---|
| Public homepage / product identity | HTML hero, navigation, job cards, categories, footer | Prototype only | Audit routes/sections, real data, mobile and accessibility |
| Job search & filters | Search UI and client-side catalogue logic | Prototype only | Connect approved jobs, location/industry filters, pagination, query state |
| Industry taxonomy | Client-side categories/disciplines | Prototype only | Confirm official taxonomy and admin-configurable source |
| Cambodia geography | Location filters and job locations | Prototype only | Normalize province/district/commune and verify all Cambodia coverage |
| Job details | UI card/detail workflow | Prototype only | Real server record, safe content, expiry/status handling |
| Candidate profile | Browser-local profile | Prototype only | Auth UUID profile, ownership, validation, migration/consent |
| CV/document management | Local text/draft and optional cloud CV workflow; private bucket exists | Partially implemented | Secure upload/download and participant policies; path tests |
| Applications / Quick Apply | Browser-local draft; separate optional cloud application API | Prototype only | Main workflow server-backed, deduplication, status tracking and authorization tests |
| Saved jobs | LocalStorage IDs | Prototype only | Authenticated sync, owner RLS, duplicate handling |
| Smart Job Alerts | Browser LocalStorage; matching current local jobs; delivery disclaimer | Prototype only | DB persistence, scheduled delivery/worker, dedupe, opt-out and cost assessment |
| Notifications | UI inbox/notification actions; DB notification table/preferences | Partially implemented | Verify end-to-end delivery and RLS; email/push/Telegram cost decision |
| Employer dashboard | UI workspace and posting flow | Prototype only | Company ownership, verified employer, server-backed drafts and applicant access |
| Company verification | Database table, private bucket, admin policies/triggers | Implemented but not tested | End-to-end owner submission/admin review/document isolation |
| Job moderation | DB status, admin policy, review trigger and event table | Implemented but not tested | Audit moderation queue, event trail, role boundary and approved search |
| Founder Administration Center | UI sections plus admin DB policies | Partially implemented | Confirm founder-only access, every control server-authorized, audit logs and MFA |
| Payments / billing | Sponsor-payment schema, admin policies and guard trigger | Implemented but not tested | No payment provider assumed; manual proof/reconciliation tests and founder-approved process |
| Promotions / advertising | Advertisements schema, statuses, policies and guard trigger | Implemented but not tested | Approval/activation/expiry, company ownership and reporting |
| Reporting / analytics | UI stats and data structures | Prototype only | Ground metrics in server data; privacy and accuracy review |
| AI Future / matching | Roadmap and UI placeholder concepts | Proposed for founder decision | Scope, provider, privacy, cost, evaluation, user consent |
| Localization (Khmer/English/Chinese) | Khmer data attributes and localization UI fragments | Partially implemented | Translation coverage, language switching, keyboard/screen-reader, PDF/font, Chinese decision |
| Accessibility / responsive UI | CSS responsive rules and dialogs | Partially implemented | Full WCAG-style audit, keyboard, focus, contrast, small-screen acceptance |
| PkaaCV integration | Roadmap mentions CV functions | Proposed for founder decision | API/consent, revoke, secure sharing and source-of-truth |
| Support / enquiries | UI modal and database enquiries | Partially implemented | Real submission, participant visibility, founder response, anti-spam |
| Integrations (email, Telegram, push, SMS) | UI references; database devices/preferences | Proposed for founder decision | Free-tier viability, secret handling, consent, fallback |
| Backup / recovery / operations | Supabase-managed platform; no evidence in repo of operational runbook | Unable to verify | Written backup/restore test, incident steps, founder checklist |
| Testing / QA | No test suite or workflow evidence in root listing | Not implemented / unable to verify | Add automated smoke tests, security tests, browser/device test register |
| Version history / release governance | Main branch; current README minimal | Partially implemented | Preserve historical versions and record release evidence |
| Production launch acceptance | `noindex` meta in current HTML and preview history | Not verified | Production domain acceptance, SEO/indexing decision, release checklist |

## Database baseline (read-only)

- PostgreSQL 17; Supabase project ACTIVE_HEALTHY.
- 18 public tables inspected; all show RLS enabled.
- Existing migrations: `20261128234722_pkaajobs_initial_backend`, `20261129002059_consolidate_auth_signup_trigger`.
- Tables include profiles, user_roles, companies, jobs, applications, saved_jobs, notifications, enquiries, employer_verifications, advertisements, sponsor_payments, notification_preferences, devices, job_imports, job_duplicates, job_review_events, application_documents, application_status_history.
- Auth-user trigger creates profile, candidate role and notification preferences.
- `private.is_admin()` is SECURITY DEFINER and has an empty search_path; review grants/schema exposure and test. It checks `public.user_roles` for the caller's admin role.
- Review-field guard blocks non-admin review-status changes for companies, jobs, employer verifications, ads and sponsor payments.
- Storage buckets: `application-documents` private (PDF, 10 MB); `employer-verification` private (PDF/JPEG/PNG, 10 MB); `company-logos` public (PNG/JPEG/WebP, 5 MB).
- RLS policy inventory was inspected without reading personal records.

## 21-section plan tracking

| Section | Initial status | Audit action |
|---|---|---|
| 1. Document governance | Partially implemented | Add change log, evidence register and decision control |
| 2. Organization/product identity | Implemented in UI draft | Verify brand/name/language consistency |
| 3. Founder-only operating model | Partially implemented | Admin authorization/MFA/operations tests |
| 4. Complete version history | Unable to verify | Collect prior releases and compare features |
| 5. Target users/account types | Partially implemented | Auth/roles/account journeys and evidence |
| 6. Complete product modules | Prototype / partial | Matrix above; inspect each workflow |
| 7. All industries and Cambodia | Partially implemented | Validate taxonomy and geographic dataset |
| 8. Business model/monetization | Partially implemented | Confirm founder-approved pricing and display |
| 9. Payment/financial management | Schema implemented, workflow untested | Manual pilot workflow, audit and reconciliation |
| 10. Promotion/advertising engine | Schema/UI partial | Lifecycle and authorization testing |
| 11. Technical architecture | Partially implemented | Modularization, client/backend boundaries, CI |
| 12. Cybersecurity/privacy | Partially implemented; gaps identified | P0 fixes and full threat/RLS/storage audit |
| 13. Khmer/English localization | Partially implemented | Coverage and acceptance tests |
| 14. UX/accessibility | Partially implemented | Design system and accessible modern UI audit |
| 15. Integrations | Prototype/proposed | Consent, budget, integration and reliability decisions |
| 16. Founder operations/maintenance | Unable to verify | Backup, incident, monitoring and solo-operator runbook |
| 17. Testing/QA | Not evidenced | Test matrix and automation |
| 18. Development implementation plan | Partially implemented | Sequence by dependencies and launch gates |
| 19. Current project baseline | Audit started | Inventory code, data schema, deployment/config and branch history |
| 20. Production acceptance | Not verified | Live-domain test evidence required |
| 21. Permanent development rules | Approved source standard | Apply non-destructive, evidence-first rules |

## Recommended work sequence (no paid tools)

1. **Auth replacement on an isolated branch**: integrate the main website account forms with the existing Supabase Auth client/project; remove demo-only behavior from the primary login journey; ensure session restoration and sign-out. Do not alter DB schema for this step unless required and reviewed.
2. **Security review/migration draft**: address application UPDATE immutable fields and storage document path policy. Write SQL migration files and review them; do not apply to production until test strategy and approval.
3. **Test plan**: use candidate A, candidate B, employer A, employer B, and founder/admin test accounts; verify denied access, not just successful flows.
4. **Feature-by-feature server connection**: candidate profile, saved jobs, applications, company verification, jobs, notifications and alerts, preserving local records until migration is approved.
5. **Modern UI system**: establish reusable styles/components and accessible interaction patterns; modernize screens incrementally.
6. **Free CI and preview testing**: preserve deployment setup; test on preview then production only after founder approval.

## Change-control note

This is an initial evidence-based audit, not a final certification. It does not prove production behavior, user isolation, file permissions, or successful workflows. No production schema or application code was changed during the audit. P0 findings should be treated as launch blockers until corrected and verified.
