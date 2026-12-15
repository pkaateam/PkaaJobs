#!/usr/bin/env node
/**
 * DEV-091: correlate a completed capture manifest with offline metadata and review reports.
 * This validates supplied assertions and identifiers; it cannot authenticate or prove capture execution.
 */
import fs from "node:fs";
import { validateCaptureManifest } from "./dev-088-capture-manifest.mjs";
import { reconcile } from "./dev-089-foundation-reconcile.mjs";
import { buildReviewReport } from "./dev-090-founder-review.mjs";

function reject(message) { throw new Error(message); }
function sameInstant(a, b) {
  return typeof a === "string" && typeof b === "string" &&
    Number.isFinite(Date.parse(a)) && Number.isFinite(Date.parse(b)) &&
    Date.parse(a) === Date.parse(b);
}

export function buildTraceabilityReport({ manifest, expected, observed, reconciliation, founderReview }) {
  const manifestErrors = validateCaptureManifest(manifest);
  if (manifestErrors.length) reject("capture manifest is not review-ready: " + manifestErrors.join("; "));
  if (!expected || !observed || !expected.capture || !observed.capture) reject("expected and observed snapshot capture metadata are required");
  if (observed.capture.read_only !== true) reject("observed snapshot must assert read_only=true");
  if (observed.capture.capture_id !== manifest.capture_id) reject("observed snapshot capture_id does not match manifest capture_id");
  if (!sameInstant(observed.capture.captured_at, manifest.capture_date_time_utc)) reject("observed snapshot captured_at does not match manifest capture_date_time_utc");
  if (observed.capture.core_capture_file_revision !== undefined &&
      observed.capture.core_capture_file_revision !== manifest.core_capture_file_revision) {
    reject("observed snapshot core_capture_file_revision does not match manifest");
  }
  if (observed.capture.project_reference !== undefined &&
      observed.capture.project_reference !== manifest.project_reference) reject("observed snapshot project_reference does not match manifest");
  if (observed.capture.environment !== undefined &&
      observed.capture.environment !== manifest.environment) reject("observed snapshot environment does not match manifest");

  const recomputed = reconcile(expected, observed);
  if (!reconciliation || reconciliation.report_format !== "pkaajobs-foundation-reconciliation-report-v1") reject("DEV-089 reconciliation report is required");
  if (reconciliation.expected_capture_id !== (expected.capture.capture_id || null) ||
      reconciliation.observed_capture_id !== (observed.capture.capture_id || null)) reject("DEV-089 report capture IDs do not match supplied snapshots");
  if (!reconciliation.safety || reconciliation.safety.database_connection_performed !== false ||
      reconciliation.safety.writes_performed !== false || reconciliation.safety.migrations_generated !== false) {
    reject("DEV-089 report must assert no database connection, writes, or migrations");
  }
  if (JSON.stringify(reconciliation.sections) !== JSON.stringify(recomputed.sections)) {
    reject("DEV-089 report section results do not match a fresh offline reconciliation");
  }
  const review = buildReviewReport(reconciliation);
  if (!founderReview || founderReview.report_format !== "pkaajobs-foundation-founder-review-v1") reject("DEV-090 founder-review report is required");
  if (founderReview.captures?.expected_capture_id !== review.captures.expected_capture_id ||
      founderReview.captures?.observed_capture_id !== review.captures.observed_capture_id) {
    reject("DEV-090 report capture IDs do not match DEV-089 report");
  }
  if (founderReview.disposition !== review.disposition ||
      JSON.stringify(founderReview.totals) !== JSON.stringify(review.totals) ||
      JSON.stringify(founderReview.incomplete_sections) !== JSON.stringify(review.incomplete_sections)) {
    reject("DEV-090 summary does not match a fresh offline founder-review calculation");
  }
  if (!founderReview.decision || founderReview.decision.founder_approval !== "NOT_RECORDED" ||
      founderReview.decision.migration_authorized !== false ||
      founderReview.decision.production_write_authorized !== false ||
      founderReview.decision.deployment_authorized !== false ||
      founderReview.decision.merge_authorized !== false) {
    reject("DEV-090 report must preserve all unapproved decision gates");
  }

  return {
    report_format: "pkaajobs-foundation-evidence-traceability-v1",
    disposition: "IDENTIFIERS_AND_REPORTS_CORRELATED",
    capture: {
      capture_id: manifest.capture_id,
      environment: manifest.environment,
      project_reference_present: true,
      captured_at_utc: manifest.capture_date_time_utc,
      core_capture_file_revision: manifest.core_capture_file_revision,
      operator_role_recorded: true,
      read_only_manifest_assertion: manifest.core_transaction_read_only === "yes",
      observed_snapshot_read_only_assertion: observed.capture.read_only === true
    },
    linked_reports: {
      observed_snapshot_capture_id: observed.capture.capture_id,
      reconciliation_expected_capture_id: reconciliation.expected_capture_id,
      reconciliation_observed_capture_id: reconciliation.observed_capture_id,
      founder_review_expected_capture_id: founderReview.captures.expected_capture_id,
      founder_review_observed_capture_id: founderReview.captures.observed_capture_id
    },
    reconciliation_disposition: review.disposition,
    limitations: [
      "Correlation checks validate supplied file contents and cross-file identifiers only.",
      "The manifest and snapshot are operator-supplied assertions; this tool does not authenticate the operator or project.",
      "This tool cannot prove SQL execution, completeness or authenticity of exported result files, or hosted Foundation behavior.",
      "No database connection, writes, migrations, approval, merge, deployment, or production authorization is performed."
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

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  try {
    if (process.argv.length !== 7) reject("Usage: node tests/dev-091-evidence-traceability.mjs manifest.json expected.json observed.json reconciliation.json founder-review.json");
    const [manifest, expected, observed, reconciliation, founderReview] = process.argv.slice(2).map((path) => JSON.parse(fs.readFileSync(path, "utf8")));
    process.stdout.write(JSON.stringify(buildTraceabilityReport({ manifest, expected, observed, reconciliation, founderReview }), null, 2) + "\n");
  } catch (error) {
    process.stderr.write("DEV-091: " + error.message + "\n");
    process.exitCode = 1;
  }
}
