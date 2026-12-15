# UX-R43 scoped closure and UX-R44 preference option localization

Date: 15 December 2026. Accepted predecessor: 42f892de9ccce1fcb2199d7b5d6c1ca00eb66838. Branch: develop/ux-r20-final-acceptance.

## UX-R43 — accepted

All six mandatory jobs completed successfully at the exact predecessor revision:
- Authentication [152321846926](https://github.com/pkaateam/PkaaJobs/actions/runs/49480296265/job/152321846926)
- Account access database [152321846388](https://github.com/pkaateam/PkaaJobs/actions/runs/49480296265/job/152321846388)
- Foundation database [152321846710](https://github.com/pkaateam/PkaaJobs/actions/runs/49480296265/job/152321846710)
- Layout [152321845783](https://github.com/pkaateam/PkaaJobs/actions/runs/49480296197/job/152321845783)
- Integrated candidate UX [152321846865](https://github.com/pkaateam/PkaaJobs/actions/runs/49480296291/job/152321846865)
- Integrated runtime [152321846344](https://github.com/pkaateam/PkaaJobs/actions/runs/49480296163/job/152321846344)

99 offline browser scenarios and 37 committed input hashes verified; previous runtime regression blobs preserved. Runtime logs confirm owner isolation, private CV storage, guarded PDF absence, exact synthetic account/schema/row cleanup, database dump and corruption detection, physical restoration, constraints, identity sequence and effective RLS read/write denial with positive controls. Stop disposable stack succeeded. Foundation communication schema recovery independently passed (349715 bytes, eight relation fingerprints). Scoped local evidence only.

## UX-R44 — implementation

Verified gap: six employment-type and three work-mode options in candidate career preference selectors display English only. Their implicit HTML values are consumed by currentRecommendationPreferences and existing preference restoration. Add explicit unchanged canonical values and translated labels via existing data-profile attributes. Preserve matching, storage, consent, account behavior and all release gates. New offline regression tests cover all option labels and canonical values in three locales, switching locale with a selected preference, actual matching getter, and no network or storage writes. Expected cumulative coverage 102 scenarios and 38 committed input hashes. Existing tests unchanged; all six mandatory jobs must pass on the new SHA.

Master 015/083/084 remain partial; full UAT, native-language review, authoritative MDM certification and production readiness remain unverified. Preserve independent ADM-R06 I03/I04 and Founder Bot gates. No deployment, main merge, hosted writes, migration activation, live delivery, scheduler activation or paid infrastructure.
