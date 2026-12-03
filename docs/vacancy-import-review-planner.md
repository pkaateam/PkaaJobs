# Vacancy import review planner — Build 035–037
Development proposal, 3 December 2026. No live sources approved or connected. No production change.

The pure server proposal validates structured batches (maximum 200) against a trusted, explicit source registry with authorized HTTPS origins and a permission expiry date. It validates closing dates, rejects stale records, detects source identity replay and conflicts, flags shared URLs and similar title/company/location for manual review. No network access, storage, automatic merging, or publication. The planner does not establish legal permission by itself: source records must be backed by documented authorization. The UTC review date must be explicitly supplied by the caller according to the approved operating policy.

Existing Foundation reference includes public.job_imports with source_name, source_url, external_id, job_id, imported_at, result and payload. This proposal deliberately does not write that table or map review statuses to its narrower result enum without a reviewed persistence contract.

Next: authorized administrator endpoint and verified source registry, bounded server-side fetch adapter with SSRF protections, transactional uniqueness/idempotency and audit persistence, moderation UI with safe text rendering, representative multilingual data quality and expiry review, real source permission verification and end-to-end acceptance. Keep every imported vacancy unpublished until authorized review. No paid service required for the planner. Do not claim full aggregation or AI acceptance. Exact CI must pass.
