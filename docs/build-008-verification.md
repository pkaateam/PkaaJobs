# Build 008 — CV and Document Management
PkaaJobs V1.0 | Development verification record | 2026-12-02

## Evidence
- CI run [146](https://github.com/pkaateam/PkaaJobs/actions/runs/46792014809), revision 1249fa759a539f9e2289e699f2ef9c38847888b6: successful static and mocked behavior verification.
- Private candidate-cvs bucket, PDF-only, 10 MiB, owner-scoped RLS.
- Private CV save, replace, retrieve, sandboxed preview and deletion UI; automated validation, session isolation and preview lifecycle checks.
- Cloud application submission uses an independent application attachment and transactional submit_application_with_cv RPC. Authenticated execution only. Consent, duplicates, independent path and uncertain-response recovery tested with mocks.
- Application history and participant download frontend implemented; live REST embedding and actual file transfers outstanding.
- Linked attachment update/delete policies restrict owner mutation. Catalog verification passed; actual Storage API enforcement and concurrent operations remain untested.
- audit_my_unlinked_application_cvs: owner-scoped read-only audit, 24-hour minimum age, 100-row cap, excludes linked documents and existing applications. Empty-scope SQL execution and mocked UI validation passed.
- PkaaCV interoperability contract documented; direct product integration not implemented.

## Retention and cleanup safeguards
No automatic deletion. The 24-hour audit threshold is a review filter, not a retention period. Before any cleanup, confirm application status, document linkage, ownership, applicable retention obligations and absence of an active submission. Use the authenticated Storage API, never direct DELETE against storage.objects. Preserve documents when submission outcome is uncertain. Establish a founder-approved retention and privacy-request process before public launch; no legal retention duration is asserted here. Test concurrent upload/submission/cleanup and recovery before enabling deletion workflows.

## Outstanding acceptance
- Real authenticated browser PDF upload, replacement, preview, retrieval and deletion on supported devices.
- Real candidate submission, employer participant download, outsider denial and immutability of submitted attachments.
- Live API schema relationship and permissions checks, failure recovery, orphan cleanup and concurrency.
- Review all three locales in browser; validate remaining legacy controls.
- Resolve inherited leaked-password protection warning or formally assess before release.
- Reconcile build breakdown with official MDM. No production merge or release approval implied.
- No additional paid infrastructure introduced.
