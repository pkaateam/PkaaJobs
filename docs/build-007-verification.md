# Build 007 — Candidate Profile and Account Management
Official product release: PkaaJobs V1.0. Development branch only.

## Implemented scope
Personal and contact information, biography, discipline, experience, education, employment history, skills, qualifications, job preferences, and equal-weight completeness across 11 editable fields. Extended fields use bounded text rather than structured repeatable records. Extended labels support English, Khmer and Simplified Chinese. Email and roles remain protected.

## Evidence
- CI run [110](https://github.com/pkaateam/PkaaJobs/actions/runs/46780753972), revision d72f829a1451fe0bdd4bc375a7b6c0b539b2863e: static and mocked behavior checks passed.
- Live Foundation migration build_007_extended_profile_fields: five bounded text fields; authenticated update grants, anonymous read denied.
- Live SQL transaction with simulated authenticated JWT claims: owner saved and read seven professional fields; unrelated account could neither read nor modify owner profile. Rolled back temporary fixtures.
- Existing profile RLS SELECT, INSERT and UPDATE ownership policies verified.
- Security advisor: one existing warning, leaked password protection disabled.

## Release gates (not yet passed)
- Real browser sign-in, profile edit, save, reload and sign-out in three locales.
- Real authenticated REST round trip and account switching.
- Resolve or formally assess inherited authentication warning and remaining Build 006 acceptance gates.
- Verify exact release revision before merging; no production deployment authorized by this record.
- Reconcile internal build breakdown with official MDM; this document is not evidence of MDM approval.

No additional paid infrastructure introduced.
