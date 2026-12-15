import test from "node:test";
import assert from "node:assert/strict";
import {
  listEmployerCompanies,
  createEmployerDraft,
  updateEmployerDraft,
  listEmployerDrafts,
  listPublicVacancies
} from "../src/services/foundation-vacancies.mjs";

function makeQueryClient({ user = { id: "owner-1" }, role = { id: "role-1" }, companies = [], jobs = [], updateResult = null } = {}) {
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from(table) {
      const call = { table, method: null, filters: [], payload: null, selection: null };
      calls.push(call);
      const query = {
        select(value) { call.selection = value; return query; },
        eq(field, value) { call.filters.push([field, value]); return query; },
        limit(value) { call.limit = value; return query; },
        order(field, options) {
          call.order = [field, options];
          if (table === "companies") return Promise.resolve({ data: companies.filter(company => call.filters.some(([key, value]) => key === "owner_id" && value === company.owner_id)).map(({ id, name, verification_status }) => ({ id, name, verification_status })), error: null });
          if (table === "jobs") return Promise.resolve({ data: jobs.filter(job => call.filters.every(([key, value]) => job[key] === value)), error: null });
          return Promise.resolve({ data: [], error: null });
        },
        maybeSingle() {
          call.method = "maybeSingle";
          return Promise.resolve({ data: updateResult, error: null });
        },
        insert(payload) { call.method = "insert"; call.payload = payload; return query; },
        update(payload) { call.method = "update"; call.payload = payload; return query; },
        single() {
          call.method = "single";
          return Promise.resolve({ data: { id: "created-1", ...call.payload }, error: null });
        }
      };
      if (table === "user_roles") {
        query.maybeSingle = () => Promise.resolve({ data: role, error: null });
      }
      return query;
    }
  };
  return { client, calls };
}

test("company selection scopes both employer role and owner identity", async () => {
  const { client, calls } = makeQueryClient({
    companies: [
      { id: "owned-1", name: "Owned Co", owner_id: "owner-1", verification_status: "unverified" },
      { id: "foreign-1", name: "Foreign Co", owner_id: "owner-2", verification_status: "verified" }
    ]
  });
  const rows = await listEmployerCompanies(client);
  assert.deepEqual(rows.map(row => row.id), ["owned-1"]);
  assert.deepEqual(calls[0].filters, [["user_id", "owner-1"], ["role", "employer"]]);
  assert.deepEqual(calls[1].filters, [["owner_id", "owner-1"]]);
});

test("unverified owned companies remain selectable for private drafting; no submission policy is inferred", async () => {
  const { client } = makeQueryClient({
    companies: [{ id: "owned-unverified", name: "Pending Co", owner_id: "owner-1", verification_status: "unverified" }]
  });
  const rows = await listEmployerCompanies(client);
  assert.equal(rows[0].verification_status, "unverified");
});

test("company selection denies signed-out and non-employer sessions", async () => {
  const signedOut = makeQueryClient({ user: null });
  await assert.rejects(listEmployerCompanies(signedOut.client), /Sign-in is required/);
  const candidate = makeQueryClient({ role: null });
  await assert.rejects(listEmployerCompanies(candidate.client), /Employer role is required/);
});

test("draft creation overwrites caller-controlled creator and workflow status", async () => {
  const { client, calls } = makeQueryClient();
  const created = await createEmployerDraft(client, {
    company_id: "company-owned-by-rules",
    title: "Engineer",
    description: "Build safely",
    created_by: "attacker-id",
    status: "approved",
    is_sponsored: true
  });
  assert.equal(created.created_by, "owner-1");
  assert.equal(created.status, "draft");
  assert.equal("is_sponsored" in calls[0].payload, false);
  assert.equal(calls[0].payload.company_id, "company-owned-by-rules");
});

test("draft update constrains row by ID, authenticated creator and draft status", async () => {
  const { client, calls } = makeQueryClient({ updateResult: { id: "draft-1", status: "draft" } });
  await updateEmployerDraft(client, "draft-1", { title: "Updated title", status: "approved", created_by: "other-user" });
  assert.deepEqual(calls[0].filters, [["id", "draft-1"], ["created_by", "owner-1"], ["status", "draft"]]);
  assert.deepEqual(calls[0].payload, { title: "Updated title" });
});

test("draft update refuses a row that is not returned under owner and draft filters", async () => {
  const { client } = makeQueryClient({ updateResult: null });
  await assert.rejects(updateEmployerDraft(client, "foreign-draft", { title: "Attempt" }), /Draft not found or no longer editable/);
});

test("employer draft list is filtered to current creator and draft status", async () => {
  const ownedDraft = { id: "draft-1", created_by: "owner-1", status: "draft" };
  const { client, calls } = makeQueryClient({ jobs: [ownedDraft, { id: "approved-1", created_by: "owner-1", status: "approved" }, { id: "foreign-1", created_by: "owner-2", status: "draft" }] });
  assert.deepEqual(await listEmployerDrafts(client), [ownedDraft]);
  assert.deepEqual(calls[0].filters, [["created_by", "owner-1"], ["status", "draft"]]);
});

test("public discovery requests approved vacancies at verified companies only", async () => {
  const { client, calls } = makeQueryClient();
  await listPublicVacancies(client);
  assert.deepEqual(calls[0].filters, [["status", "approved"], ["companies.verification_status", "verified"]]);
  assert.equal(calls[0].selection, "*, companies!inner(name, verification_status)");
});
