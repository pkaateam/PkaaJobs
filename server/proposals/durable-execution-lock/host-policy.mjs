// D10 is observation only. A matching GitHub review is evidence for a
// human reviewer, never authority to change the product execution hold.
export const repo = "pkaateam/PkaaJobs";
export const repoId = 1476045198;
export const headRef = "isolation/c07-durable-execution-lock";
export const baseRef = "develop/build-006-authentication";
export const stageRef = "staging/unified-acceptance";
export const recordedStage = "406a77819c4b5b0060df4e01c78683ff0c546600";
export const branches = ["main", stageRef, baseRef, headRef];

function activeRule(row, definitions) {
  if (row?.ruleset_source_type !== "Repository" || row.ruleset_source !== repo ||
      !Number.isSafeInteger(row.ruleset_id) || row.ruleset_id < 1) return false;
  const def = definitions?.[row.ruleset_id];
  // A reader lacking visibility into bypasses must never infer an empty list.
  return def?.id === row.ruleset_id && def.source === repo && def.source_type === "Repository" &&
    def.target === "branch" && def.enforcement === "active" &&
    Array.isArray(def.bypass_actors) && def.bypass_actors.length === 0;
}

function sufficient(rule) {
  const p = rule.parameters;
  if (rule.type === "update") return p?.update_allows_fetch_and_merge === false;
  if (rule.type !== "pull_request") return true;
  return Number.isSafeInteger(p?.required_approving_review_count) && p.required_approving_review_count >= 1 &&
    p.dismiss_stale_reviews_on_push === true && p.require_last_push_approval === true &&
    p.required_review_thread_resolution === true;
}

export function inspectBranch(name, read, definitions) {
  const branch = read?.branch;
  const rules = read?.rules;
  const required = ["deletion", "non_fast_forward", "pull_request"];
  if (name !== headRef) required.push("creation", "update");
  const reasons = [];
  const valid = branch?.name === name && /^[0-9a-f]{40}$/.test(branch?.commit?.sha ?? "");
  if (!valid) reasons.push("branch-unverified");
  if (branch?.protected !== true) reasons.push("protection-unconfirmed");
  if (!Array.isArray(rules)) reasons.push("effective-rules-unavailable");
  else {
    for (const type of required) {
      if (!rules.some(r => r?.type === type && activeRule(r, definitions) && sufficient(r))) {
        reasons.push("unproven-" + type);
      }
    }
  }
  return {
    name, sha: valid ? branch.commit.sha : null,
    protected: typeof branch?.protected === "boolean" ? branch.protected : null,
    effectiveRules: Array.isArray(rules) ? rules.length : null, reasons
  };
}

function reviewEvidence(reviews, author, head) {
  if (!Array.isArray(reviews) || !Number.isSafeInteger(author) || author < 1) return false;
  const latest = new Map();
  for (const item of reviews) {
    if (item?.state === "COMMENTED" || item?.state === "PENDING") continue;
    if (!Number.isSafeInteger(item?.user?.id) || item.user.id < 1 ||
        !["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(item.state)) return false;
    // GitHub returns these reviews chronologically. A subsequent dismissal
    // or request for changes must invalidate the corresponding earlier vote.
    latest.set(item.user.id, item);
  }
  const votes = [...latest.values()];
  if (votes.some(v => v.state === "CHANGES_REQUESTED")) return false;
  return votes.some(v => v.user.type === "User" && v.user.id !== author &&
    v.commit_id === head && v.state === "APPROVED" && Number.isFinite(Date.parse(v.submitted_at)));
}

export function evaluate(snapshot, expected) {
  const results = branches.map(name => inspectBranch(name, snapshot.refs?.[name], snapshot.definitions));
  const byRef = Object.fromEntries(results.map(row => [row.name, row]));
  const missing = [];
  if (results.some(row => row.reasons.length)) missing.push("host-protection");
  if (byRef[stageRef].sha !== recordedStage) missing.push("recorded-staging-revision");
  const pr = snapshot.pull;
  const bound = typeof expected === "string" && /^[0-9a-f]{40}$/.test(expected) &&
    byRef[headRef].sha === expected && pr?.number === 25 && pr.state === "open" &&
    pr.draft === true && pr.auto_merge === null && pr.merged === false &&
    pr.head?.repo?.id === repoId && pr.base?.repo?.id === repoId &&
    pr.head.ref === headRef && pr.head.sha === expected && pr.base.ref === baseRef &&
    byRef[baseRef].sha !== null && pr.base.sha === byRef[baseRef].sha;
  if (!bound) missing.push("pull-request-binding");
  const review = bound && reviewEvidence(snapshot.reviews, pr.user?.id, expected);
  if (!review) missing.push("independent-review-evidence");
  if (snapshot.errors?.length) missing.push("incomplete-host-read");
  return {
    branches: results, missing, review, technicalEvidence: missing.length ? "BLOCKED" : "REVIEW_REQUIRED",
    productExecution: "HELD", releaseAuthorized: false
  };
}
