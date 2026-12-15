#!/usr/bin/env node
/**
 * DEV-090: turn a DEV-089 reconciliation JSON report into a founder-review summary.
 * Offline report formatting only. It cannot approve, authorize, or apply changes.
 */
import fs from "node:fs";

const ITEM_STATES = new Set(["MATCH", "DIFFERENCE", "ONLY_EXPECTED", "ONLY_OBSERVED"]);
function reject(message) { throw new Error(message); }

export function buildReviewReport(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) reject("reconciliation report must be an object");
  if (input.report_format !== "pkaajobs-foundation-reconciliation-report-v1") reject("unsupported reconciliation report format");
  if (!input.safety || input.safety.database_connection_performed !== false ||
      input.safety.writes_performed !== false || input.safety.migrations_generated !== false) {
    reject("report safety assertions must explicitly confirm no connection, writes, or migrations");
  }
  if (!Array.isArray(input.sections)) reject("sections must be an array");

  const sections = input.sections.map((section) => {
    if (!section || typeof section.section !== "string" || !section.section ||
        !["COMPARED", "INSUFFICIENT_EVIDENCE"].includes(section.status)) reject("invalid section record");
    if (section.status === "INSUFFICIENT_EVIDENCE") {
      if (!Array.isArray(section.items)) reject("insufficient-evidence section items must be an array");
      return { name: section.section, status: section.status, reason: String(section.reason || "Evidence incomplete"), counts: null, review_items: [] };
    }
    if (!Array.isArray(section.items) || !section.counts || typeof section.counts !== "object") reject("compared section requires items and counts");
    const actual = Object.fromEntries([...ITEM_STATES].map((state) => [state, 0]));
    for (const item of section.items) {
      if (!item || !ITEM_STATES.has(item.status) || typeof item.identity !== "string") reject("invalid comparison item");
      actual[item.status] += 1;
    }
    for (const state of ITEM_STATES) {
      if (section.counts[state] !== actual[state]) reject("section counts do not match item details");
    }
    return {
      name: section.section,
      status: section.status,
      counts: actual,
      review_items: section.items.filter((item) => item.status !== "MATCH").map((item) => ({ identity: item.identity, status: item.status }))
    };
  });

  const totals = Object.fromEntries([...ITEM_STATES].map((state) => [state, 0]));
  for (const section of sections) if (section.counts) {
    for (const state of ITEM_STATES) totals[state] += section.counts[state];
  }
  const incomplete = sections.filter((section) => section.status === "INSUFFICIENT_EVIDENCE").map((section) => section.name);
  const differences = totals.DIFFERENCE + totals.ONLY_EXPECTED + totals.ONLY_OBSERVED;
  const disposition = incomplete.length || differences ? "FOUNDER_REVIEW_REQUIRED" : "NO_METADATA_DIFFERENCES_DETECTED";
  return {
    report_format: "pkaajobs-foundation-founder-review-v1",
    generated_at: new Date().toISOString(),
    disposition,
    captures: {
      expected_capture_id: input.expected_capture_id || null,
      observed_capture_id: input.observed_capture_id || null
    },
    totals,
    incomplete_sections: incomplete,
    sections,
    decision: {
      founder_approval: "NOT_RECORDED",
      migration_authorized: false,
      production_write_authorized: false,
      deployment_authorized: false,
      merge_authorized: false,
      note: "This is an evidence summary only. A clean metadata comparison is not production acceptance or release approval."
    },
    safety: {
      source_report_asserted_no_database_connection: true,
      source_report_asserted_no_writes: true,
      source_report_asserted_no_migrations: true,
      this_tool_performed_database_connection: false,
      this_tool_performed_writes: false,
      this_tool_generated_migrations: false
    }
  };
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) reject("Usage: node tests/dev-090-founder-review.mjs reconciliation-report.json");
    const input = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
    process.stdout.write(JSON.stringify(buildReviewReport(input), null, 2) + "\n");
  } catch (error) {
    process.stderr.write("DEV-090: " + error.message + "\n");
    process.exitCode = 1;
  }
}
