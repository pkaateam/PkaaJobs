# DEV-092 — Foundation export integrity

## Purpose

Create and verify a SHA-256 inventory for every export filename declared in a review-ready DEV-088 capture manifest. Both core and optional Storage result files are included. The tool is local and offline; it does not connect to Foundation, change database state, inspect application records, or authenticate the origin of an export.

## Operator workflow

1. Complete and validate the DEV-088 capture manifest.
2. Place the redacted CSV/result exports in a restricted local evidence directory, preserving the relative filenames declared in the manifest.
3. Create the inventory:
   ```sh
   node tests/dev-092-export-integrity.mjs create-index manifest.json evidence-directory integrity-index.json
   ```
4. Store the integrity index separately from the export directory (ideally in a separately controlled evidence location). Do not commit raw exports or the index if it contains restricted metadata.
5. Verify the package before reconciliation or transfer:
   ```sh
   node tests/dev-092-export-integrity.mjs verify manifest.json evidence-directory integrity-index.json
   ```
6. Retain the output with the evidence review record. A successful verification reports `ALL_DECLARED_EXPORTS_MATCH`.

## Checks

- Requires a structurally review-ready DEV-088 manifest with no unresolved omissions.
- Covers all filenames in `core_result_files` and `storage_result_files`.
- Rejects absolute paths, traversal, duplicate filenames, missing files, directories and symbolic links.
- Records SHA-256 and byte length per export, sorted by relative filename.
- Verification checks capture ID, exact file set, digest and byte length. Any missing or modified export fails closed.
- The CLI refuses to overwrite an existing integrity-index path.

## Security and limitations

SHA-256 detects accidental or subsequent byte changes when compared with a separately retained index. It does **not** establish who created the index, when the files were captured, whether the index itself was altered, or whether the exports came from the declared Foundation project. The index is not digitally signed. A malicious operator able to replace both exports and index can produce a matching pair.

The utility does not inspect CSV semantics, validate query completeness, prove that the read-only SQL ran, or prove hosted schema, RLS, grants, PostgREST, Storage authorization, or production readiness. Do not put credentials, tokens, private keys, personal data, or raw export contents into the repository.

Founder approval remains `NOT_RECORDED`; migration, production-write, merge and deployment authorization remain false. No live Foundation operation, production write, merge, or deployment is performed.
