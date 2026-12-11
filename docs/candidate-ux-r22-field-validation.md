# UX-R22 — Accessible field validation

Baseline: UX-R21 documentation revision 09a921f36bd8658c57a0377c81b4bf8c020bf80e, derived from accepted UX-R20 0ab1eb53a2516d8926bc6690a6f7b076dd38d9a7. Existing form validation uses an aggregate live alert and aria-invalid, without field-specific accessible descriptions.

Implement per-control localized error text, unique non-identity-derived form IDs, aria-describedby for invalid controls, clear-on-valid-correction only, independent forms, preserved aggregate feedback, and unchanged validation limits, payload, explicit confirmation and cleanup behavior. No network work from correction events. Offline browser regression covers all three locales, independent create/edit errors, correction, zero writes, review, focus and logout. Require 45 cumulative browser scenarios (42 prior plus three new) and 21 committed input hashes. All original component and host tests retained. This is scoped usability acceptance, not screen-reader or production certification.

Dedicated branch-only offline CI; no production, database, release gate, deployment or live delivery changes. Full integrated runtime reacceptance must use an exact later candidate revision before integration or release. CI pending.
