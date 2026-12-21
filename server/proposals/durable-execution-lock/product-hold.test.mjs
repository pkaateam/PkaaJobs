import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heldEndpoint, holdReason } from "./product-hold.mjs";

test("D07 Git receive and direct reference transactions deny real local mutations", t => {
  const root = mkdtempSync(join(tmpdir(), "c07-bare-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
    GIT_AUTHOR_NAME: "C07", GIT_COMMITTER_NAME: "C07",
    GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_EMAIL: "test@example.invalid"
  };
  function run(args, blocked = false) {
    const result = spawnSync("git", args, { cwd: root, env, encoding: "utf8", timeout: 15000 });
    assert.ifError(result.error);
    if (blocked) {
      assert.notEqual(result.status, 0);
      assert.ok(result.stderr.includes(holdReason), result.stderr);
    } else {
      assert.equal(result.status, 0, result.stderr);
    }
    return result.stdout.trim();
  }
  run(["init", "-q", "-b", "fixture"]);
  run(["commit", "--allow-empty", "-qm", "seed"]);
  const bare = join(root, "held.git");
  run(["clone", "--bare", "-q", ".", bare]);
  const refs = () => run(["--git-dir", bare, "show-ref"]);
  const initial = refs();
  assert.match(initial, /refs\/heads\/fixture/);
  run(["commit", "--allow-empty", "-qm", "candidate"]);
  // Put the object in the receiving database before installing the hold.
  // A failed update-ref must come from the hook, not a missing object.
  const candidate = run(["rev-parse", "HEAD"]);
  run(["push", "-q", bare, "HEAD:refs/heads/seed"]);
  const original = refs();
  const url = new URL("./product-hold.mjs", import.meta.url);
  const source = `#!/usr/bin/env node\nimport(${JSON.stringify(url.href)}).then(m => m.holdGitUpdate(process.argv[2]));\n`;
  for (const hook of ["pre-receive", "reference-transaction"]) {
    writeFileSync(join(bare, "hooks", hook), source, { mode: 0o700, flag: "wx" });
  }
  for (const args of [
    ["push", bare, "HEAD:refs/heads/fixture"],
    ["push", bare, ":refs/heads/seed"],
    ["push", "--atomic", bare, "HEAD:refs/heads/other", "HEAD:refs/tags/d07"],
    ["--git-dir", bare, "update-ref", "refs/heads/fixture", candidate],
    ["--git-dir", bare, "update-ref", "-d", "refs/heads/seed"]
  ]) {
    run(args, true);
    assert.equal(refs(), original);
  }
  t.diagnostic("D07 five Git mutations denied, all original refs unchanged");
});

test("D07 loopback HTTP refuses writes, dispatch, scheduled work and reruns", async t => {
  const server = createServer(heldEndpoint);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/repos/synthetic/PkaaJobs/`;
  for (const [method, path] of [
    ["POST", "git/refs"], ["PATCH", "git/refs/heads/fixture"],
    ["DELETE", "git/refs/heads/fixture"], ["PUT", "contents/sample"],
    ["POST", "dispatches"], ["POST", "actions/workflows/fixture/dispatches"],
    ["POST", "actions/runs/1/rerun"], ["POST", "actions/runs/1/rerun-failed-jobs"],
    ["POST", "actions/jobs/1/rerun"], ["POST", "scheduled"], ["POST", "unknown"]
  ]) {
    const response = await fetch(base + path, {
      method, redirect: "error", signal: AbortSignal.timeout(3000),
      headers: { "X-C07-Approval": "synthetic-claim" },
      body: JSON.stringify({ release: true, fencingToken: 42 })
    });
    assert.equal(response.status, 423, path);
    assert.deepEqual(await response.json(), { allowed: false, reason: "C07_PRODUCT_EXECUTION_HELD" });
  }
  t.diagnostic("D07 eleven loopback requests denied without a forwarding route");
});
