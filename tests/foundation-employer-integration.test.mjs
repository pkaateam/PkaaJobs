import test from "node:test";
import assert from "node:assert/strict";
import { createFoundationClient } from "../src/services/foundation-client.mjs";
import { getFoundationSession, signInFoundation, signOutFoundation } from "../src/services/foundation-auth.mjs";
import { listEmployerCompanies, mapEmployerFormToFoundationDraft, createEmployerDraft, listEmployerDrafts, listPublicVacancies } from "../src/services/foundation-vacancies.mjs";

const url = "https://oqpnpmlhmkrdrncczjgp.supabase.co";
const key = "sb_publishable_synthetic_integration_key";

function makeFoundationStub({ role = "employer", signedIn = true } = {}) {
  const account = { id: "user-employer-1", email: "employer@example.test" };
  const user = signedIn ? account : null;
  const state = { user, session: user ? { access_token: "synthetic-session", user } : null, jobs: [], calls: [] };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: state.session }, error: null }),
      getUser: async () => ({ data: { user: state.user }, error: null }),
      signInWithPassword: async ({ email }) => {
        if (email !== "employer@example.test") return { data: {}, error: new Error("invalid credentials") };
        state.user = account;
        state.session = { access_token: "synthetic-session", user: account };
        return { data: { user: account, session: state.session }, error: null };
      },
      signOut: async () => { state.user = null; state.session = null; return { error: null }; }
    },
    from(table) {
      state.calls.push({ table });
      let filters = {};
      let inserted = null;
      const query = {
        select() { return query; },
        eq(field, value) { filters[field] = value; return query; },
        limit() { return query; },
        maybeSingle: async () => ({ data: table === "user_roles" && role === "employer" && state.user ? { id: "role-1" } : null, error: null }),
        order: async () => {
          if (table === "companies") return { data: state.user && filters.owner_id === state.user.id && role === "employer" ? [{ id: "company-1", name: "Example Co", verification_status: "verified" }] : [], error: null };
          if (table === "jobs") return { data: state.jobs.filter(job => job.created_by === filters.created_by && job.status === filters.status), error: null };
          return { data: [], error: null };
        },
        insert(payload) {
          inserted = payload;
          return query;
        },
        single: async () => {
          if (!state.user || role !== "employer" || inserted.created_by !== state.user.id || inserted.status !== "draft") {
            return { data: null, error: new Error("row-level security denied insert") };
          }
          const row = { id: "job-draft-1", ...inserted };
          state.jobs.push(row);
          return { data: row, error: null };
        }
      };
      return query;
    }
  };
  return { client, state };
}

test("integrates configured client, Auth session, employer company selection and private draft creation", async () => {
  const stub = makeFoundationStub();
  const client = createFoundationClient({ url, publishableKey: key }, () => stub.client);
  const session = await getFoundationSession(client);
  assert.equal(session.user.id, "user-employer-1");

  const companies = await listEmployerCompanies(client);
  assert.deepEqual(companies.map(company => company.id), ["company-1"]);

  const draft = mapEmployerFormToFoundationDraft({
    newJobTitle: "Site Engineer",
    newJobDescription: "Support construction delivery",
    jobBase: "Phnom Penh",
    postDistrict: "Sen Sok",
    newJobType: "Full-time",
    postIndustry: "Construction",
    preferred: "AutoCAD, Site supervision"
  }, companies[0].id);

  const created = await createEmployerDraft(client, draft);
  assert.equal(created.id, "job-draft-1");
  assert.equal(created.created_by, "user-employer-1");
  assert.equal(created.company_id, "company-1");
  assert.equal(created.status, "draft");
  assert.deepEqual(await listEmployerDrafts(client), [created]);
  assert.equal(stub.state.jobs.length, 1);
});

test("rejects draft creation when the simulated database RLS denies non-employer users", async () => {
  const stub = makeFoundationStub({ role: "candidate" });
  const client = createFoundationClient({ url, publishableKey: key }, () => stub.client);
  const form = mapEmployerFormToFoundationDraft({
    newJobTitle: "Analyst",
    newJobDescription: "Review operations",
    jobBase: "Phnom Penh"
  }, "company-1");
  await assert.rejects(createEmployerDraft(client, form), /row-level security denied insert/);
  assert.equal(stub.state.jobs.length, 0);
});

test("signed-out visitor discovery excludes private drafts in the simulated query contract", async () => {
  const stub = makeFoundationStub();
  stub.state.jobs.push({ id: "job-draft-1", created_by: "user-employer-1", company_id: "company-1", status: "draft" });
  const client = {
    ...stub.client,
    from(table) {
      if (table === "jobs") {
        const q = { select() { return q; }, eq(field, value) { q[field] = value; return q; }, order: async () => ({ data: stub.state.jobs.filter(job => job.status === q.status).filter(job => job.company_id && job.status === "approved"), error: null }) };
        return q;
      }
      return stub.client.from(table);
    }
  };
  assert.deepEqual(await listPublicVacancies(client), []);
});

test("Foundation Auth sign-in and sign-out lifecycle updates the injected session", async () => {
  const stub = makeFoundationStub({ signedIn: false });
  const client = createFoundationClient({ url, publishableKey: key }, () => stub.client);
  const signedIn = await signInFoundation(client, "employer@example.test", "synthetic-password");
  assert.equal(signedIn.user.id, "user-employer-1");
  assert.ok(await getFoundationSession(client));
  await signOutFoundation(client);
  assert.equal(await getFoundationSession(client), null);
});
