// Read public GitHub metadata without sending a credential. No host writes.
// Do not use this process as a release or privileged approval authority.
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { branches, evaluate, repo } from "./host-policy.mjs";

export async function collect(get = fetch) {
  const errors = [];
  async function read(path, list = false) {
    const rows = [];
    // Truncation is missing evidence. Never follow a remote pagination URL.
    for (let page = 1; page <= 10; page++) {
      const url = new URL("https://api.github.com/repos/" + repo + "/" + path);
      if (list) {
        url.searchParams.set("per_page", "100");
        url.searchParams.set("page", String(page));
      }
      try {
        const response = await get(url, {
          method: "GET", redirect: "error", signal: AbortSignal.timeout(8000),
          headers: { Accept: "application/vnd.github+json", "User-Agent": "PkaaJobs-C07-D10",
            "X-GitHub-Api-Version": "2026-03-10" }
        });
        if (response.status !== 200) {
          errors.push({ path, status: response.status });
          return null;
        }
        const data = await response.json();
        if (!list && data && typeof data === "object" && !Array.isArray(data)) return data;
        if (!list || !Array.isArray(data)) throw new Error("Unexpected response");
        rows.push(...data);
        if (!/rel="next"/.test(response.headers.get("link") ?? "")) return rows;
      } catch {
        errors.push({ path, status: "unavailable" });
        return null;
      }
    }
    errors.push({ path, status: "truncated" });
    return null;
  }

  const refs = {};
  const definitions = {};
  const ids = new Set();
  for (const name of branches) {
    const encoded = encodeURIComponent(name);
    const branch = await read("branches/" + encoded);
    const rules = await read("rules/branches/" + encoded, true);
    refs[name] = { branch, rules };
    for (const rule of rules ?? []) {
      if (rule?.ruleset_source === repo && rule.ruleset_source_type === "Repository" &&
          Number.isSafeInteger(rule.ruleset_id) && rule.ruleset_id > 0) ids.add(rule.ruleset_id);
    }
  }
  if (ids.size > 20) errors.push({ path: "rulesets", status: "truncated" });
  else for (const id of ids) definitions[id] = await read("rulesets/" + id);
  const reviews = await read("pulls/25/reviews", true);
  const pull = await read("pulls/25");
  return { refs, definitions, reviews, pull, errors };
}

export function summary(result, errors) {
  const lines = [
    "## C07-D10 host observation", "",
    `**Product execution HELD. Technical evidence ${result.technicalEvidence}.**`, "",
    "| Ref | Revision | Protected | Active rules |", "| --- | --- | --- | --- |",
    ...result.branches.map(r =>
      `| ${r.name} | ${r.sha ?? "unknown"} | ${r.protected ?? "unknown"} | ${r.effectiveRules ?? "unknown"} |`),
    "", "Open checks include " + (result.missing.join(", ") || "independent governance adjudication") + ".",
    "", "This read-only report never authorizes a release. A successful CI run verifies the observer and tests.",
    ...errors.map(e => `- Incomplete read of ${e.path} (status ${e.status})`)
  ];
  return lines.join("\n") + "\n";
}

async function main() {
  const snapshot = await collect();
  const result = evaluate(snapshot, process.env.C07_EXPECTED_HEAD);
  console.log("C07-D10 " + JSON.stringify({ ...result, errors: snapshot.errors }));
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary(result, snapshot.errors));
  }
  if (result.missing.length) {
    console.log("::warning::C07 product execution HELD. Open checks include " + result.missing.join(", "));
  }
  // The default assessment fails closed. In reporting mode the workflow
  // verifies the hold, without treating a successful read as acceptance.
  if (result.releaseAuthorized !== false || result.productExecution !== "HELD") {
    throw new Error("Observer cannot confer release authority");
  }
  if (process.argv[2] !== "--report" && result.missing.length) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
