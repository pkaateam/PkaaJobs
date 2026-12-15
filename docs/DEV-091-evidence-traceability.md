# DEV-091 — Foundation evidence traceability

## Purpose

Correlate the DEV-088 capture manifest, DEV-089 expected/observed metadata snapshots and reconciliation report, and DEV-090 founder-review summary. This is a local, offline consistency check. It does not connect to Foundation, read raw exports, authenticate the operator, or prove that SQL was executed.

## Snapshot metadata

The observed DEV-089 snapshot must use the capture ID and UTC timestamp recorded in the completed DEV-088 manifest. It may additionally include these optional fields under `capture` to strengthen cross-file checks:

- `core_capture_file_revision`: the exact reviewed capture SQL commit SHA.
- `project_reference`: the same non-secret provider project reference as the manifest.
- `environment`: the same environment label as the manifest.

When these optional fields are present, DEV-091 requires exact agreement. When absent, DEV-091 reports only the correlation it can actually establish; it does not invent those values.

## Run

Prepare the five reviewed JSON inputs (completed manifest, expected snapshot, observed snapshot, DEV-089 reconciliation report, DEV-090 founder-review report), then run:

```sh
node tests/dev-091-evidence-traceability.mjs manifest.json expected.json observed.json reconciliation.json founder-review.json > traceability-report.json
node --test tests/dev-091-evidence-traceability.test.mjs
```

DEV-091 validates the manifest using DEV-088 rules, recomputes the DEV-089 comparison from the supplied snapshots, checks report capture IDs and safety assertions, and recomputes the DEV-090 summary before accepting its key disposition/totals. It rejects mismatched IDs, timestamp, optional project/environment/script-revision metadata, stale report links, and any approval-bearing founder-review output.

## Interpretation and limits

`IDENTIFIERS_AND_REPORTS_CORRELATED` means the supplied records agree on the identifiers and computed summaries checked by this utility. It does **not** mean the capture is authentic, exports are complete, the operator is authorized, the target project is correct, or Foundation behavior is verified. File names in the manifest are not opened or hashed by this utility; restricted raw exports remain outside the repository.

A clean traceability report does not mean `NO_METADATA_DIFFERENCES_DETECTED` unless the DEV-090 report independently says so. Any metadata differences or incomplete sections retain the DEV-090 disposition `FOUNDER_REVIEW_REQUIRED`.

Founder approval remains `NOT_RECORDED`; migration, production-write, merge and deployment authorization remain false. No schema change, merge, deployment, release, payment activation, public indexing, or production write is authorized.
