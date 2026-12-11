# UX-R18 — Integrated candidate experience review

Accepted baseline [a680630e9861b829b1ffdcc5520f4ddd658b688d](https://github.com/pkaateam/PkaaJobs/commit/a680630e9861b829b1ffdcc5520f4ddd658b688d), [job 149768486317](https://github.com/pkaateam/PkaaJobs/actions/runs/48721421694/job/149768486317): completed success; nine component and nine host layout browser scenarios, 18 interaction/keyboard/draft/dialog/review/operation scenarios, six contrast scenarios, original workspace regression and seven-blob component verifier all passed.

The R09 readiness review is advanced by actual CSS host-shell acceptance, complete synthetic preference interactions, focus recovery, draft restoration, dialog lifecycle and scoped contrast checks. It is not full website, physical provider, or WCAG acceptance.

| Requirement | Current disposition |
| --- | --- |
| Master 017 Candidate Dashboard | Partial; reconstructed host and preference flows accepted, full authenticated candidate dashboard not established on this revision. |
| Master 015 Multilingual Integration | Partial; English, Khmer and Simplified Chinese fixture scenarios accepted, native-language and full-site review open. |
| Master 083 Accessibility & Usability | Partial; scoped keyboard, touch targets, contrast and forced colors accepted, actual devices, screen readers and complete page review open. |
| Physical lifecycle, RLS, quota and cleanup | Independent runtime branch gates; not inherited by this UX revision. |
| Master 093 UAT / 096 Founder approval | Open for exact integrated release. |
| MDM | Governance safeguards maintained; formal master approval not certified by this review. |

Source references: [R09 readiness](candidate-ux-release-readiness.md), [master traceability](master-milestone-traceability.md), [final release register](final-release-acceptance.md), [contrast correction](candidate-ux-contrast.md).

R18 adds a dedicated offline evidence verifier covering all 42 expected browser scenario identifiers (including duplicates/missing cases), original workspace evidence, committed input hashes, exact HEAD, and protected alert release flag. The branch-only CI retains the component verifier, all existing tests and pipefail. It does not alter application code, provider settings, existing CI gates, Founder Bot or production release state. Acceptance pending at this new revision. Next: reconcile bounded UX changes with the approved integrated development baseline and master requirements without broad merge or weakening existing gates. No production activation or additional paid infrastructure.
