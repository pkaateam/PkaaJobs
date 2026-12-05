# Build 008-H — PkaaCV interoperability contract
Status: proposed technical contract, not an active cross-product integration.
Official release: PkaaJobs V1.0. AI-Native, free-first.

## Current supported boundary
PkaaCV produces a user-controlled PDF. The candidate explicitly selects that PDF using the existing PkaaJobs private CV upload control. No shared credentials, cross-origin token transfer, or silent synchronization. No PkaaCV deployment or API is assumed.

## File contract
- MIME application/pdf; 5-byte signature %PDF-; size 5 bytes through 10 MiB.
- Private canonical path: candidate-cvs/{authenticated user UUID}/cv.pdf.
- PkaaJobs derives the owner from its own authenticated session, never from imported metadata.
- The UI confirms replacement of the primary CV by its labeled upload/replace action.
- No executable content or raw HTML integration. Signature checks are not malware scanning.

## Future direct integration
Requires verified PkaaCV implementation, explicit consent, short-lived narrowly scoped authorization, origin allowlisting, replay prevention, revocation, deletion and privacy review. Do not send tokens via query strings or postMessage without an independently reviewed origin and session contract. No service-role credentials in browser code. No paid services by default.

## Application separation
A user-confirmed submission copies the PDF into application-documents/{owner UUID}/{application UUID}/cv.pdf. The application and metadata are created transactionally by submit_application_with_cv. Personal CV replacement does not update the submitted copy. Linked attachment update/delete is restricted by current storage policies. Retention and legitimate deletion requests require a documented procedure. Unlinked attachment audit is read-only, owner-scoped and limited to files older than 24 hours.

## Acceptance
- Export PDF from a real PkaaCV instance, manually upload into PkaaJobs, preview, download and submit.
- Reject invalid/oversized PDF, expired session, account mismatch and unconsented sharing.
- Verify actual storage operations, cross-account isolation and submitted-copy independence.
- Do not describe the future direct integration as implemented until the above gates and an actual cross-product implementation pass.
