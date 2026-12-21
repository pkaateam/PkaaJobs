// D10 privilege-tamper exercise, invoked only INSIDE the owned D06 container.
// The anchor and signing key never enter PostgreSQL. No production key or
// external storage is configured. Every tamper target is synthetic.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { captureEvidence, sealEvidence, verifyEvidence } from "./evidence-checkpoint.mjs";

export async function qualifyCheckpoint(t, server, owner, append) {
  const config = server.config();
  assert.equal(config.host, "127.0.0.1");
  assert.ok(config.port > 1024 && config.port !== 5432);
  assert.equal(config.user, "c07_test");
  assert.equal(config.database, "c07_isolated_test");
  const role = "c07_checkpoint_" + randomUUID().replaceAll("-", "");
  const password = randomUUID().replaceAll("-", "");
  assert.match(role, /^c07_checkpoint_[a-f0-9]{32}$/);
  assert.match(password, /^[a-f0-9]{32}$/);
  const dir = await mkdtemp(join(tmpdir(), "c07-independent-anchor-"));
  const file = join(dir, "checkpoint.json");
  const namespace = "synthetic/d10-recovery";
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  let created = false;
  let reader;
  try {
    await owner.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`);
    created = true;
    await owner.query(`GRANT USAGE ON SCHEMA c07_proposal TO ${role}`);
    await owner.query(`GRANT SELECT ON c07_proposal.observed_events, c07_proposal.observed_receipts TO ${role}`);
    reader = new pg.Client({ ...config, user: role, password });
    await reader.connect();
    assert.equal((await reader.query("SELECT current_user AS role")).rows[0].role, role);
    const before = await captureEvidence(reader);
    assert.ok(before.events.length > 0 && before.receipts.length > 0);
    const sealed = sealEvidence(before, namespace, privateKey);
    // Save and fsync the signed anchor outside the audited PostgreSQL cluster.
    // A new read of the file and a separately trusted public key verify it.
    const handle = await open(file, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(sealed));
      await handle.sync();
    } finally { await handle.close(); }
    const anchor = JSON.parse(await readFile(file, "utf8"));
    assert.equal(verifyEvidence(anchor, before, namespace, publicKey), true);
    assert.equal(verifyEvidence({ ...anchor, events: anchor.events + 1 }, before, namespace, publicKey), false);
    assert.equal(verifyEvidence(anchor, before, "synthetic/wrong", publicKey), false);
    assert.equal(verifyEvidence(anchor, before, namespace, generateKeyPairSync("ed25519").publicKey), false);

    await append();
    const appended = await captureEvidence(reader);
    assert.ok(appended.events.length > before.events.length && appended.receipts.length > before.receipts.length);
    assert.equal(verifyEvidence(anchor, appended, namespace, publicKey), true);

    // Attack the already-sealed prefix as the privileged owner of this
    // disposable cluster, not the restricted reader. Roll back on failure.
    // Re-enable each guard inside the same transaction. The final deletion
    // intentionally leaves corrupted synthetic evidence for container teardown.
    const receipt = before.receipts[0];
    const expectDetection = async () => {
      // A database connection/query failure is not evidence of tampering.
      // Require a successfully captured post-mutation snapshot and explicit
      // digest/signature verification failure against the retained anchor.
      const changed = await captureEvidence(reader);
      assert.equal(verifyEvidence(anchor, changed, namespace, publicKey), false);
      assert.deepEqual(JSON.parse(await readFile(file, "utf8")), anchor);
    };
    async function rewrite(table, trigger, sql, args) {
      await owner.query("BEGIN");
      try {
        await owner.query(`ALTER TABLE c07_proposal.${table} DISABLE TRIGGER ${trigger}`);
        const changed = await owner.query(sql, args);
        assert.equal(changed.rowCount, 1);
        await owner.query(`ALTER TABLE c07_proposal.${table} ENABLE TRIGGER ${trigger}`);
        await owner.query("COMMIT");
      } catch (error) {
        await owner.query("ROLLBACK").catch(() => {});
        throw error;
      }
    }
    const eventId = receipt[0];
    const original = (await owner.query("SELECT actor_id FROM c07_proposal.writer_events WHERE event_id=$1", [eventId])).rows[0].actor_id;
    await rewrite("writer_events", "c07_events_append_only",
      "UPDATE c07_proposal.writer_events SET actor_id='synthetic-privileged-tamper' WHERE event_id=$1", [eventId]);
    await expectDetection();
    await rewrite("writer_events", "c07_events_append_only",
      "UPDATE c07_proposal.writer_events SET actor_id=$2 WHERE event_id=$1", [eventId, original]);
    assert.equal(verifyEvidence(anchor, await captureEvidence(reader), namespace, publicKey), true);

    const requestId = receipt[1];
    const stamp = (await owner.query("SELECT recorded_at::text AS stamp FROM c07_proposal.synthetic_effects WHERE request_id=$1", [requestId])).rows[0].stamp;
    await rewrite("synthetic_effects", "c07_markers_append_only",
      "UPDATE c07_proposal.synthetic_effects SET recorded_at=recorded_at + interval '1 microsecond' WHERE request_id=$1", [requestId]);
    await expectDetection();
    await rewrite("synthetic_effects", "c07_markers_append_only",
      "UPDATE c07_proposal.synthetic_effects SET recorded_at=$2::timestamptz WHERE request_id=$1", [requestId, stamp]);
    assert.equal(verifyEvidence(anchor, await captureEvidence(reader), namespace, publicKey), true);

    await rewrite("writer_events", "c07_events_append_only",
      "DELETE FROM c07_proposal.writer_events WHERE event_id=$1", [eventId]);
    await expectDetection();
    t.diagnostic(`D10 independently retained Ed25519 checkpoint: ${anchor.events} events, ${anchor.receipts} receipts; legitimate append accepted, three privileged alterations detected`);
  } finally {
    if (reader) await reader.end().catch(() => {});
    if (created) {
      await owner.query(`REVOKE SELECT ON c07_proposal.observed_events, c07_proposal.observed_receipts FROM ${role}`);
      await owner.query(`REVOKE USAGE ON SCHEMA c07_proposal FROM ${role}`);
      await owner.query(`DROP ROLE ${role}`);
      assert.equal((await owner.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname=$1", [role])).rows[0].n, 0);
    }
    await rm(dir, { recursive: true, force: true });
  }
}
