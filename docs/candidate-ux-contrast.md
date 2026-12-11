# UX-R17 — Candidate accessibility and contrast

Accepted predecessor 10ab20a7566c55107176919f1108b4349f5cee49: [job 149766207900](https://github.com/pkaateam/PkaaJobs/actions/runs/48720726217/job/149766207900) passed 36 cumulative browser scenarios.

Scope: candidate alert root CSS only. Explicit high-contrast enabled control text and borders, selected filter styling, a three-pixel focus outline for controls and programmatically focused loading/review elements, forced-color support. No changes to requests, auth, release flags or application logic.

Six new offline Chromium scenarios (three locales, normal and forced colors) verify computed normal-mode text contrast >=4.5:1, control boundary and focus contrast >=3:1, selected filter appearance, visible programmatic focus, keyboard confirmation navigation, cancellation and zero writes. Forced-color checks use system colors and verify distinct selected foreground/background plus focus geometry. These are scoped tests, not a complete WCAG audit or screen-reader certification. Existing 36 cases remain mandatory. Exact-revision CI pending. No deploy, merge, production migrations, live delivery, schedulers or additional paid infrastructure.
