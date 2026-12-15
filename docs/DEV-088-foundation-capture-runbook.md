# DEV-088 — Authorized Foundation capture runbook

## Purpose and boundary

This runbook governs the next **read-only metadata capture** needed to compare the current hosted Foundation schema with the reviewed 3 December 2026 reference snapshot.

It is an operator handoff, not proof that a live connection or capture has occurred. It does not authorize schema changes, data access beyond the listed metadata, application writes, migrations, production testing, deployment, release or merge.

## Operator prerequisites

- The operator is authorized to inspect the intended Foundation project and its database metadata.
- Confirm the exact project/environment in the provider dashboard before opening a SQL session. Do not rely on a remembered project name or a copied connection string.
- Use the provider's SQL editor or an approved database client with a read-only database role. Do not use a service-role key, owner credential or elevated administrative session for convenience.
- Do not paste passwords, API keys, access tokens, connection strings or private keys into GitHub, issues, chat, terminal transcripts or exported files.
- Keep the project reference and timestamp in the capture manifest; do not include credentials or personal data.

## Capture sequence

### A. Core vacancy schema

1. Open `docs/DEV-088-foundation-readonly-capture.sql` from the reviewed branch revision.
2. Confirm the SQL begins with `BEGIN READ ONLY;` and ends with `COMMIT;`. The repository's static guard is a helpful check, not a substitute for operator review.
3. In the confirmed target project, execute the complete file as one transaction using the authorized read-only role. Stop if the transaction cannot be made read-only, any query errors, or the displayed database/project does not match the intended environment.
4. Export **every result set**, preserving column headers and full values. Do not export application rows or candidate/employer personal data.
5. Record the environment label, project reference, capture timestamp (UTC), executing role and whether the transaction reported read-only.

### B. Optional managed Storage metadata

1. Only after the core capture, run this preflight in a read-only session:

   ```sql
   BEGIN READ ONLY;
   SELECT
     clock_timestamp() AS captured_at_utc,
     to_regclass('storage.buckets') AS storage_buckets_relation,
     to_regclass('storage.objects') AS storage_objects_relation;
   COMMIT;
   ```

2. If either relation is absent, record that it is absent and **do not** execute the optional Storage file.
3. If both relations exist, review and execute `docs/DEV-088-foundation-storage-readonly-capture.sql` as a complete read-only transaction.
4. Export every result set, including an empty result set where applicable. Do not export object names, file contents or candidate documents.

## Export and redaction

- Keep the original raw export in the operator's approved restricted storage. Do not commit raw exports to this public repository.
- Prepare a separate review copy. Remove credentials, tokens, connection details, personal data and any unrelated sensitive values.
- Function bodies and policy expressions can contain hard-coded secrets or sensitive business logic. Inspect them before sharing; redact secrets without altering the surrounding SQL structure needed for review.
- Preserve function identity/signatures, security-definer flags, function settings/ACLs, trigger definitions, policy commands and predicates, table/schema privileges, RLS flags and capture timestamps.
- If a result set is missing, truncated, ambiguous or failed, mark it **incomplete**. Do not infer absence from a failed query.

## Capture manifest template

Copy and complete this block alongside the redacted export:

| Field | Operator record |
|---|---|
| Capture ID | `DEV-088-FND-YYYYMMDD-NN` |
| Environment | `preview / staging / production / other` |
| Project reference | Non-secret provider project reference |
| Capture date/time | UTC ISO 8601 |
| Operator role | Database role used; no credentials |
| Core capture file revision | Commit SHA reviewed before execution |
| Core transaction read-only | `yes / no / unknown` |
| Core result sets exported | Count and filenames |
| Storage preflight | `both present / one or both absent / query failed` |
| Optional Storage capture run | `yes / no` |
| Storage result sets exported | Count and filenames, or not applicable |
| Redaction review | Reviewer and date |
| Errors / omissions | Exact query section and reason |
| Raw export location | Restricted location reference only; no public URL if access is sensitive |

## Handoff acceptance checklist

- [ ] Correct target project/environment independently confirmed.
- [ ] Authorized read-only role used; no elevated credentials shared.
- [ ] Core file revision and read-only transaction boundary reviewed.
- [ ] All core result sets exported and reconciled to the manifest.
- [ ] Storage preflight completed; optional capture run only when both relations exist.
- [ ] All optional Storage result sets exported, or absence documented.
- [ ] Redacted review copy inspected for secrets and personal data.
- [ ] Raw exports retained in restricted storage and not committed.
- [ ] Incomplete sections, errors and limitations explicitly recorded.
- [ ] Founder/authorized reviewer receives the redacted manifest and export.

## What happens after handoff

Only after the redacted capture and manifest are reviewed:

1. Compare live table/column definitions, constraints, indexes, RLS, policies, triggers, function definitions/security metadata and grants against the reviewed reference snapshot.
2. Produce a difference report that separates confirmed differences, missing evidence and unchanged items.
3. Identify any required isolated-environment tests. Do not change application or database code based only on assumptions.
4. Obtain explicit founder approval before any migration, write test, merge, deployment or release.

A successful capture is still metadata evidence only. It does not prove PostgREST behavior, signed-out browser discovery, private Storage authorization, candidate document access, full employer onboarding or production readiness.


## Machine-check the completed manifest

- Use `docs/DEV-088-capture-manifest.example.json` as a field-name template only. Replace every placeholder with the actual non-secret operator record; select `both_present` or `one_or_both_absent` for Storage and make the run/result-file fields consistent with that preflight.
- Keep the manifest itself free of credentials, tokens, connection strings, personal data and public links to restricted exports.
- Run the repository validator from the repository root:

  ```sh
  node tests/dev-088-capture-manifest.mjs path/to/completed-manifest.json
  ```

- A successful result means only that the manifest is structurally complete and internally consistent for metadata reconciliation. The validator does not inspect export file contents, authenticate the operator, establish the project identity, verify SQL execution or prove hosted application behavior.
- The automated synthetic acceptance cases run with `node tests/dev-088-capture-manifest.test.mjs` and are part of the DEV-088 GitHub Actions workflow.
