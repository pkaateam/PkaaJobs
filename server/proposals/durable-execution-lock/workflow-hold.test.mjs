import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectHeld, underHold } from "./workflow-hold.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const folder = join(root, ".github/workflows");
const inventory = JSON.parse(readFileSync(new URL("./workflow-inventory.json", import.meta.url), "utf8"));
const workflows = dir => readdirSync(dir).filter(x => /\.ya?ml$/i.test(x)).sort();
const read = (dir, name) => readFileSync(join(dir, name), "utf8");
const gate = "c07-execution-boundary.yml";
const verification = "c07-durable-execution-lock.yml";

test("D07 every isolated product job requires the shared decision before running", () => {
  assert.deepEqual(workflows(folder), [...Object.keys(inventory.isolation), gate, verification].sort());
  let jobs = 0;
  for (const [name, sha] of Object.entries(inventory.isolation)) {
    const held = read(folder, name);
    jobs += inspectHeld(held, sha).length;
    assert.throws(() => inspectHeld(held.replace("== 'released'", "== 'held'"), sha));
    assert.throws(() => inspectHeld(held + "  extra:\n    runs-on: ubuntu-latest\n", sha));
  }
  assert.equal(jobs, 7);
  const ci = read(folder, verification);
  assert.ok(ci.includes("  held-canary:\n    needs: c07-boundary\n    if: needs.c07-boundary.outputs.state == 'released'\n"));
  assert.equal((ci.match(/^    if: needs\.c07-boundary\.outputs\.state == 'held'$/gm) ?? []).length, 2);
  assert.equal((ci.match(/^    runs-on:/gm) ?? []).length, 3);
});

test("D07 execute the checked-in boundary for permitted verification and rejected events", t => {
  const dir = mkdtempSync(join(tmpdir(), "c07-policy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const policy = read(folder, gate);
  assert.ok(policy.includes("default: false"));
  assert.ok(!policy.includes("released"));
  const part = policy.split("        run: |\n");
  assert.equal(part.length, 2);
  const script = part[1].replace(/^          /gm, "");
  const output = join(dir, "output");
  const branch = "isolation/c07-durable-execution-lock";
  const base = {
    PATH: "/usr/bin:/bin", VERIFICATION: "true", GITHUB_OUTPUT: output,
    GITHUB_EVENT_NAME: "push", GITHUB_REPOSITORY: "pkaateam/PkaaJobs",
    GITHUB_RUN_ATTEMPT: "1", GITHUB_REF: "refs/heads/" + branch
  };
  const pr = { ...base, GITHUB_EVENT_NAME: "pull_request", HEAD_REPO: base.GITHUB_REPOSITORY,
    GITHUB_REF: "refs/pull/25/merge", GITHUB_HEAD_REF: branch, PR_NUMBER: "25",
    GITHUB_BASE_REF: "develop/build-006-authentication" };
  function exercise(env, allowed) {
    writeFileSync(output, "");
    const result = spawnSync("bash", ["--noprofile", "--norc", "-s"], {
      input: script, cwd: dir, env, encoding: "utf8", timeout: 5000
    });
    assert.ifError(result.error);
    assert.equal(result.status, allowed ? 0 : 1, result.stderr);
    assert.equal(readFileSync(output, "utf8"), "state=held\n");
  }
  exercise(base, true);
  exercise(pr, true);
  for (const ev of ["push", "pull_request", "schedule", "workflow_dispatch", "workflow_run", "repository_dispatch"]) {
    exercise({ ...base, GITHUB_EVENT_NAME: ev, VERIFICATION: "false" }, false);
  }
  for (const ev of ["schedule", "workflow_dispatch", "repository_dispatch", "pull_request_target"]) {
    exercise({ ...base, GITHUB_EVENT_NAME: ev }, false);
  }
  exercise({ ...base, GITHUB_REF: "refs/heads/main" }, false);
  exercise({ ...base, GITHUB_REPOSITORY: "synthetic/other" }, false);
  exercise({ ...base, GITHUB_RUN_ATTEMPT: "2" }, false);
  exercise({ ...pr, GITHUB_RUN_ATTEMPT: "2" }, false);
  exercise({ ...pr, HEAD_REPO: "synthetic/fork" }, false);
  exercise({ ...pr, PR_NUMBER: "26" }, false);
  exercise({ ...pr, GITHUB_HEAD_REF: "other" }, false);
  exercise({ ...pr, GITHUB_BASE_REF: "main" }, false);
  t.diagnostic("D07 two isolated events allowed for tests only and eighteen event variants denied");
});

test("D07 in-memory rehearsal covers the pinned 22 staging workflow definitions and 34 jobs", () => {
  const snapshot = join(root, ".c07-inspection");
  const head = execFileSync("git", ["-C", snapshot, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(head, inventory.observedStaging);
  const dir = join(snapshot, ".github/workflows");
  assert.deepEqual(workflows(dir), Object.keys(inventory.staging).sort());
  let jobs = 0;
  for (const [name, sha] of Object.entries(inventory.staging)) {
    const input = read(dir, name);
    const held = underHold(input, sha);
    assert.deepEqual(inspectHeld(held.source, sha), held.ids);
    assert.throws(() => underHold(input + "# source drift\n", sha), /drift/);
    jobs += held.ids.length;
  }
  assert.equal(workflows(dir).length, 22);
  assert.equal(jobs, 34);
});
