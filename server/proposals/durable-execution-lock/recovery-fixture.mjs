// C07-D06. Only a fresh PostgreSQL 16 container owned by this test is
// interrupted. Never reuse the service container or a supplied database URL.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const execute = promisify(execFile);
const branch = "isolation/c07-durable-execution-lock";

function isolatedJob() {
  const env = process.env;
  assert.equal(env.GITHUB_ACTIONS, "true");
  assert.equal(env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.equal(env.GITHUB_REPOSITORY?.toLowerCase(), "pkaateam/pkaajobs");
  assert.equal(env.GITHUB_JOB, "postgres-qualification");
  assert.ok((env.GITHUB_EVENT_NAME === "push" && env.GITHUB_REF === "refs/heads/" + branch) ||
            (env.GITHUB_EVENT_NAME === "pull_request" && env.GITHUB_HEAD_REF === branch));
}

export async function until(predicate, description, timeout = 10000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    if (await predicate()) return;
    await delay(50);
  }
  throw new Error("Timed out waiting for " + description);
}

export async function withRecoveryServer(t, test) {
  isolatedJob();
  const owner = randomUUID();
  const password = randomUUID();
  const docker = async (...args) => {
    const { stdout, stderr } = await execute("/usr/bin/docker",
      ["--host", "unix:///var/run/docker.sock", ...args],
      { timeout: 30000, env: { PATH: "/usr/bin:/bin", POSTGRES_PASSWORD: password } });
    return (args[0] === "logs" ? stdout + stderr : stdout).trim();
  };
  // Reuse only the locally cached service image, with no host mounts.
  const image = await docker("image", "inspect", "--format", "{{.Id}}", "postgres:16");
  assert.match(image, /^sha256:[0-9a-f]{64}$/);
  const id = await docker("create", "--pull=never", "--label", "c07.d06=" + owner,
    "--publish", "127.0.0.1::5432", "--env", "POSTGRES_PASSWORD",
    "--env", "POSTGRES_USER=c07_test", "--env", "POSTGRES_DB=c07_isolated_test", image);
  assert.match(id, /^[0-9a-f]{64}$/);
  async function verifyOwner() {
    const proof = await docker("inspect", "--format", '{{.Id}} {{index .Config.Labels "c07.d06"}}', id);
    assert.equal(proof, id + " " + owner);
  }
  let config;
  let identity;
  let crashes = 0;
  async function start() {
    await verifyOwner();
    await docker("start", id);
    const address = await docker("port", id, "5432/tcp");
    assert.match(address, /^127\.0\.0\.1:[0-9]+$/);
    const port = Number(address.split(":")[1]);
    assert.ok(port > 1024 && port < 65536 && port !== 5432);
    config = { host: "127.0.0.1", port, user: "c07_test", password,
      database: "c07_isolated_test", ssl: false, connectionTimeoutMillis: 2000,
      query_timeout: 15000, application_name: "c07-recovery" };
    let status;
    await until(async () => {
      const probe = new pg.Client(config);
      probe.on("error", () => {});
      try {
        await probe.connect();
        const result = await probe.query(`SELECT system_identifier::text AS cluster_id,
          pg_postmaster_start_time()::text AS boot, current_setting('server_version_num') AS version,
          current_setting('fsync') AS fsync, current_setting('synchronous_commit') AS sync,
          current_setting('full_page_writes') AS full_pages FROM pg_control_system()`);
        status = result.rows[0];
        return true;
      } catch (error) {
        if (error.code && !["57P03", "ECONNREFUSED", "ECONNRESET", "EPIPE"].includes(error.code)) throw error;
        return false;
      } finally { await probe.end().catch(() => {}); }
    }, "the private PostgreSQL process", 30000);
    assert.equal(Math.trunc(Number(status.version) / 10000), 16);
    assert.deepEqual([status.fsync, status.sync, status.full_pages], ["on", "on", "on"]);
    if (identity) {
      assert.equal(status.cluster_id, identity.cluster_id);
      assert.notEqual(status.boot, identity.boot);
      const log = await docker("logs", id);
      assert.ok((log.match(/automatic recovery in progress/g) ?? []).length >= crashes);
      t.diagnostic(`D06 restart ${crashes} confirmed on the same cluster with WAL recovery`);
    }
    identity = status;
  }
  async function crash() {
    await verifyOwner();
    await docker("kill", "--signal=KILL", id);
    assert.equal(await docker("inspect", "--format", "{{.State.ExitCode}}", id), "137");
    crashes++;
  }
  try {
    await start();
    await test({ crash, restart: start, config: () => ({ ...config }) });
    assert.equal(crashes, 2);
  } finally {
    await verifyOwner();
    await docker("rm", "--force", "--volumes", id);
    t.diagnostic("D06 private container and anonymous volume removed");
  }
}
