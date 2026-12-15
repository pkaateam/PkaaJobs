# Pkaateam | AI Native — integration foundation v1

## Status

Development change, based on `1d34d9b3ca12d99a581ae2bccbde5057ea48e884`. This joins the PkaaCV profile handoff to the native PkaaJobs profile form and prepares a controlled hiring handoff for PkaaHR. It does not establish a live three-product platform, common sign-in, an operational HR service, or production acceptance.

The concurrent INT-R02 repair at `1a8f691f7250c3c3683f9a19d4cf80cbee0e16c0` was subsequently reconciled into this branch. Its recovery document, vacancy module route and preflight are preserved; the integration adds only its two extra CV module routes and corresponding checks to that fixture.

Product repositories, authentication boundaries, databases, deployment histories and release decisions stay independent. The common module is a small, newly authored wire contract; no private product implementation is embedded in PkaaJobs.

## Working candidate workflow

1. In a compatible PkaaCV development build, choose **Review PkaaJobs transfer**, inspect the fields and approve the download.
2. Sign in to PkaaJobs with a verified candidate account and open **My PkaaJobs Profile**.
3. Choose the downloaded JSON under **Import from PkaaCV**. Inspect the displayed account and field preview.
4. Select the fields to copy and confirm that the information is yours. **Add selected fields to form** changes only the unsaved form.
5. Review the result and use the existing **Save Profile** action. Its existing authenticated persistence remains responsible for authorization and storage.

This does not replace the existing PDF upload/submission contract. Account email, role, credentials, ownership, PDF attachments and submitted application copies are not imported. Empty source fields never erase existing fields. Fields exceeding Jobs' limits are omitted with a visible explanation; text is never silently shortened. The import clears on dialog close, logout, account changes and locale changes. An edited form, expired file, changed session or superseding file read invalidates prior approval.

## Contract and trust boundary

`integrations/pkaateam/handoff-v1.mjs` defines two versioned, bounded contracts:

| Contract | Source and target | Outcome |
| --- | --- | --- |
| `pkaateam.cv-handoff` v1 | PkaaCV to PkaaJobs | User-reviewed profile draft |
| `pkaateam.hire-handoff` v1 | PkaaJobs to PkaaHR | Human-reviewed employee-intake request |

JSON is limited to 128 KiB UTF-8, declared lifetime is at most 24 hours, identifiers and timestamps are validated, and unsupported received fields are rejected. The files are unsigned and editable: their source labels, identities and consent statements are **not authentication or authorization proof**. CV ownership is the receiving native session. Any HR receiver must resolve authoritative source records, membership and current consent independently.

## HR export proposal

`server/proposals/pkaateam-hire-export.mjs` exports `createPkaaTeamHireExport`. It is disabled by default and is not mounted in the application. A host must provide authoritative `authorize`, `readApplication`, and `readCandidateConsent` adapters. The actual cross-product consent store is not supplied.

Only an already recorded `hired` application can be exported. The request requires explicit human approval, a current employer principal in the same tenant, candidate consent bound to the exact application/candidate/tenant, and fresh authorization/consent checks after asynchronous reads. A consent expiry caps the envelope expiry. The output contains minimal name/job and reference information, not salary, medical records, full CV, credentials or an employment decision. The proposal performs no database write, upload to HR or employee creation.

## Isolated browser fixture repair

The pinned fixture returned HTTP 404 for the dynamically imported vacancy-submission retry module. The modified fixture now serves exact GET paths for that module, the CV importer and the shared contract. HTTP preflight assertions verify actual bytes and MIME types and retain rejection of unsupported methods/paths. No general file server or relaxed path lookup was added.

## Verification and limits

Run the new tests with Node 20 or later:

```sh
node --test tests/pkaateam-handoff.test.mjs tests/pkaateam-cv-import.test.mjs tests/pkaateam-hire-export.test.mjs
node tests/vacancy-submission-idempotency.mjs
```

The dedicated workflow runs these checks on the development branch and relevant pull requests. It does not replace authentication, isolated account/database, Foundation/RLS, exact layout, runtime, backup/restore or candidate UX acceptance. All existing workflow definitions and branch guards remain unchanged.

Full runtime acceptance requires the actual combined revision on an approved validation branch. PR #5's branch divergence remains a separate integration obligation. The new fixture route is locally verified; a passing complete Supabase/browser run is still needed to establish that the observed employer-mobile failure is resolved in context. New language wording needs native-language review.

## Remaining activation work

- Reconcile the intended integration baseline and preserve its CI triggers and governance.
- Verify candidate export/import and native profile persistence in authenticated desktop/mobile flows.
- Implement authoritative cross-product consent, tenant mapping, transport identity and revocation.
- Connect the proposed Jobs export to an approved server route and the HR intake to its own durable review store.
- Verify real cross-tenant denial, retries, rollback/recovery and source-record freshness.
- Mount an authorized AI provider only after its processing consent and audit path are verified; generated assistance remains a human-reviewed proposal.
- Obtain the separate release decision before production changes.

Overall platform completion remains unknown. Passing contract checks are not a product-completion percentage.
