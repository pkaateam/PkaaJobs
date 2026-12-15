import test from "node:test";
import assert from "node:assert/strict";
import {
  validateVacancyDraft,
  pickDraftFields,
  createEmployerDraft,
  decidePendingVacancy
} from "../src/services/foundation-vacancies.mjs";

test("validates required vacancy fields and trims whitespace", () => {
  assert.deepEqual(
    validateVacancyDraft({ title: "  Analyst ", description: " Role details ", company_id: " company-1 " }),
    { title: "Analyst", description: "Role details", company_id: "company-1" }
  );
});

test("rejects missing required draft fields", () => {
  assert.throws(() => validateVacancyDraft({ title: "Analyst", company_id: "c1" }), /description is required/);
});

test("draft field allowlist excludes ownership and workflow fields", () => {
  assert.deepEqual(
    pickDraftFields({ title: "Analyst", status: "approved", created_by: "attacker", is_sponsored: true }),
    { title: "Analyst" }
  );
});

test("draft creation requires an authenticated user", async () => {
  const client = { auth: { getUser: async () => ({ data: { user: null }, error: null }) } };
  await assert.rejects(
    createEmployerDraft(client, { title: "Analyst", description: "Role", company_id: "c1" }),
    /Sign-in is required/
  );
});

test("moderation rejects invalid decisions before calling the RPC", async () => {
  let called = false;
  const client = { rpc: async () => { called = true; return { data: null, error: null }; } };
  await assert.rejects(
    decidePendingVacancy(client, { jobId: "job-1", expectedUpdatedAt: "2026-12-15T00:00:00Z", decision: "pending" }),
    /approved or rejected/
  );
  assert.equal(called, false);
});

test("rejection requires a reason", async () => {
  const client = { rpc: async () => ({ data: null, error: null }) };
  await assert.rejects(
    decidePendingVacancy(client, { jobId: "job-1", expectedUpdatedAt: "2026-12-15T00:00:00Z", decision: "rejected" }),
    /rejection notes is required/
  );
});
