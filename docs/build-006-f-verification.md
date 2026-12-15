# Build 006-F — Authentication verification record

Updated: 2026-12-02
Status: IN PROGRESS — production release gate not passed.

## Verified evidence
- [x] GitHub static and mocked behavior tests: [run 57](https://github.com/pkaateam/PkaaJobs/actions/runs/46777639308), revision 37a2f3433bf9dcae265a368ba4f4df86d11394ef.
- [x] Live Foundation public-table RLS coverage: 18/18.
- [x] Ten privilege checks: anonymous/authenticated roles cannot insert/update role assignments or change application applicant/job or company owner.
- [x] Simulated unrelated identity cannot read existing profile or role records.
- [x] Six populated transactional RLS read checks: candidate and owning employer can read application and document metadata; unrelated identity cannot. Fixtures rolled back.
- [x] Storage migration `fix_application_document_participant_read` applied to Foundation: employer access checks exact registered object path, candidate ownership and company ownership.
- [x] Post-migration catalog checks: storage RLS enabled, corrected policy active, application bucket private.

## Password security verification — 2026-12-02
- [x] Cloud signup and recovery enforce a 12-character client-side minimum; existing login remains compatible.
- [x] Mocked signup boundary, recovery HTTPS/token checks, failed update, session revocation warning and credential cleanup tests.
- [x] English, Khmer and Chinese password requirement translation tests.
- [x] [CI run 73](https://github.com/pkaateam/PkaaJobs/actions/runs/46778901722) passed at revision ec1fc822073a1f52ac00ecca4db8b5f9c990b04d.
- [ ] Server-side password minimum and compromised-password protection: Auth configuration is not exposed by the available connector. Client validation is not a server security boundary.

## Outstanding acceptance tests
- [ ] Actual browser signup, email confirmation, valid/invalid login, CAPTCHA, recovery, refresh and logout.
- [ ] Khmer, English and Chinese account surfaces; mobile and desktop regression.
- [ ] Administrator and negative write authorization tests.
- [ ] Actual private PDF upload/download and unauthorized download rejection. Bucket empty at audit; connector lacks file transfer operation.
- [ ] Review leaked-password protection warning and free-tier mitigation.
- [ ] Review exact release revision and rerun CI before production merge.

## Scope and limitations
Database tests used simulated JWT claims, not real Auth sessions. Document metadata access is not file access. Prior account handoff, localization, session persistence and legacy vacancy compatibility concerns require browser verification. No production frontend merge authorized by this record. Draft PR #4 remains the integration gate.
