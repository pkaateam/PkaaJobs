#!/usr/bin/env node
/**
 * DEV-092: create and verify SHA-256 inventories for declared Foundation exports.
 * Integrity is not authenticity: this utility does not connect to Foundation.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { validateCaptureManifest } from "./dev-088-capture-manifest.mjs";

function fail(message) { throw new Error(message); }
function declaredFiles(manifest) {
  const names = [...(manifest.core_result_files || []), ...(manifest.storage_result_files || [])];
  const seen = new Set();
  for (const name of names) {
    if (typeof name !== "string" || !name.trim() || name.includes("\\") ||
        name.startsWith("/") || /^[A-Za-z]:/.test(name) ||
        name.split("/").some(part => !part || part === "." || part === "..")) {
      fail("export filename must be a normalized relative path without traversal: " + String(name));
    }
    if (seen.has(name)) fail("duplicate export filename in capture manifest: " + name);
    seen.add(name);
  }
  if (!names.length) fail("capture manifest declares no export files");
  return [...names].sort();
}
function resolveEvidenceFile(root, relativeName) {
  const rootReal = fs.realpathSync(root);
  const candidate = path.resolve(rootReal, ...relativeName.split("/"));
  const rel = path.relative(rootReal, candidate);
  if (!rel || rel.startsWith(".." + path.sep) || rel === ".." || path.isAbsolute(rel)) {
    fail("export path escapes evidence directory: " + relativeName);
  }
  let current = rootReal;
  for (const part of relativeName.split("/")) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) fail("symbolic links are not accepted in evidence exports: " + relativeName);
  }
  const stat = fs.statSync(candidate);
  if (!stat.isFile()) fail("export must be a regular file: " + relativeName);
  const real = fs.realpathSync(candidate);
  const realRel = path.relative(rootReal, real);
  if (realRel.startsWith(".." + path.sep) || realRel === ".." || path.isAbsolute(realRel)) {
    fail("resolved export path escapes evidence directory: " + relativeName);
  }
  return { path: candidate, stat };
}
function digestFile(root, relativeName) {
  const { path: filePath, stat: before } = resolveEvidenceFile(root, relativeName);
  const bytes = fs.readFileSync(filePath);
  const after = fs.statSync(filePath);
  if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || bytes.length !== after.size) {
    fail("export changed while it was being read: " + relativeName);
  }
  return {
    filename: relativeName,
    size_bytes: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex")
  };
}
export function createExportIntegrityIndex(manifest, evidenceDirectory) {
  const errors = validateCaptureManifest(manifest);
  if (errors.length) fail("capture manifest is not review-ready: " + errors.join("; "));
  const files = declaredFiles(manifest).map(name => digestFile(evidenceDirectory, name));
  return {
    report_format: "pkaajobs-foundation-export-integrity-v1",
    capture_id: manifest.capture_id,
    algorithm: "SHA-256",
    files
  };
}
export function verifyExportIntegrity(manifest, evidenceDirectory, index) {
  if (!index || index.report_format !== "pkaajobs-foundation-export-integrity-v1" ||
      index.algorithm !== "SHA-256" || !Array.isArray(index.files)) {
    fail("valid DEV-092 SHA-256 integrity index is required");
  }
  if (index.capture_id !== manifest?.capture_id) fail("integrity index capture_id does not match capture manifest");
  const actual = createExportIntegrityIndex(manifest, evidenceDirectory);
  if (index.files.length !== actual.files.length) fail("integrity index file count does not match declared exports");
  const expectedByName = new Map();
  for (const item of index.files) {
    if (!item || typeof item.filename !== "string" || expectedByName.has(item.filename) ||
        !Number.isSafeInteger(item.size_bytes) || item.size_bytes < 0 ||
        !/^[0-9a-f]{64}$/.test(item.sha256 || "")) {
      fail("integrity index contains a malformed or duplicate file entry");
    }
    expectedByName.set(item.filename, item);
  }
  for (const item of actual.files) {
    const expected = expectedByName.get(item.filename);
    if (!expected) fail("integrity index is missing declared export: " + item.filename);
    if (expected.size_bytes !== item.size_bytes) fail("export size mismatch: " + item.filename);
    if (expected.sha256 !== item.sha256) fail("export SHA-256 mismatch: " + item.filename);
  }
  return {
    report_format: "pkaajobs-foundation-export-integrity-verification-v1",
    disposition: "ALL_DECLARED_EXPORTS_MATCH",
    capture_id: manifest.capture_id,
    algorithm: "SHA-256",
    file_count: actual.files.length,
    total_size_bytes: actual.files.reduce((sum, item) => sum + item.size_bytes, 0),
    files: actual.files,
    limitations: [
      "A matching digest proves only that current file bytes match the supplied integrity index.",
      "The index itself is not signed or independently trusted; this tool cannot prove who created it or when.",
      "This tool does not prove that files came from the stated Foundation project or that SQL capture was executed.",
      "No database connection, writes, migrations, approval, merge, or deployment is performed."
    ],
    decision: {
      founder_approval: "NOT_RECORDED",
      migration_authorized: false,
      production_write_authorized: false,
      deployment_authorized: false,
      merge_authorized: false
    }
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  try {
    const [mode, manifestPath, evidenceDirectory, indexPath] = process.argv.slice(2);
    if (!["create-index", "verify"].includes(mode) || !manifestPath || !evidenceDirectory || !indexPath) {
      fail("Usage: node tests/dev-092-export-integrity.mjs <create-index|verify> manifest.json evidence-directory integrity-index.json");
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (mode === "create-index") {
      const index = createExportIntegrityIndex(manifest, evidenceDirectory);
      fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n", { flag: "wx" });
      process.stdout.write("Created SHA-256 index for " + index.files.length + " declared exports. Store the index separately from the export package.\n");
    } else {
      const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
      process.stdout.write(JSON.stringify(verifyExportIntegrity(manifest, evidenceDirectory, index), null, 2) + "\n");
    }
  } catch (error) {
    process.stderr.write("DEV-092: " + error.message + "\n");
    process.exitCode = 1;
  }
}
