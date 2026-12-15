# UX-R45 scoped closure and UX-R46 vacancy matching accuracy

Date: 15 December 2026. Accepted predecessor: 119b3729402af102f6f2869a71fb7945215f3ead. Branch: develop/ux-r20-final-acceptance.

All six mandatory jobs passed at the exact corrective revision:
- [Authentication 152334608239](https://github.com/pkaateam/PkaaJobs/actions/runs/49484115086/job/152334608239)
- [Account access 152334608609](https://github.com/pkaateam/PkaaJobs/actions/runs/49484115086/job/152334608609)
- [Foundation 152334608558](https://github.com/pkaateam/PkaaJobs/actions/runs/49484115086/job/152334608558)
- [Layout 152334552498](https://github.com/pkaateam/PkaaJobs/actions/runs/49484115201/job/152334552498)
- [Candidate UX 152334552013](https://github.com/pkaateam/PkaaJobs/actions/runs/49484115083/job/152334552013)
- [Runtime 152334738745](https://github.com/pkaateam/PkaaJobs/actions/runs/49484115093/job/152334738745)

105 offline scenarios, 39 committed inputs, exact multilingual combobox label, combined filters, pagination and focus verified. Local Auth, private CV Storage, owner isolation, synthetic cleanup, physical dump/restore, corruption detection, constraints and RLS positive and negative controls verified. Disposable stack removal passed. Foundation separately verified 349714-byte communication archive and eight relation fingerprints. Historical failed revision retained. Scoped UX-R45 acceptance only.

## UX-R46 implementation

Reject nonblank location terms that normalize to no letters or numbers, preventing punctuation-only searches from matching all listings. Preserve empty or whitespace-only location as unselected. Guard normalized category substring comparison against empty categories; preserve exact canonical discipline match and valid category matches. No changes to published database search or backend. Add three offline browser scenarios with synthetic positive/negative cases in English, Khmer and Simplified Chinese, including existing aliases, missing/null/punctuation-only categories, valid discipline despite missing category and combined filters. Expected cumulative evidence: 108 scenarios, 40 committed inputs. Require all six mandatory exact-revision jobs before closure.

No hosted writes, main merge, deployment, production migration, notification delivery, additional infrastructure spending or Founder Bot runtime changes. Preserve independent MDM and prior acceptance gates. Full production readiness and authoritative MDM certification remain unverified.
