# PkaaJobs

PkaaJobs is a recruitment and job platform from PkaaTeam, with a Cambodia-first product direction. This repository contains the website and supporting development and review materials. The presence of a feature or proposal in the repository does not establish production availability.

## Repository guide

| Path | Purpose |
| --- | --- |
| [index.html](index.html) | Main website entry point |
| [client/proposals/](client/proposals/) | Client-side modules under development or review |
| [server/proposals/](server/proposals/) | Server-side modules under development or review |
| [database/reference/](database/reference/) | Reference database material |
| [database/proposals/](database/proposals/) | Proposed database changes |
| [database/review/](database/review/) | Database review material; not an instruction to activate changes |
| [tests/](tests/) | Automated regression and acceptance suites |
| [scripts/](scripts/) | Development and verification utilities |
| [docs/](docs/) | Development, traceability and acceptance evidence |
| [.github/workflows/](.github/workflows/) | Configured CI workflows |

## Development and verification

1. Identify the approved milestone, development branch and exact source revision.
2. Review the relevant existing implementation, requirements and acceptance evidence before making a scoped change.
3. Preserve existing functionality and use synthetic fixtures for isolated acceptance. Do not use real applicant records or production credentials in tests.
4. Record actual changes, the resulting commit and the exact-revision test results. A skipped, queued or missing required test is not a pass.
5. Keep unresolved requirements open and distinguish repository implementation, isolated verification and production readiness.

See the [local Supabase acceptance guide](docs/local-supabase-acceptance.md) and [release acceptance register](docs/final-release-acceptance.md) for existing evidence and constraints. Follow the CI branch and environment requirements documented in the corresponding workflow files; do not treat this README as authorization to run or deploy anything.

## Governance and release boundaries

- Maintain the applicable PkaaTeam governance requirements, privacy, human oversight and Founder Bot runtime isolation.
- Use isolated development branches and avoid additional infrastructure cost.
- Do not merge to main, deploy, activate production database changes, schedulers or live delivery without the appropriate explicit approval and release gates.
- Preserve the independent administrator acceptance requirements.
- Review the [master milestone traceability register](docs/master-milestone-traceability.md). It is a requirements reconciliation, not a certification of completed milestones or formal governance approval.

## Development evidence

This documentation change is based on the scoped W-FINAL revision [1615faab](https://github.com/pkaateam/PkaaJobs/commit/1615faab8706e019ce4acf1a08a20385fb28a5ed). It does not replace or close any outstanding development milestone, and does not establish new runtime or production acceptance. Refer to the exact revision's CI evidence and the relevant acceptance registers for each subsequent change.
