# PKAATEAM handoff contract v1

This portable module defines the first explicit data boundary between PkaaCV,
PkaaJobs and PkaaHR. It performs no network requests, database writes, account
linking, authentication, AI calls or employment decisions. Each product keeps
its own source code, accounts, permissions, data and deployment.

## What is implemented

| Flow | Export | Receiving purpose |
| --- | --- | --- |
| PkaaCV → PkaaJobs | A candidate explicitly downloads selected CV information as a JSON handoff. | Review and populate an unsaved candidate profile draft. |
| PkaaJobs → PkaaHR | An authenticated application adapter prepares a human-approved, consented handoff for a previously recorded hire. | Review employee intake; never automatically create an employee. |

CV information includes name, headline, phone, location, summary, skills,
employment history and education. Email is excluded so imported text cannot
replace an account identity. CV PDF files and application attachments keep their
existing separate upload and access controls.

HR intake includes the tenant/application/job/candidate references, candidate
name, job title, reviewer reference and candidate-consent reference. Salary,
medical information, demographic attributes, account credentials and CV files
are excluded.

## Trust boundary

The envelopes are **unsigned and editable**. Successful validation proves only
that the data matches this contract, remains within the size limit, and declares
an acceptable validity window. It does not prove that PkaaCV or PkaaJobs issued
the file. Source labels, IDs, consent declarations, approval declarations and
timestamps are not authentication or authorization evidence.

PkaaJobs must authenticate its current user, show the imported values, require
confirmation before replacing draft fields, and retain its existing profile-save
authorization. An imported owner, account role, email or token is never accepted.
Changing accounts or closing the workflow must discard pending import state.

Before PkaaHR persists anything, a trusted receiving adapter must independently
verify the transport/source, current actor and destination tenant membership;
resolve the referenced application and consent against trusted current records;
check consent revocation; and record a human decision. The adapter must also
enforce durable idempotency and replay handling. An envelope ID alone is not a
replay defense, and a client-provided `verified: true` is not trusted identity.
The helper's `principal` argument must originate from a verified server context.

No one-click SSO, silent sync, automatic application submission, employee
creation or autonomous hiring is enabled by this module. Invalid, expired or
unsupported input fails closed. Errors name fields without logging their values.

## JavaScript API

```js
import {
  buildCvHandoff, parseHandoff, buildHireHandoff,
  validateCvHandoff, validateHireHandoff, MAX_HANDOFF_BYTES,
} from './handoff-v1.mjs';

const exportForJobs = buildCvHandoff({
  profile: currentCvData,
  consentConfirmed: true, // only after the candidate's explicit export action
});

const received = parseHandoff(jsonText); // still untrusted; review in current account
```

`buildCvHandoff` whitelists fields from the current PkaaCV model and omits unknown
metadata. Optional absent fields become blank strings or empty arrays. The
receiving validators are stricter: every declared field must be present, and
unknown fields are rejected at every level. All validators return detached
copies. Applications may inspect `HandoffError.code` for machine-readable errors;
user-facing messages should not expose private payload contents.

`buildHireHandoff` accepts `{application, principal, candidateConsent,
approvedByHuman}`. The application must already have status `hired`. The
principal must be a verified employer in the same tenant. Candidate consent must
be granted for that exact tenant, application and candidate. The helper verifies
these relationships but cannot determine whether caller-supplied facts are true;
trusted server record resolution remains mandatory.

All APIs accept an optional `now` as a `Date`, canonical UTC ISO timestamp or
integer epoch milliseconds for deterministic tests. Builders accept an optional
UUID `id`; otherwise they use `crypto.randomUUID()`, and fail when secure UUID
generation is unavailable. IDs use canonical lowercase UUID syntax. Timestamps
must equal the output of `Date.toISOString()`, including millisecond precision.

## Limits and timing

- Maximum serialized size: **128 KiB of UTF-8 JSON**, including the envelope.
- Maximum declared lifetime: **24 hours**; builders use exactly 24 hours.
- Expiry is exclusive: an envelope expiring at the current instant is rejected.
- Maximum future issue-time tolerance: **five minutes**.
- Consent/review timestamps must not follow the envelope's issue time.
- CV experience and education lists contain at most **20 entries each**.
- Field lengths use UTF-16 code units, matching existing browser `maxlength`
  and JavaScript string-length behavior. The byte limit is enforced separately.

Declared expiry helps users avoid stale transfers; it cannot prevent tampering
with an unsigned file. Revocation, trust, durable replay control and retention
must be implemented by the receiving application.

## Validation

Run the dependency-free contract checks from the repository root:

```sh
node --test tests/pkaateam-handoff.test.mjs
```

Tests exercise both flows, explicit approvals, tenant/consent binding, malformed
and unsupported envelopes, prototype/accessor inputs, size and Unicode limits,
expiry boundaries, and detached copies. These contract checks do not establish
live cross-product authentication, Supabase isolation, production readiness or
full PkaaHR functionality.
