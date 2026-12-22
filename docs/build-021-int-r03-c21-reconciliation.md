# INT-R03-C21 — authoritative participant history response validation

2026-12-22 (Cambodia). Local C20 parent: 7ae810f827b3ffd84582a844e216e788270dede5.
GitHub C17 remains 8dec6662e451ced810c4c6208d35c017f70ce503; later local C18–C20 are not accepted remote revisions. MASTER-101-R05 evidence was read independently; its scoped changes and physical-runtime blockers are not transferred to this workstream. No other product/workstream is modified.

## Functional delta
- Candidate, employer-received and combined history reject invalid Gregorian timestamps (including normalized February 30 and hour 24) before displaying any records or taking a cursor.
- Selected vacancy and company search terms must literally match visible response fields, case-insensitively. Unexpected off-filter data fails closed; the existing retry retains filters. Khmer and Chinese literal searches remain supported. The client deliberately does not use locale-dependent database collations as a fallback; unusual case mappings may be rejected rather than show unconfirmed results.
- No direct data mutation, schema, policy, auth, alert, AI or Founder Bot changes.
- New regression tests reproduce both defects against the original C20 source; a reversible source guard verifies every other host byte is unchanged. A native DOM scenario covers the same validations, but requires real Chromium to execute.

## Acceptance boundary
C19's original historical guard passes on pristine C20; it is not altered. On C21 the historical comparison intentionally reports a new mismatch because the tracker source changed; the C21 reverse guard proves the four reviewed edits against the exact parent hash. All existing broad-suite historical failures remain visible; do not relabel them as passes.
Native DOM tests use synthetic offline data, not real authentication. C20 physical acceptance runner is not reauthorized for C21: use an explicitly approved exact-revision disposable runtime procedure, never fake CI identity or weaken the C20 hard-coded runtime guard. Chromium, real Auth, persistent database workflow, private storage, restore, and authoritative MDM require separate actual verified evidence. Full acceptance remains open. No deploy, push, merge, live notifications, migrations or additional infrastructure.
