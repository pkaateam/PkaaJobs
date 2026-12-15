/**
 * PkaaJobs Foundation vacancy adapter.
 * Uses the existing public.jobs / public.companies schema and database RLS.
 * No service-role credentials belong in the browser.
 */

const DRAFT_FIELDS = new Set([
  "title", "description", "employment_type", "location",
  "salary_min", "salary_max", "currency", "expires_at",
  "job_category", "industry", "discipline", "career_level",
  "experience", "work_mode", "qualification", "skills"
]);

function requireValue(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(name + " is required");
  }
  return value.trim();
}

export function validateVacancyDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Vacancy draft must be an object");
  }
  const title = requireValue(input.title, "title");
  const description = requireValue(input.description, "description");
  const companyId = requireValue(input.company_id, "company_id");
  return { title, description, company_id: companyId };
}

export function pickDraftFields(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Vacancy changes must be an object");
  }
  const result = {};
  for (const [key, value] of Object.entries(input)) {
    if (DRAFT_FIELDS.has(key)) result[key] = value;
  }
  if (Object.keys(result).length === 0) {
    throw new TypeError("No editable vacancy fields supplied");
  }
  return result;
}

async function requireSignedInUser(client) {
  if (!client?.auth?.getUser) throw new TypeError("A configured Supabase client is required");
  const { data, error } = await client.auth.getUser();
  if (error) throw error;
  if (!data?.user?.id) throw new Error("Sign-in is required");
  return data.user;
}

/** Create a private draft. Ownership and authorization are enforced by Foundation RLS. */
export async function createEmployerDraft(client, input) {
  const user = await requireSignedInUser(client);
  const validated = validateVacancyDraft(input);
  const payload = {
    ...pickDraftFields(input),
    ...validated,
    created_by: user.id,
    status: "draft"
  };
  const { data, error } = await client.from("jobs").insert(payload).select("*").single();
  if (error) throw error;
  return data;
}

/** Update only a still-private draft owned by the signed-in employer. */
export async function updateEmployerDraft(client, jobId, changes) {
  const user = await requireSignedInUser(client);
  const id = requireValue(jobId, "jobId");
  const patch = pickDraftFields(changes);
  const { data, error } = await client.from("jobs")
    .update(patch)
    .eq("id", id)
    .eq("created_by", user.id)
    .eq("status", "draft")
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Draft not found or no longer editable");
  return data;
}

/** List only the current employer's private drafts; RLS remains authoritative. */
export async function listEmployerDrafts(client) {
  const user = await requireSignedInUser(client);
  const { data, error } = await client.from("jobs")
    .select("*")
    .eq("created_by", user.id)
    .eq("status", "draft")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Public discovery is limited to approved jobs at verified companies. */
export async function listPublicVacancies(client) {
  const { data, error } = await client.from("jobs")
    .select("*, companies!inner(name, verification_status)")
    .eq("status", "approved")
    .eq("companies.verification_status", "verified")
    .order("published_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Founder decisions must go through the audited atomic Foundation RPC. */
export async function decidePendingVacancy(client, {
  jobId, expectedUpdatedAt, decision, notes = null
}) {
  const id = requireValue(jobId, "jobId");
  const revision = requireValue(expectedUpdatedAt, "expectedUpdatedAt");
  if (!["approved", "rejected"].includes(decision)) {
    throw new TypeError("decision must be approved or rejected");
  }
  if (decision === "rejected" && !requireValue(notes, "rejection notes")) {
    throw new TypeError("A rejection reason is required");
  }
  const { data, error } = await client.rpc("review_pending_vacancy_atomic", {
    p_job_id: id,
    p_expected_updated_at: revision,
    p_decision: decision,
    p_notes: notes
  });
  if (error) throw error;
  return data;
}
