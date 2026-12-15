# DEV-090 — Foundation evidence founder-review report

## Purpose

DEV-090 converts a DEV-089 reconciliation JSON report into a concise, machine-readable founder-review summary. It is an offline formatter and consistency checker. It does not connect to Foundation, authenticate a capture operator, inspect raw exports, approve a change, create a migration, or modify any environment.

## Run

```sh
node tests/dev-090-founder-review.mjs reconciliation-report.json > founder-review-report.json
node --test tests/dev-090-founder-review.test.mjs
```

Input must use `pkaajobs-foundation-reconciliation-report-v1` and explicitly assert that the source reconciliation performed no database connection, writes, or migration generation. Compared-section counts are checked against the item-level results to prevent a misleading summary.

## Disposition

- `NO_METADATA_DIFFERENCES_DETECTED`: every supplied section was compared and every item matched. This is not production acceptance, security certification, or release approval.
- `FOUNDER_REVIEW_REQUIRED`: at least one metadata difference, one-sided item, or incomplete evidence section exists.

The report preserves incomplete section names and non-matching item identities. It records founder approval as `NOT_RECORDED` and keeps migration, production-write, deployment, and merge authorization false in every generated report.

## Human acceptance gates

A founder/authorized reviewer must independently confirm:
1. The expected and observed capture IDs refer to the intended Foundation project and environments.
2. The operator, read-only execution, capture time, script revision, result exports, and redaction review are supported by the restricted capture manifest and evidence.
3. All differences and incomplete sections have documented explanations and a separately reviewed disposition.
4. Any future proposed schema/policy/storage change has a reviewed change plan, backup/recovery plan, tests, and explicit founder authorization before execution.

A report cannot satisfy these gates by itself. A clean report does not authorize merge, migration, production writes, deployment, payment activation, indexing, or launch. Do not include raw exports, candidate/employer records, credentials, or secrets in the report.

## Status

Implementation and synthetic CI tests do not constitute a live Foundation capture. No actual Foundation schema reconciliation has been completed until authorized, redacted operator evidence is supplied and reviewed.
