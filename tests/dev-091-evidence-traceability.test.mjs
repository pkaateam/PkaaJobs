import test from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "./dev-089-foundation-reconcile.mjs";
import { buildReviewReport } from "./dev-090-founder-review.mjs";
import { buildTraceabilityReport } from "./dev-091-evidence-traceability.mjs";

const sha = "a".repeat(40);
function fixture() {
  const manifest = {
    capture_id: "DEV-088-FND-20261215-01", environment: "preview",
    project_reference: "non-secret-project-ref", operator_role: "readonly",
    core_capture_file_revision: sha, redaction_reviewer: "reviewer",
    raw_export_location: "restricted://capture-01",
    capture_date_time_utc: "2026-12-15T08:00:00Z", core_transaction_read_only: "yes",
    core_result_files: ["core.csv"], storage_preflight: "one_or_both_absent",
    storage_capture_run: false, storage_result_files: [],
    redaction_review_date: "2026-12-15", errors_or_omissions: []
  };
  const expected = { format: "pkaajobs-foundation-metadata-v1", capture: { capture_id: "reference-01", captured_at: "2026-12-01T08:00:00Z", read_only: true }, sections: { tables: { status: "complete", items: [{ kind: "table", name: "jobs", rls: true }] } } };
  const observed = { format: "pkaajobs-foundation-metadata-v1", capture: { capture_id: manifest.capture_id, captured_at: manifest.capture_date_time_utc, read_only: true, core_capture_file_revision: sha, project_reference: manifest.project_reference, environment: manifest.environment }, sections: { tables: { status: "complete", items: [{ kind: "table", name: "jobs", rls: true }] } } };
  const reconciliation = reconcile(expected, observed);
  const founderReview = buildReviewReport(reconciliation);
  return { manifest, expected, observed, reconciliation, founderReview };
}

test("correlates manifest, snapshots, DEV-089 and DEV-090 without granting approval", () => {
  const report = buildTraceabilityReport(fixture());
  assert.equal(report.disposition, "IDENTIFIERS_AND_REPORTS_CORRELATED");
  assert.equal(report.capture.capture_id, "DEV-088-FND-20261215-01");
  assert.equal(report.decision.founder_approval, "NOT_RECORDED");
  assert.equal(report.decision.deployment_authorized, false);
});

test("rejects capture ID, timestamp, revision, project and environment mismatches", () => {
  for (const mutate of [
    (x) => { x.observed.capture.capture_id = "other"; },
    (x) => { x.observed.capture.captured_at = "2026-12-15T08:00:01Z"; },
    (x) => { x.observed.capture.core_capture_file_revision = "b".repeat(40); },
    (x) => { x.observed.capture.project_reference = "different"; },
    (x) => { x.observed.capture.environment = "production"; }
  ]) {
    const x = fixture(); mutate(x);
    assert.throws(() => buildTraceabilityReport(x), /does not match/);
  }
});

test("rejects stale or altered DEV-089 and DEV-090 report linkage", () => {
  const a = fixture(); a.reconciliation.observed_capture_id = "stale";
  assert.throws(() => buildTraceabilityReport(a), /capture IDs/);
  const b = fixture(); b.founderReview.totals.MATCH = 99;
  assert.throws(() => buildTraceabilityReport(b), /does not match/);
});

test("rejects non-read-only, incomplete, or approval-bearing evidence", () => {
  const a = fixture(); a.observed.capture.read_only = false;
  assert.throws(() => buildTraceabilityReport(a), /read_only/);
  const b = fixture(); b.manifest.errors_or_omissions = ["missing policy export"];
  assert.throws(() => buildTraceabilityReport(b), /not review-ready/);
  const c = fixture(); c.founderReview.decision.deployment_authorized = true;
  assert.throws(() => buildTraceabilityReport(c), /unapproved decision gates/);
});
