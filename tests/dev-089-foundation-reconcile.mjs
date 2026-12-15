#!/usr/bin/env node
/**
 * DEV-089: compare normalized, redacted Foundation metadata snapshots.
 * Read-only local analysis only. Never connects to a database or applies changes.
 */
import fs from "node:fs";

const STATUSES = new Set(["complete", "failed", "not_captured"]);
const SECRET_KEY = /(password|secret|token|service.?role|api.?key|authorization|connection.?string)/i;

function fail(message) {
  const error = new Error(message);
  error.name = "ValidationError";
  throw error;
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}

function canonical(value) {
  return JSON.stringify(stable(value));
}

function validateSnapshot(snapshot, label) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) fail(label + ": snapshot must be an object");
  if (snapshot.format !== "pkaajobs-foundation-metadata-v1") fail(label + ": unsupported format");
  if (!snapshot.capture || typeof snapshot.capture !== "object") fail(label + ": capture metadata is required");
  if (snapshot.capture.read_only !== true) fail(label + ": read_only must be true");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(snapshot.capture.captured_at || "")) fail(label + ": captured_at must be a UTC timestamp");
  if (!snapshot.sections || typeof snapshot.sections !== "object" || Array.isArray(snapshot.sections)) fail(label + ": sections must be an object");
  for (const [section, entry] of Object.entries(snapshot.sections)) {
    if (!entry || typeof entry !== "object" || !STATUSES.has(entry.status)) fail(label + ": invalid status for section " + section);
    if (entry.status === "complete" && !Array.isArray(entry.items)) fail(label + ": complete section " + section + " requires items array");
    if (entry.status !== "complete" && entry.items !== undefined && !Array.isArray(entry.items)) fail(label + ": items must be an array when supplied");
    for (const item of entry.items || []) {
      if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.kind !== "string" || typeof item.name !== "string") fail(label + ": each item needs string kind and name");
      if (containsSecretKey(item)) fail(label + ": secret-like field name found in " + section + "/" + item.name);
    }
  }
}

function containsSecretKey(value) {
  if (Array.isArray(value)) return value.some(containsSecretKey);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, child]) => SECRET_KEY.test(key) || containsSecretKey(child));
}

function identity(item) {
  return item.kind + "::" + item.name;
}

export function reconcile(expected, observed) {
  validateSnapshot(expected, "expected");
  validateSnapshot(observed, "observed");
  const sectionNames = [...new Set([...Object.keys(expected.sections), ...Object.keys(observed.sections)])].sort();
  const results = [];

  for (const section of sectionNames) {
    const left = expected.sections[section];
    const right = observed.sections[section];
    if (!left || !right || left.status !== "complete" || right.status !== "complete") {
      results.push({
        section,
        status: "INSUFFICIENT_EVIDENCE",
        reason: !left ? "expected section not supplied" :
          !right ? "observed section not supplied" :
          "section capture incomplete (expected=" + left.status + ", observed=" + right.status + ")",
        items: []
      });
      continue;
    }
    const a = new Map(left.items.map((item) => [identity(item), item]));
    const b = new Map(right.items.map((item) => [identity(item), item]));
    const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
    const items = keys.map((key) => {
      if (!a.has(key)) return { identity: key, status: "ONLY_OBSERVED" };
      if (!b.has(key)) return { identity: key, status: "ONLY_EXPECTED" };
      return { identity: key, status: canonical(a.get(key)) === canonical(b.get(key)) ? "MATCH" : "DIFFERENCE" };
    });
    const counts = Object.fromEntries(["MATCH", "DIFFERENCE", "ONLY_EXPECTED", "ONLY_OBSERVED"].map((status) => [status, items.filter((item) => item.status === status).length]));
    results.push({ section, status: "COMPARED", counts, items });
  }

  return {
    report_format: "pkaajobs-foundation-reconciliation-report-v1",
    generated_at: new Date().toISOString(),
    expected_capture_id: expected.capture.capture_id || null,
    observed_capture_id: observed.capture.capture_id || null,
    safety: {
      database_connection_performed: false,
      writes_performed: false,
      migrations_generated: false,
      interpretation: "Metadata comparison only. Differences require human review; absence is reported only when both section captures are marked complete."
    },
    sections: results
  };
}

function main(argv) {
  if (argv.length !== 2) fail("Usage: node tests/dev-089-foundation-reconcile.mjs expected.json observed.json");
  const expected = JSON.parse(fs.readFileSync(argv[0], "utf8"));
  const observed = JSON.parse(fs.readFileSync(argv[1], "utf8"));
  process.stdout.write(JSON.stringify(reconcile(expected, observed), null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write("DEV-089: " + error.message + "\n"); process.exitCode = 1; }
}
