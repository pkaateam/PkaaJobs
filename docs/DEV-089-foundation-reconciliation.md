# DEV-089 — Foundation metadata reconciliation

## Purpose

Compare two **already captured, redacted metadata snapshots** (for example, an approved reference snapshot and a later authorized Foundation capture). The utility is local and offline: it reads JSON files only. It does not connect to Foundation/PostgreSQL, inspect raw SQL exports, infer undocumented schema, generate migrations, or write to any system.

## Input format

Both files use `pkaajobs-foundation-metadata-v1`:

```json
{
  "format": "pkaajobs-foundation-metadata-v1",
  "capture": {
    "capture_id": "replace-with-operator-assigned-id",
    "captured_at": "2026-12-15T08:00:00Z",
    "read_only": true
  },
  "sections": {
    "tables": {
      "status": "complete",
      "items": [
        {
          "kind": "table",
          "name": "jobs",
          "rls_enabled": true,
          "columns": [
            { "name": "id", "type": "uuid", "nullable": false },
            { "name": "status", "type": "text", "nullable": false }
          ]
        }
      ]
    },
    "policies": {
      "status": "not_captured",
      "reason": "Operator has not exported policy metadata"
    },
    "storage": {
      "status": "failed",
      "reason": "Storage metadata query failed"
    }
  }
}
```

The example values above illustrate shape only; they are **not** asserted PkaaJobs schema facts. Replace all values with evidence from the actual redacted export. Do not include application rows, candidate/employer PII, credentials, tokens, connection strings, or raw function bodies that may embed secrets.

Each section status must be:
- `complete`: the operator confirms the section query/export completed; `items` is required and may be empty.
- `failed`: attempted but failed; absence cannot be inferred.
- `not_captured`: not attempted or not supplied; absence cannot be inferred.

Each item requires stable `kind` and `name` identity. Remaining properties are compared as supplied. Keep item arrays in a deterministic order where array order is semantically meaningful (for example, ordered column definitions); object key order is ignored. Use consistent normalized names and representations across both files.

## Run

```sh
node tests/dev-089-foundation-reconcile.mjs expected.json observed.json > reconciliation-report.json
node --test tests/dev-089-foundation-reconcile.test.mjs
```

## Report interpretation

- `MATCH`: same identity and normalized metadata.
- `DIFFERENCE`: same identity, different metadata; requires human review.
- `ONLY_EXPECTED` / `ONLY_OBSERVED`: item exists on one side only, reported only when **both** corresponding sections are marked `complete`.
- `INSUFFICIENT_EVIDENCE`: one or both section captures are missing, failed, or not captured. This is not evidence of absence.

The report explicitly records that no database connection, writes, or migration generation occurred. It does not establish project identity, authenticate the operator, verify that a SQL script actually ran, or prove PostgREST, RLS, Storage, browser, or production behavior. Those remain separate acceptance gates. Never apply a migration or change live configuration based on this report alone.

## Safety boundary

- Keep the existing read-only Foundation capture runbook as the source of operator procedure.
- Obtain founder/authorized-operator approval before any real Foundation capture.
- Keep raw exports in restricted storage; provide only redacted normalized metadata to this utility.
- Review every difference with an authorized technical operator and the founder.
- No schema migration, policy change, merge, deployment, public launch, or production write is authorized by this utility or its CI tests.
