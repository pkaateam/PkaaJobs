# UX-R17 — Candidate accessibility and contrast

Accepted predecessor 10ab20a7566c55107176919f1108b4349f5cee49: [job 149766207900](https://github.com/pkaateam/PkaaJobs/actions/runs/48720726217/job/149766207900) passed 36 cumulative browser scenarios.

Scope: candidate alert root CSS only. Explicit high-contrast enabled control text and borders, selected filter styling, a three-pixel focus outline for controls and programmatically focused loading/review elements, forced-color support. No changes to requests, auth, release flags or application logic.

Six new offline Chromium scenarios (three locales, normal and forced colors) verify computed normal-mode text contrast >=4.5:1, control boundary and focus contrast >=3:1, selected filter appearance, visible programmatic focus, keyboard confirmation navigation, cancellation and zero writes. Forced-color checks use system colors and verify distinct selected foreground/background plus focus geometry. These are scoped tests, not a complete WCAG audit or screen-reader certification. Existing 36 cases remain mandatory. Exact-revision CI pending. No deploy, merge, production migrations, live delivery, schedulers or additional paid infrastructure.

## UX-R17-F01 — Immediate selected-filter feedback

[Job 149767573403](https://github.com/pkaateam/PkaaJobs/actions/runs/48721137775/job/149767573403) passed all previous 36 browser scenarios and failed the first new normal-color scenario at selected-background contrast. The observed foreground/background/border were still the unselected colors despite aria-pressed=true. The source has an inherited .btn transition of 0.2 seconds; interpolation is a likely explanation, not independently confirmed by the failed log. Disable transitions on candidate alert filter buttons only and require zero transition duration, exact normal-mode selected/unselected background colors, selected focus contrast and unchanged numerical thresholds. Corrective CI must confirm the diagnosis. No production activation or other component changes.
