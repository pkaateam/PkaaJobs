import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseRef, branches, evaluate, headRef, recordedStage, repo, repoId, stageRef } from "./host-policy.mjs";
import { collect, summary } from "./host-observer.mjs";

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const hold = read("./product-hold.ruleset.json");
const isolation = read("./isolation-review.ruleset.json");
const head = "a".repeat(40);
const base = "b".repeat(40);
const approval = { state: "APPROVED", user: { type: "User", id: 99 }, commit_id: head,
  submitted_at: "2026-12-21T12:00:00Z" };

function fixture() {
  const refs = {};
  const definitions = {};
  for (const [index, name] of branches.entries()) {
    const id = index + 1;
    const spec = name === headRef ? isolation : hold;
    const sha = name === stageRef ? recordedStage : name === headRef ? head : base;
    definitions[id] = { source_type: "Repository", source: repo, id, target: "branch",
      enforcement: "active", bypass_actors: [] };
    refs[name] = {
      branch: { name, protected: true, commit: { sha } },
      rules: structuredClone(spec.rules).map(r => ({ ...r, ruleset_id: id,
        ruleset_source_type: "Repository", ruleset_source: repo }))
    };
  }
  const pull = { number: 25, state: "open", draft: true, auto_merge: null, merged: false, user: { id: 42 },
    head: { ref: headRef, sha: head, repo: { id: repoId } },
    base: { ref: baseRef, sha: base, repo: { id: repoId } } };
  return { refs, definitions, reviews: [structuredClone(approval)], pull, errors: [] };
}

function blocked(snapshot, reason) {
  const result = evaluate(snapshot, head);
  assert.equal(result.technicalEvidence, "BLOCKED");
  assert.ok(result.missing.includes(reason), reason);
  assert.equal(result.productExecution, "HELD");
  assert.equal(result.releaseAuthorized, false);
}

test("D10 candidate policies are disabled, exact-ref only and have no bypass list entries", () => {
  for (const spec of [hold, isolation]) {
    assert.equal(spec.enforcement, "disabled");
    assert.equal(spec.target, "branch");
    assert.deepEqual(spec.bypass_actors, []);
    assert.deepEqual(spec.conditions.ref_name.exclude, []);
    assert.deepEqual(spec.conditions.ref_name.include, branches.filter(n =>
      spec === hold ? n !== headRef : n === headRef).map(n => "refs/heads/" + n));
    assert.deepEqual(spec.rules.map(r => r.type), [
      ...(spec === hold ? ["creation", "update"] : []), "deletion", "non_fast_forward", "pull_request"
    ]);
  }
});

test("D10 even complete technical evidence cannot release the hold", () => {
  const result = evaluate(fixture(), head);
  assert.deepEqual(result.missing, []);
  assert.equal(result.technicalEvidence, "REVIEW_REQUIRED");
  assert.equal(result.productExecution, "HELD");
  assert.equal(result.releaseAuthorized, false);
});

test("D10 branch flags alone, missing or partial rule evidence and policy omissions fail closed", () => {
  for (const name of branches) {
    const snapshot = fixture();
    snapshot.refs[name].branch.protected = false;
    blocked(snapshot, "host-protection");
    for (const rules of [null, [], {}, ...fixture().refs[name].rules.map((_, i, all) => all.filter((_, j) => j !== i))]) {
      const s = fixture();
      s.refs[name].rules = rules;
      blocked(s, "host-protection");
    }
  }
});

test("D10 disabled, evaluation-only, hidden and bypassable rulesets are insufficient", () => {
  for (const patch of [
    { enforcement: "disabled" }, { enforcement: "evaluate" }, { target: "tag" },
    { source: "synthetic/other" }, { id: 88 }, { bypass_actors: undefined },
    { bypass_actors: [{ actor_type: "RepositoryRole", bypass_mode: "always" }] }
  ]) {
    const snapshot = fixture();
    Object.assign(snapshot.definitions[1], patch);
    blocked(snapshot, "host-protection");
  }
});

test("D10 weak review settings and update exceptions block host acceptance", () => {
  for (const key of ["dismiss_stale_reviews_on_push", "require_last_push_approval",
    "required_review_thread_resolution", "required_approving_review_count"]) {
    const snapshot = fixture();
    snapshot.refs[headRef].rules.find(r => r.type === "pull_request").parameters[key] = 0;
    blocked(snapshot, "host-protection");
  }
  const s = fixture();
  s.refs.main.rules.find(r => r.type === "update").parameters.update_allows_fetch_and_merge = true;
  blocked(s, "host-protection");
});

test("D10 reject substituted PRs, repositories, branch drift, stale heads, auto-merge and record drift", () => {
  for (const edit of [
    p => p.number++, p => p.head.repo.id++, p => p.base.repo.id++, p => p.head.sha = base,
    p => p.base.ref = "main", p => p.head.ref = "other", p => p.base.sha = head,
    p => p.draft = false, p => p.merged = true, p => p.auto_merge = {}
  ]) {
    const snapshot = fixture();
    edit(snapshot.pull);
    blocked(snapshot, "pull-request-binding");
  }
  const snapshot = fixture();
  snapshot.refs[stageRef].branch.commit.sha = head;
  blocked(snapshot, "recorded-staging-revision");
});

test("D10 reject absent, self, bot, outdated, dismissed and superseded approvals", () => {
  for (const reviews of [null, [], [{ ...approval, user: { type: "User", id: 42 } }],
    [{ ...approval, user: { type: "Bot", id: 9 } }], [{ ...approval, commit_id: base }],
    [approval, { ...approval, state: "DISMISSED" }], [approval, { ...approval, state: "CHANGES_REQUESTED" }],
    [approval, { ...approval, state: "CHANGES_REQUESTED", user: { id: 100, type: "User" } }]]) {
    blocked({ ...fixture(), reviews }, "independent-review-evidence");
  }
});

test("D10 observer uses credential-free fixed-origin GETs and labels unavailable evidence", async () => {
  const urls = [];
  const snapshot = await collect(async (url, options) => {
    urls.push(url.href);
    if (url.href.includes("/rules/branches/")) return new Response(null, { status: 403 });
    return new Response("{}");
  });
  assert.equal(urls.length, 10);
  assert.ok(urls.every(url => url.startsWith("https://api.github.com/repos/pkaateam/PkaaJobs/")));
  assert.ok(urls.some(url => url.includes("rules/branches/staging%2Funified-acceptance")));
  assert.equal(snapshot.errors.filter(e => e.status === 403).length, 4);
  blocked(snapshot, "incomplete-host-read");
  assert.match(summary(evaluate(snapshot, head), snapshot.errors), /Product execution HELD/);
});

test("D10 review pagination cannot hide a later veto or redirect the reader", async () => {
  const calls = [];
  const snapshot = await collect(async (url, options) => {
    calls.push({ url: url.href, options });
    if (url.pathname.endsWith("/reviews") && url.searchParams.get("page") === "1") {
      return Response.json([approval], { headers: { link: '<https://example.invalid/>; rel="next"' } });
    }
    if (url.pathname.endsWith("/reviews")) return Response.json([{ ...approval, state: "CHANGES_REQUESTED" }]);
    return Response.json([]);
  });
  assert.equal(snapshot.reviews.length, 2);
  blocked({ ...fixture(), reviews: snapshot.reviews }, "independent-review-evidence");
  for (const { url, options } of calls) {
    assert.equal(new URL(url).origin, "https://api.github.com");
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(new Headers(options.headers).has("Authorization"), false);
  }
});
