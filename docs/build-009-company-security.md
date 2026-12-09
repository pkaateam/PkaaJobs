# Build 009-A — Company database contract and security gate

Status: audited; registration and updates not released.

Existing public.companies fields: id, owner_id, name, description, logo_url, website, industry, address, verification_status, created_at, updated_at.

Read-only audit: anonymous SELECT and authenticated SELECT/INSERT table grants exist. Owner INSERT requires owner_id = auth.uid() and unverified status, but does not require employer role. Owner UPDATE policy checks ownership only; it does not protect verification_status. No authenticated table-level UPDATE grant was observed; column grants and triggers require separate inspection.

Release gates:
- Require server-side employer authorization for company creation.
- Protect verification status and ownership against ordinary client changes.
- Inspect column grants, constraints, triggers and admin helper before enabling writes.
- Test guest, candidate, employer, unrelated employer and administrator access.
- Do not use legacy pk_jobs tables or grant broad UPDATE privileges.

No database changes applied.