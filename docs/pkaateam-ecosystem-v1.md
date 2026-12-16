# PkaaTeam Ecosystem V1 — official names and staged development

This scoped development increment follows PK-TEAM-TELEGRAM-001. It does not replace existing accepted work, independently scoped product releases, the authoritative MDM, or other branch-specific gates. No new database, credentials, provider, deployment, live notification, production migration or Founder runtime activation is authorized.

| Component | Official name |
|---|---|
| Ecosystem | PkaaTeam Ecosystem |
| Intelligence foundation | PkaaTeam AI Core |
| Public Bot | PkaaJobs Smart Bot |
| Mini App | PkaaJobs Mini App |
| Founder Bot | PkaaTeam Founder Bot |
| Brand symbol | Original PkaaChaan Flower |

The offline Mini App retains its existing branch palette; official hex tokens remain unverified. The original supplied 377 × 366 PNG is used unchanged (SHA-256 217f7fd6c19da051304ddf141c8aed7e5939c8cdf748dd0603cf5369cc31ff16). No custom glyph, recolor or external image load. Proposed interface direction: public green/ivory, Mini App green/ivory/gold, Founder midnight blue/green/gold. Actual theme decisions remain subject to verified brand tokens and native Telegram constraints.

## One Core / seven specialists

The single shared architecture consists of Identity, AI Gateway, Reasoning, Permission, Memory, Knowledge, Event, Workflow, Action, Communication, Language and Observability. Smart Founder, Smart Functional, Smart Link, Smart Alert, Smart Automation, Smart Intelligence and Smart Support use these contracts; they do not independently create identity stores, AI providers, security policies or notification dispatchers. Candidate and employer product records remain PkaaJobs-owned; CV and HR handoffs must remain source-verified, consent-bound, and independently accepted. Founder-only transport and execution remain isolated. Developer Bot is outside this scope.

| Phase | Status in this increment | Acceptance / next development |
|---|---|---|
| P0.1 Identity and Security | Scoped hardening implemented; full acceptance open | Validate proof-issued DB transactions, live role/session revocation, replay and lifecycle on disposable Foundation fixture; reconcile branch conflicts. |
| P0.2 AI Gateway | Existing review-only proposals; no provider activation | Reconcile AI-R01/R02 provider and durable admission contract, deterministic fallback, typed budgets and privacy. |
| P0.3 Permission | Existing scopes and RLS; no live grant changes | Test complete actor/role/tenant capability and denial matrix. |
| P0.4 Event and Workflow | Existing proposal reuse planned | Verify idempotent outbox/receipts and bounded retry; no new cron job. |
| P0.5 Smart Link | Shared account proof route hardened; link navigation pending | Verify deep-link purpose, generation, expiry and revocation in durable store. |
| P0.6 Smart Alert | Existing delivery proposals preserved | Prove opt-out, quiet hours, uncertain delivery and scoped transport in fixtures. |
| P0.7 Smart Founder and Functional | Existing advisory/read-only modules preserved | Separate capabilities, product handoff CI, explicit approval; no Founder runtime change. |
| P0.8 Language | Public preference and Mini App naming/brand improvements | Khmer/English/Chinese native review, full three-interface browser and runtime acceptance. |
| P0.9 Integrated acceptance | Not closed | Exact revision mandatory acceptance, rollback, no release without Founder authorization. |

## P0.1 scoped regression and branch decision

Base: `feature/pk-tg-int-001-2-job-search-adapter` at `7c04ab13ba2e77468fa516a58ed0d36554990e34`. It was selected for a narrowly scoped Telegram patch because the previous dedicated isolated job 153418456284 passed. It is not an integrated baseline. Read-only Git comparisons (base = other branch, head = Telegram):

| Other branch pinned SHA | Relation | Telegram ahead / behind | Merge base |
|---|---|---:|---|
| V2-R02 6b09dc6d422023510b1a10b8545b995636035dde | diverged | 225 / 209 | bbcc461f3a1e05ab784ceb3054675cbcb8d48e68 |
| AI Core native d335e99ceaf533db7e6d4f6ce92699ebcac13cf2 | diverged | 225 / 235 | bbcc461f3a1e05ab784ceb3054675cbcb8d48e68 |
| AI-native handoff a750545f40aac56d8ab5a2fbd1cbb65d2dccddee | diverged | 140 / 32 | 9fbefe43dce1928d442459fc9ae71d9ac138bb7c |
| Build 006 1a8f691f7250c3c3683f9a19d4cf80cbee0e16c0 | diverged | 140 / 29 | 9fbefe43dce1928d442459fc9ae71d9ac138bb7c |
| Build 007 538b950f0a22cd06905b8a2a46bfae3db099dfff | diverged | 1881 / 19 | 1b6d6c5c2fc72703edc126f9013af3595737c2ae |

Do not merge these divergences automatically. The new branch contains only targeted source, docs and tests. Existing database review SQL remains unchanged. No production or native app session is minted by Telegram identity proof. Legacy review link composition now denies actor/session/role drift after confirmation and validates freshness after asynchronous authentication. The dual-bot review's public-side account capability uses the existing proof-bound transaction store with current ordinary account verification, restricted checkout and atomic proof consumption. It rejects legacy client boolean confirmations; supplied trusted adapters are mandatory. Its Founder handler, tokens, and notification adapters remain unchanged. Public Smart Bot honors selected saved locale consistently and accepts zh-Hans as an alias without changing existing stored zh contract.

Local reproduction: 11/12 targeted tests failed before fixes, 12/12 passed initially after fixes; positive proof-bound adapter, language forwarding and original logo regression extended total to 15/15. Nine inherited Node regression scripts passed before and after. All local source dependencies were read from the pinned Git tree and verified by Git blob SHA (81/81). Browser fixture updated to test actual source text, local image and mobile viewport, but local Chromium wrapper lacks its executable; browser runtime is not locally accepted. Exact-revision CI evidence must be read separately; even green scoped CI cannot close full P0.1 or P0.9.

No real CV, candidate data, secret, Telegram update, payment operation or hosted AI request was used. All fixtures synthetic. All release/spending/runtime gates stay closed. Next: independently review the existing proof-dependent SQL and live-auth evidence in a disposable database; reconcile source branches; run mandatory exact-revision CI. PkaaCV/HR prior selected failed runs require separate diagnosis and acceptance; this increment does not modify either repository.
