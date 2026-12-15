# UX-R46 scoped closure and UX-R47 local salary matching

Date: 15 December 2026. Accepted predecessor: 684495666371fc746e44b1079675fe68f8640e6c. Branch: develop/ux-r20-final-acceptance.

All six mandatory exact-revision jobs passed: [authentication](https://github.com/pkaateam/PkaaJobs/actions/runs/49485649465/job/152339575713), [account access](https://github.com/pkaateam/PkaaJobs/actions/runs/49485649465/job/152339576228), [Foundation](https://github.com/pkaateam/PkaaJobs/actions/runs/49485649465/job/152339576146), [layout](https://github.com/pkaateam/PkaaJobs/actions/runs/49485649532/job/152339575201), [candidate UX](https://github.com/pkaateam/PkaaJobs/actions/runs/49485649421/job/152339574676), [runtime](https://github.com/pkaateam/PkaaJobs/actions/runs/49485649530/job/152339575476). 108 browser scenarios and 40 committed inputs verified. Real local Auth, private CV Storage, owner isolation, exact synthetic cleanup, physical restore, integrity, RLS controls and disposable stack removal passed. Scoped local acceptance only.

## UX-R47

Correct local salary matching: previous substring and partial digit regex could match $2,000 under $300 and miss overlapping ranges. Parse complete supported USD amounts, grouped thousands, decimals, closed ranges, open-ended lower/upper bounds and exact negotiable values. Match overlap using existing published-vacancy band boundaries; reject malformed, unknown and non-USD formats for numeric filters. No currency conversion or pay-period estimation. Preserve unfiltered listings and published database query behavior. Three offline browser regressions; cumulative target 111 scenarios and 41 committed inputs. New exact-revision CI required.

No hosted writes, production migrations, deployment, main merge, live notification activation, extra infrastructure spending or Founder Bot runtime change. Authoritative MDM and production readiness remain unverified.
