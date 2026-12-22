# BUILD-021 / INT-R03-C18 — participant tracking reconciliation

Date: 2026-12-17 (Cambodia). Scope: local candidate/employer Host View improvement; not production approval.

## Provenance and non-duplication

- GitHub C17 accepted reference: `8dec6662e451ced810c4c6208d35c017f70ce503`, run 49987513674 (three successful scoped jobs), preserved source tree `5ee1be93b0c5fadff5acaec7bdedd87800337b47`.
- Local baseline `03566150caa7106b85fc12668fa0339f9ed7693b` has that exact tree. Local commit is not a claim that its SHA is the GitHub SHA.
- Main observed at `40964a2e3626989644cb0fca312ddcf05b173553`; no change made.
- C17 already provides application status/date/title/company/reference filters, pagination, status history and preference concurrency. Earlier C17 runtime acceptance covers isolated authentication, persisted preferences, physical restoration and synthetic cleanup; not new C18 acceptance.
- Independent FUNC-R04-A06 source archive inspected: the existing tracker, lifecycle and ordering blocks are byte-identical to C17. A06 hiring transaction recovery engine is independent. No duplicate engine, migration or merge was introduced. INT-REC-R03 remains independent and open; no historical failures were waived.
- Changed only the tracker/lifecycle region of index.html; all other host bytes and existing tests, database schema, policies, workflows and Founder Bot code preserved.

## New behavior

1. Default history narrows to candidate-owned or employer-received records for single-role users. A user without either verified role does not request history. Dual-role combined results must match one permitted participant relationship before rendering; received drafts are excluded. The existing server RLS remains the authority; this is additional UI validation, not a substitute.
2. Employer revocation, account change or generation change invalidates mounted received or combined history, and stale pending reads cannot remount it. Candidate reset semantics remain unchanged for employer-only views.
3. Failed filter or page attempts invalidate the old pagination controls. Refresh uses the last attempted page/cursor and the selected filters, not the previous successful page. Explicit retry remains available. Candidate row history refresh also works in combined views.

## MDM/reference verification

The 101-milestone repository register retains 021 Application Tracking as partial/open. Proposed MBM V1.0 and the development checklist were compared; neither constitutes an approved authoritative MDM baseline. The handoff register requests identification of the approved MDM version. No approved version was located; authoritative MDM remains unverified.

Reference-only Foundation catalog captured 2026-12-03: RLS is enabled on applications, jobs, companies, status history, private document metadata, and notification preferences. Participant identity is mapped through applications.applicant_id and jobs.company_id → companies.owner_id. Status history links application_id and changed_by; document metadata links application_id, owner_id and storage_path; notification preferences map to user_id. The catalog's participant policies include administrator authority, so the client rejects unrelated records even when the underlying policy allows administrator access. No database or policy change. This is a static reference mapping, not a live database or authority verification.

## Acceptance decision

- C17 historical source guard and 101-milestone baseline guard pass on the unchanged baseline.
- C18 targeted offline tests and existing Auth fixture suite pass; browser regression supplied but native Chromium unavailable in this execution environment. Docker/PostgreSQL are unavailable; fresh real authentication, storage, backup/restore and cleanup were not rerun for C18.
- Broad suite retains pre-existing failures (including historical exact-source tests on a descendant). C17's original exact-source guard also correctly rejects C18's deliberate tracker delta when run on the descendant; do not edit or bypass it. Run historical guards against their original exact revisions and C18's additive scope guard against C18. No claim of complete broad regression.
- Hosted CI not triggered: billing and disposable runtime/Founder Bot isolation authorization not verified. Exact-revision local tests are not hosted CI.
- BUILD-021, full persistent recruitment integration, authoritative MDM and final INT-R03 acceptance remain open pending the remaining gates. No release, merge, push, production migration, live notifications or new infrastructure.
