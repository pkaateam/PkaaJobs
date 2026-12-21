// Offline compiler for the exact reviewed workflow blobs. No Git writes,
// network requests, job execution or staging activation. Reject format drift.
import { execFileSync } from "node:child_process";

const caller = `  c07-boundary:
    permissions: {}
    uses: ./.github/workflows/c07-execution-boundary.yml

`;
const requireHold = `    needs: c07-boundary
    if: needs.c07-boundary.outputs.state == 'released'`;

function checkBlob(source, expected) {
  const actual = execFileSync("git", ["hash-object", "--stdin"], { input: source, encoding: "utf8" }).trim();
  if (actual !== expected) throw new Error("Workflow source drift");
}

export function underHold(source, expected) {
  checkBlob(source, expected);
  if (source.includes("c07-boundary") || source.split("\njobs:\n").length !== 2) {
    throw new Error("Unexpected workflow structure");
  }
  const [prefix, jobs] = source.split("\njobs:\n");
  const ids = [];
  const guarded = jobs.replace(/^  ([\w-]+):\n(?:    if: ([^\n]+)\n)?(?=    runs-on: )/gm,
    (_, name, prior) => {
      ids.push(name);
      return `  ${name}:\n${requireHold}${prior ? " && (" + prior + ")" : ""}\n`;
    });
  if (!ids.length || ids.length !== (jobs.match(/^  \S/gm) ?? []).length ||
      ids.length !== (jobs.match(/^    runs-on: /gm) ?? []).length ||
      /^(?:    needs:|    uses:)/m.test(jobs)) throw new Error("Uncovered job or dependency");
  return { source: prefix + "\njobs:\n" + caller + guarded, ids };
}

export function inspectHeld(source, expected) {
  if (!source.includes("\njobs:\n" + caller)) throw new Error("Missing hold workflow");
  const original = source.replace("\njobs:\n" + caller, "\njobs:\n").replace(
    /^    needs: c07-boundary\n    if: needs\.c07-boundary\.outputs\.state == 'released'(?: && \((.*)\))?\n/gm,
    (_, prior) => prior ? "    if: " + prior + "\n" : "");
  const result = underHold(original, expected);
  if (result.source !== source) throw new Error("Incomplete hold coverage");
  return result.ids;
}
