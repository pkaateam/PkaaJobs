# INT-R03-A — Cross-Branch Integration Baseline Reconciliation
16 December 2026 | Draft integration candidate only | Parent 01791d7d5fc5fb8fdc477ceacf39c5995b0180f6

**Scoped baseline prepared.** This branch preserves the accepted INT-R01 register and AI ancestry. It does not yet combine source implementations, certify production, or authorize release. All 101 master requirements remain open for full-scope combined acceptance.

## Evidence freeze
- INT-R01: 1/1 exact-revision jobs passed at `01791d7d5fc5fb8fdc477ceacf39c5995b0180f6`; job IDs 152408045158.
- AUTH: 5/5 exact-revision jobs passed at `1a8f691f7250c3c3683f9a19d4cf80cbee0e16c0`; job IDs 152409985411, 152409986018, 152409986292, 152409984667, 152409984533.
- UX: 6/6 exact-revision jobs passed at `0cf4049cc0b6df865bab32052f42eb13ae3cc4c3`; job IDs 152969296692, 152969297412, 152969297535, 152969291381, 152969291084, 152969290609.
- AI: 6/6 exact-revision jobs passed at `403983ab0e7defa67589ebfd1825f884ab4cae26`; job IDs 152402276120, 152402276154, 152402276558, 152402276564, 152402276893, 152402277101.
- ADM-Advisor: 3/3 exact-revision jobs passed at `842c199e6e34507c42b1eb7684ec6e662f6c6f5c`; job IDs 151734272799, 151734273181, 151734273505.
- ADM-Dispute: 2/2 exact-revision jobs passed at `1954e3972c09e3d8ef815bac2c8ef587ccfbab57`; job IDs 149695136079, 149695136507.
- CAN-Alerts: 5/5 exact-revision jobs passed at `99ea332650d89ef05599be8d2aaa50d5cabb5ebe`; job IDs 150858392468, 150858392404, 150858392752, 150858392976, 150858393036.
- Telegram: 1/1 exact-revision jobs passed at `4f2209eef59c51abcb7ee6a75121d6e8b18eee5a`; job IDs 153052854515.
UX-R58 manifest directly confirms 144 offline component/reconstructed-host scenarios and 52 committed input hashes at its exact revision; native integrated runtime is separate evidence and passed. Scope does not imply a packaged release.

## Branch compatibility
| Branch | Ahead / behind INT-R01 | Returned changed paths | Ancestry status |
| --- | ---: | ---: | --- |
| develop/ai-r01-unified-core | 0 / 1 | 0 | behind |
| develop/build-006-authentication | 114 / 206 | 73 | diverged |
| develop/ux-r20-final-acceptance | 188 / 206 | 144 | diverged |
| develop/can-r07-c08-c03-b03-o-body-boundary | 111 / 206 | 63 | diverged |
| develop/adm-r01-control-center | 1 / 151 | 2 | diverged |
| develop/adm-r06-ai-advisor | 0 / 33 | 0 | behind |
| develop/adm-r07-dispute-management | 81 / 89 | 50 | diverged |
| develop/consolidation-rc05f-preparation | 134 / 1838 | 53 | diverged |
| develop/foundation-protected-routes | 141 / 206 | 107 | diverged |
| feature/pk-tg-int-001-1-smart-menu | 206 / 206 | 150 | diverged |

**Important deduplication:** the Telegram branch contains the exact UX-R58 head (18 additional commits; 0 behind). Preserve the approved extension without duplicating all UX functionality. Auth and candidate alerts are divergent; protected routes and UX are divergent. Comparison metadata indicates potential compatibility risks rather than proven conflicts.

The machine-readable register preserves the complete 101-row identity and disposition, records scoped verification and closed production gates, and specifies next work.

## Next execution
INT-R03-B: inspect shared source ownership, pin minimal independent deltas, and validate actual compatible integrated behavior in a disposable candidate. Do not bulk merge branch histories, port Founder Bot runtime, activate production migrations or claim hosted readiness.

No production change, deployment, live notifications, applicant assessment, or main merge is authorized. Authoritative MDM approval and full combined runtime remain unverified.
