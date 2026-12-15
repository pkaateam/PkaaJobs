import test from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "./dev-089-foundation-reconcile.mjs";

const snapshot = (capture_id, sections) => ({
  format: "pkaajobs-foundation-metadata-v1",
  capture: { capture_id, captured_at: "2026-12-15T08:00:00Z", read_only: true },
  sections
});

test("reports exact matches independent of object key order", () => {
  const a = snapshot("a", { tables: { status: "complete", items: [{ kind: "table", name: "jobs", columns: ["id", "status"] }] } });
  const b = snapshot("b", { tables: { status: "complete", items: [{ name: "jobs", columns: ["id", "status"], kind: "table" }] } });
  const report = reconcile(a, b);
  assert.equal(report.sections[0].items[0].status, "MATCH");
  assert.equal(report.safety.writes_performed, false);
});

test("classifies differences and one-sided objects only with complete captures", () => {
  const a = snapshot("a", { tables: { status: "complete", items: [{ kind: "table", name: "jobs", rls: true }, { kind: "table", name: "companies" }] } });
  const b = snapshot("b", { tables: { status: "complete", items: [{ kind: "table", name: "jobs", rls: false }, { kind: "table", name: "profiles" }] } });
  const items = reconcile(a, b).sections[0].items;
  assert.deepEqual(items.map((item) => item.status), ["ONLY_EXPECTED", "DIFFERENCE", "ONLY_OBSERVED"]);
});

test("does not infer absence from failed or omitted sections", () => {
  const a = snapshot("a", { policies: { status: "complete", items: [{ kind: "policy", name: "jobs_select" }] } });
  const b = snapshot("b", { policies: { status: "failed" } });
  const report = reconcile(a, b);
  assert.equal(report.sections[0].status, "INSUFFICIENT_EVIDENCE");
  assert.match(report.sections[0].reason, /incomplete/);
});

test("does not infer absence when a section is missing from either capture", () => {
  const a = snapshot("a", { tables: { status: "complete", items: [] } });
  const b = snapshot("b", {});
  assert.equal(reconcile(a, b).sections[0].status, "INSUFFICIENT_EVIDENCE");
});

test("rejects non-read-only snapshots and credential-like fields", () => {
  const unsafe = snapshot("a", { functions: { status: "complete", items: [{ kind: "function", name: "rpc", api_key: "redact" }] } });
  assert.throws(() => reconcile(unsafe, snapshot("b", {})), /secret-like field/);
  const writable = snapshot("a", {});
  writable.capture.read_only = false;
  assert.throws(() => reconcile(writable, snapshot("b", {})), /read_only must be true/);
});

test("rejects unsupported formats and malformed section status", () => {
  const wrong = snapshot("a", {});
  wrong.format = "other";
  assert.throws(() => reconcile(wrong, snapshot("b", {})), /unsupported format/);
  const malformed = snapshot("a", { tables: { status: "unknown" } });
  assert.throws(() => reconcile(malformed, snapshot("b", {})), /invalid status/);
});
