# PkaaJobs • Seven open milestones

Proposed acceptance criteria for review. The staging record remains 94 of 101 with scoped evidence at 5ced3f56. These local prototypes have no production routes, UI wiring, persistent data or live authorization. Their ten tests use synthetic fixtures. The caller must obtain trusted identity, consent and interaction records server-side. Never bind these arguments directly to request bodies.

## Local prototypes

| ID | Verified locally | Required before closure |
|---|---|---|
| 029 Talent pool | Search checks verified employers, exact skills, scoped consent, revocation and expiry. Only aliases and matched skills are returned. | Resolve identity and consent from live authorized records. Prove cross-company isolation, immediate withdrawal, rate limits and audit coverage in two simultaneous sessions. Verify candidate visibility controls in all three locales. |
| 047 Community | Posts are hidden until independent moderation. Reports hide published content. Withdrawal is owner-only. | Verify durable moderation history, conflict-of-interest checks, block and appeal handling, abuse limits and safe text rendering. Confirm published and withdrawn visibility in separate accounts. |
| 048 Reviews | Only the participant in a completed interaction can submit a rating from 1 to 5. Duplicate submissions fail within one process. | Verify interactions from trusted records and enforce uniqueness across concurrent writes and restarts. Review anonymity, personal information in free text, retaliation, dispute handling and deletion. |
| 055 International vacancies | Cambodia, Thailand and Singapore exercise three currencies and three locales. The formatter reports translation fallback and preserves unknown sponsorship. | Confirm target markets and supported pay conventions. Verify approved translations, local disclosures, work authorization, posting, search and applications with jurisdiction-specific review. |

## Decisions and validation still needed

| ID | Proposed acceptance criteria |
|---|---|
| 030 AI screening | Keep screening inactive. Obtain explicit authorization and independent legal and privacy review before any evaluation. Define permitted inputs, candidate notice, correction and appeal rights. Verify human control, bias assessment, audit and deletion. No automatic ranking or rejection. |
| 041 Career agent | Approve a candidate-controlled scope. Validate consent per task, cancellation and session isolation. Require review before external actions. Verify no application, message or profile change occurs after withdrawal. Test inaccurate suggestions and all three locales. |
| 042 Predictive analytics | Define the target, geography and horizon. Obtain representative, time-stamped vacancy observations with documented coverage. Compare rolling holdouts against an agreed seasonal baseline, with preapproved error limits, uncertainty and abstention rules. Import review counts cannot establish labor demand. |

## Verification

Run `node --test tests/milestone-review.test.mjs` from the repository root. The local suite passed 451 of 459 including all ten new cases. Eight historical checks still require their original revisions. For each milestone, retain the exact revision, test results, unresolved exceptions and independent owner decision before changing its formal status. No milestone has been signed off by this review.
