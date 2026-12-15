import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createExportIntegrityIndex, verifyExportIntegrity } from "./dev-092-export-integrity.mjs";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pkaajobs-dev092-"));
  fs.mkdirSync(path.join(root, "core"));
  fs.mkdirSync(path.join(root, "storage"));
  fs.writeFileSync(path.join(root, "core", "tables.csv"), "table,rls\njobs,true\n");
  fs.writeFileSync(path.join(root, "storage", "buckets.csv"), "bucket,public\nlogos,true\n");
  const manifest = {
    capture_id: "DEV-088-FND-20261215-01", environment: "preview",
    project_reference: "non-secret-project-ref", operator_role: "readonly",
    core_capture_file_revision: "a".repeat(40), redaction_reviewer: "reviewer",
    raw_export_location: "restricted://capture-01",
    capture_date_time_utc: "2026-12-15T08:00:00Z", core_transaction_read_only: "yes",
    core_result_files: ["core/tables.csv"], storage_preflight: "both_present",
    storage_capture_run: true, storage_result_files: ["storage/buckets.csv"],
    redaction_review_date: "2026-12-15", errors_or_omissions: []
  };
  return { root, manifest };
}
test("creates and verifies hashes for every declared core and Storage export", () => {
  const x = fixture();
  try {
    const index = createExportIntegrityIndex(x.manifest, x.root);
    assert.equal(index.files.length, 2);
    const report = verifyExportIntegrity(x.manifest, x.root, index);
    assert.equal(report.disposition, "ALL_DECLARED_EXPORTS_MATCH");
    assert.equal(report.file_count, 2);
    assert.equal(report.decision.deployment_authorized, false);
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});
test("detects byte changes, truncation, and missing exports", () => {
  const x = fixture();
  try {
    const index = createExportIntegrityIndex(x.manifest, x.root);
    fs.appendFileSync(path.join(x.root, "core", "tables.csv"), "companies,true\n");
    assert.throws(() => verifyExportIntegrity(x.manifest, x.root, index), /size mismatch|SHA-256 mismatch/);
    fs.unlinkSync(path.join(x.root, "storage", "buckets.csv"));
    assert.throws(() => createExportIntegrityIndex(x.manifest, x.root), /ENOENT/);
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});
test("rejects cross-capture, malformed, duplicate, missing and altered index entries", () => {
  const x = fixture();
  try {
    const index = createExportIntegrityIndex(x.manifest, x.root);
    assert.throws(() => verifyExportIntegrity(x.manifest, x.root, { ...index, capture_id: "other" }), /capture_id/);
    assert.throws(() => verifyExportIntegrity(x.manifest, x.root, { ...index, files: [index.files[0]] }), /file count/);
    assert.throws(() => verifyExportIntegrity(x.manifest, x.root, { ...index, files: [index.files[0], { ...index.files[1], sha256: "z" }] }), /malformed/);
    assert.throws(() => verifyExportIntegrity(x.manifest, x.root, { ...index, files: [index.files[0], index.files[0]] }), /duplicate/);
    const changed = structuredClone(index); changed.files[0].sha256 = "0".repeat(64);
    assert.throws(() => verifyExportIntegrity(x.manifest, x.root, changed), /SHA-256 mismatch/);
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});
test("rejects traversal, absolute paths, duplicate names, symlinks and non-files", () => {
  const x = fixture();
  try {
    const bad = { ...x.manifest, core_result_files: ["../outside.csv"] };
    assert.throws(() => createExportIntegrityIndex(bad, x.root), /traversal/);
    const absolute = { ...x.manifest, core_result_files: ["/tmp/outside.csv"] };
    assert.throws(() => createExportIntegrityIndex(absolute, x.root), /traversal/);
    const duplicate = { ...x.manifest, storage_result_files: ["core/tables.csv"] };
    assert.throws(() => createExportIntegrityIndex(duplicate, x.root), /duplicate/);
    fs.symlinkSync(path.join(x.root, "core", "tables.csv"), path.join(x.root, "storage", "link.csv"));
    const linked = { ...x.manifest, storage_result_files: ["storage/link.csv"] };
    assert.throws(() => createExportIntegrityIndex(linked, x.root), /symbolic links/);
    const directory = { ...x.manifest, core_result_files: ["core"] };
    assert.throws(() => createExportIntegrityIndex(directory, x.root), /regular file/);
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});
test("rejects a manifest with unresolved omissions and an index with a wrong size", () => {
  const x = fixture();
  try {
    const index = createExportIntegrityIndex(x.manifest, x.root);
    const incomplete = { ...x.manifest, errors_or_omissions: ["missing policy output"] };
    assert.throws(() => createExportIntegrityIndex(incomplete, x.root), /not review-ready/);
    const changed = structuredClone(index); changed.files[0].size_bytes += 1;
    assert.throws(() => verifyExportIntegrity(x.manifest, x.root, changed), /size mismatch/);
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});
