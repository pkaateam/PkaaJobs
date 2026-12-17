# PkaaJobs AI-Native Intelligent HR Operating System — reconciliation
17 December 2026 | Development only | AI-CORE-R01-A02 consent-scope extension

## Baseline and authority

The existing unified AI-R01–R06 implementation is the source of truth for scoped
AI development. Its final revision 403983ab0e7defa67589ebfd1825f884ab4cae26
passed six jobs at its own SHA; the accepted core is fixed public guidance,
synthetic statistical selection, deterministic phrases and bounded administrator
advice. It is not a general-purpose generative model. The integrated source
parent d335e99ceaf533db7e6d4f6ce92699ebcac13cf2 passed eight jobs across runs
49780391326 and 49780391495. Retain original 88-input manifest, historical
assertions, workflows and component/browser scenarios. Current acceptance must
be measured separately at the new exact SHA.

The master 101-row register is docs/int-r03-a-integration-baseline.json;
docs/int-r01-master-integration-readiness.md records architecture and
cross-branch limitations. Capability labels below are cross-cutting mappings,
not replacements for the master identities or additional engines.

## Capability matrix

| Capability | Existing implementation/evidence | Scope and remaining work |
|---|---|---|
| Auto Observe | server/proposals/vacancy-freshness-report.mjs; admin-advisor.mjs aggregates; alert and identity events | Scoped operational observations; independent authoritative MDM coverage and freshness verification open. |
| Auto Understand | ai-candidate-preparation.mjs; ai-employer-preparation.mjs; ai-model-provider.mjs | Fixed goal selection, not private CV analysis or unlimited intent understanding. This change binds permission to exact goal/locale. |
| Auto Communicate | ai-multilingual-foundation.mjs; ai-multilingual-workspace.mjs | Fixed reviewed phrases EN/KM/ZH; no delivery; native-speaker quality and hosted free-text validation open. |
| Auto Coordinate | candidate-alert-workspace.mjs; hiring-stage reconciliation and INT-R03-C17 | Bounded workflow coordination; integrated persistence and master journey acceptance separate; no scheduler activation. |
| Auto Analyze | vacancy-trend-report.mjs; business-quotation-trends-intelligence.mjs; admin-advisor.mjs | Descriptive aggregates/rule-based insights; no market or revenue inference. Full aggregate accuracy/MDM open. |
| Auto Predict | vacancy-trend-report.mjs explicitly returns forecastAvailable:false | Forecasting not verified. Need approved historical aggregate data, calibration, abstention and independent validation before use. Never predict individual hiring suitability. |
| Auto Prevent | ai-durable-admission.mjs; ai-verified-runtime.mjs; verified-admin-transaction.mjs | Scoped quota/identity/privacy and consent controls. New consent scope prevents stale permission reuse; broader risk review open. |
| Auto Execute | Local candidate/employer guidance; verified administrator guidance admission; manual recruitment operations | Only bounded, authorized execution. No automatic hiring, publication, applicant scoring, live messages or production changes. |
| Auto Verify | Exact-revision AI core/auth/DB/browser jobs; runtime scoped role verification | Historical and current tests are distinct. New consent tests and exact two-file delta verification added; MDM certification still open. |
| Auto Recover | ai-runtime-recovery-postgres.mjs; vacancy-sync-recovery.mjs; INT/UX uncertain-write reconciliation | Scoped physical recovery and fail-closed runtime; new consent may be safely re-granted after reset. Combined-stack recovery remains separate evidence. |
| Auto Optimize | business-quotation-trends-intelligence.mjs; reviewed preparation guidance | Deterministic suggestions, no automatic optimization actions, model or budget changes. |
| Auto Improve | Existing exact-revision CI, historical manifests, integration baseline | Governed human-reviewed development and regression feedback; no self-modifying runtime or autonomous training. |

## 17 December exact branch evidence

GitHub push runs checked independently; job success applies only to the exact
SHA, not to this change or a bulk merge.

| Workstream | Exact SHA | Successful scoped jobs | Runs |
|---|---|---:|---|
| AI Native R06 | 403983ab0e7defa67589ebfd1825f884ab4cae26 | 6 | 49504272719, 49504272804, 49504272831, 49504272848 |
| AI-CORE integrated | d335e99ceaf533db7e6d4f6ce92699ebcac13cf2 | 8 | 49780391326, 49780391495 |
| AI Smart Tools | 7a413e0a895d11701df45b98beed0d52f770099f | 8 | 49786077972 |
| UX-R58 | 0cf4049cc0b6df865bab32052f42eb13ae3cc4c3 | 6 | 49663800741, 49663800661, 49663800812, 49663800658 |
| UX-R58 integrated recovery | 465e3c6f281fbccf5c891dd8fc1d3fe5249d7364 | 9 | 49984311718, 49984311801, 49984311784, 49984311943, 49984311761 |
| Build-006 | 1a8f691f7250c3c3683f9a19d4cf80cbee0e16c0 | 5 | 49506513933, 49506513739, 49506513902 |
| Build-007 Foundation preflight | 538b950f0a22cd06905b8a2a46bfae3db099dfff | Unverified | No push runs returned |
| AUTH-R16 | c6e67566f540030d12a9f3f2b0ad82dd3981e08e | 7 | 49982193337 |
| CAN-R07 | 73899ca8c7697b8c62b0cc3c9737c5ff96b68b49 | 5 | 49870718957, 49870719140, 49870719069 |
| ADM-R06 native advisor | 102737530ca5b7ee8e74f2e58cb76ca044a67638 | 11 | 49984566540 |
| INT-R03-C17 | fecb370bc8ab74ee6dde957b96096c56a935f0e6 | 3 | 49984180160 |

The inspected candidate/employer source blobs were identical across the AI Smart
Tools, Auth, CAN, ADM and C17 integration branches in the available source
snapshot. The separate UX-R58 line does not contain those AI modules.
No cherry-pick or bulk merge of concurrent work is authorized by this record.
The existing Build-006 authentication and Build-007 Foundation preflight are
tracked separately, not certified by this AI scope. The historical Gmail failure
notice is not evidence that later exact revisions failed.

## Functional delta and acceptance

Candidate and employer preparation previously treated a checked consent box
as authorization for any current goal/locale. Silent selection/locale changes
could reuse the old grant. Follow existing multilingual workspace precedent:
bind the grant to the selected goal and locale; withdraw on input/change,
invalid scope or lifecycle reset. Fresh explicit consent permits local guidance
again. The original model outputs, host wiring, role checks, no-network design
and all human decision restrictions remain unchanged. No personal data is added.

The current continuity test explicitly pins the two original and two updated
Git blob IDs; all other historical inputs remain byte-identical except the
already approved exact host delta. Original historical manifest and historical
assertions remain unchanged. Twenty new regression cases exercise both roles,
three UI locales, silent goal/locale changes, explicit re-consent, input,
reset, ungranted checkbox and inactive/unsupported context. Existing eight CI
jobs remain mandatory, with the new tests added to source/component regression.

Risks: stale authorization is rejected at activation; a programmatic change
without DOM events may leave old guidance visible until the next action.
Normal input/change and existing host lifecycle events clear it immediately.
Follow-up: actual browser event/role lifecycle acceptance, cross-branch
deduplication and authoritative MDM approval. No production/release closure is
claimed. No deployment, main merge, production migration, notification activation,
paid provider, new infrastructure, Founder Bot runtime change or automatic
consequential hiring decision. Existing CI usage may count toward allowance.
