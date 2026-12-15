import test from "node:test";
import assert from "node:assert/strict";
import { buildReviewReport } from "./dev-090-founder-review.mjs";

function source(sections) {
  return {
    report_format: "pkaajobs-foundation-reconciliation-report-v1",
    generated_at: "2026-12-15T00:00:00.000Z",
    expected_capture_id: "reference-01",
    observed_capture_id: "capture-02",
    safety: { database_connection_performed: false, writes_performed: false, migrations_generated: false },
    sections
  };
}

test("clean complete comparison is not misrepresented as release approval", () => {
  const report = buildReviewReport(source([{
    section: "tables", status: "COMPARED",
    counts: { MATCH: 2, DIFFERENCE: 0, ONLY_EXPECTED: 0, ONLY_OBSERVED: 0 },
    items: [{ identity: "table::jobs", status: "MATCH" }, { identity: "table::companies", status: "MATCH" }]
  }]));
  assert.equal(report.disposition, "NO_METADATA_DIFFERENCES_DETECTED");
  assert.equal(report.decision.founder_approval, "NOT_RECORDED");
  assert.equal(report.decision.deployment_authorized, false);
  assert.equal(report.totals.MATCH, 2);
});

test("any metadata difference requires founder review", () => {
  const report = buildReviewReport(source([{
    section: "policies", status: "COMPARED",
    counts: { MATCH: 0, DIFFERENCE: 1, ONLY_EXPECTED: 1, ONLY_OBSERVED: 1 },
    items: [
      { identity: "policy::jobs_read", status: "DIFFERENCE" },
      { identity: "policy::old_policy", status: "ONLY_EXPECTED" },
      { identity: "policy::new_policy", status: "ONLY_OBSERVED" }
    ]
  }]));
  assert.equal(report.disposition, "FOUNDER_REVIEW_REQUIRED");
  assert.equal(report.sections[0].review_items.length, 3);
});

test("incomplete capture remains explicit and requires review", () => {
  const report = buildReviewReport(source([{
    section: "storage", status: "INSUFFICIENT_EVIDENCE",
    reason: "observed capture failed", items: []
  }]));
  assert.deepEqual(report.incomplete_sections, ["storage"]);
  assert.equal(report.disposition, "FOUNDER_REVIEW_REQUIRED");
});

test("rejects missing safety assertions and inconsistent section counts", () => {
  const unsafe = source([]);
  unsafe.safety.writes_performed = true;
  assert.throws(() => buildReviewReport(unsafe), /safety assertions/);
  const mismatch = source([{
    section: "tables", status: "COMPARED",
    counts: { MATCH: 1, DIFFERENCE: 0, ONLY_EXPECTED: 0, ONLY_OBSERVED: 0 },
    items: []
  }]);
  assert.throws(() => buildReviewReport(mismatch), /counts do not match/);
});

test("rejects unknown report formats and malformed items", () => {
  const wrong = source([]);
  wrong.report_format = "other";
  assert.throws(() => buildReviewReport(wrong), /unsupported/);
  const malformed = source([{
    section: "tables", status: "COMPARED",
    counts: { MATCH: 0, DIFFERENCE: 0, ONLY_EXPECTED: 0, ONLY_OBSERVED: 0 },
    items: [{ identity: "table::jobs", status: "UNKNOWN" }]
  }]);
  assert.throws(() => buildReviewReport(malformed), /invalid comparison item/);
});
