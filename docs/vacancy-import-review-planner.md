# Vacancy import review planner — Build 035–037
Development proposal, 3 December 2026. No live sources approved or connected. No production change.

The pure server proposal validates structured batches (maximum 200) against a trusted, explicit source registry with authorized HTTPS origins and a permission expiry date. It validates closing dates, rejects stale records, detects source identity replay and conflicts, flags shared URLs and similar title/company/location for manual review. No network access, storage, automatic merging, or publication. The planner does not establish legal permission by itself: source records must be backed by documented authorization. The UTC review date must be explicitly supplied by the caller according to the approved operating policy.

Existing Foundation reference includes public.job_imports with source_name, source_url, external_id, job_id, imported_at, result and payload. This proposal deliberately does not write that table or map review statuses to its narrower result enum without a reviewed persistence contract.

Next: authorized administrator endpoint and verified source registry, bounded server-side fetch adapter with SSRF protections, transactional uniqueness/idempotency and audit persistence, moderation UI with safe text rendering, representative multilingual data quality and expiry review, real source permission verification and end-to-end acceptance. Keep every imported vacancy unpublished until authorized review. No paid service required for the planner. Do not claim full aggregation or AI acceptance. Exact CI must pass.

## Administrator review endpoint proposal
Added a disabled-by-default POST /vacancy-import/review-plan handler with existing administrator credential and rate-limit composition, same-origin checks, bounded JSON body, server-owned source registry and complete deduplication context requirement. Returns only row-indexed review outcomes and counts; no source URLs, persistence, network retrieval or publication. The trusted context reader still needs a verified transaction-backed implementation and a completeness strategy beyond the explicit fixture limits. No hosted route or source permission is enabled. Fixture checks enter the existing regression suite; exact CI and live authorization remain required.

## Private database review proposal
Added isolated schema for disabled-by-default source permissions, actor-bound batch records, minimized review rows and one recorded review decision per row. No raw source payload or URL query parameters retained; no public vacancy writes or direct API grants. SQL fixture checks cover private privileges, replayed row key, rejected-row minimization and blocked publication. A verified transaction adapter, atomic batch count and identity checks, source permission revalidation, and review decision eligibility remain outstanding. Content digest is an explicit future server contract, not an assertion of complete dedupe persistence. Only disposable PostgreSQL CI is authorized; no hosted migration.

## Transaction adapter proposal
Added disabled-by-default live-session verified batch storage with serialized proposal writers, source permission lock, bounded complete history and transactional review rows. URL equality uses SHA-256 digests rather than retained URLs; hashes are not anonymization and remain private. Repeated batch IDs fail closed, not idempotent success. This only covers private import history, not existing public jobs, full marketplace dedupe or live endpoint integration. Mocked rollback tests and SQL schema fixtures require exact CI; no hosted migration or publication.

## Review decision adapter and schema correction
Corrected malformed digest-column DDL from e4352b6. Added disabled verified-session review decision adapter: row locking, one decision, exact replay receipt, source permission and expiry recheck for retain-for-draft; conflicts cannot be retained as drafts. No publication or public job write. Directory, HTTP route, UI, database-backed adapter acceptance and exact CI remain open.

## Import review directory proposal
Disabled verified-session directory with bounded keyset pages, outcome/date/pending filters, available review actions and aggregate import outcome counts. Counts cover all private import rows in the selected date range, not unique jobs or nationwide market coverage; statistics and live pages can differ under concurrent writes. No URL/digest/actor fields returned. HTTP and UI integration, source management, standardized location/category reporting and real database acceptance remain outstanding. No production change.

## Import administration API and browser client
Added disabled-by-default composed history, batch intake and review decision routes plus a same-origin session-generation-guarded client. The routes use existing administrator authorization and rate limiting and independently verified transaction adapters. No publication route; bounded request/response and minimized receipts. Synthetic HTTP/client checks enter regression CI. DOM dashboard, source management, live route mounting, provider/database acceptance, and standardized market coverage remain open.

## Administrator import dashboard proposal
Explicitly mounted disabled-by-default DOM view with import-only counts, outcome/date/pending filters, cursor navigation, text-only vacancy rendering, locally derived permitted actions, explicit confirmation, Khmer/English/Simplified Chinese labels and session-generation clearing. Synthetic DOM fixture tests enter regression CI; native-language review, real browser accessibility/responsive acceptance, source management, batch intake UI, live mounting and standardized market coverage remain open. No public publication or hosted change.
