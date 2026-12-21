# C07-D10 host controls and review

**Product execution remains held.** The job reads public GitHub metadata and records the evidence it can verify. It cannot publish a ruleset, grant a role, approve a PR, run a product job, or release the hold.

## Scope for review

The proposed rulesets are disabled. No GitHub setting changes when these files are committed. The four refs are the default branch, the observed unified staging branch, the base of draft PR 25 and its isolation branch. No wildcard is used. The other refs remain outside the proposals.

| Candidate | Intended behavior if separately approved and activated |
| --- | --- |
| `product-hold.ruleset.json` | Prevent creation, update, deletion and force push on the three product refs. The update restriction with no bypass is a freeze, including otherwise approved merges. The review requirement remains a separate control. |
| `isolation-review.ruleset.json` | Protect isolation history against force push and deletion. Require changes through reviewed PRs. Activation would end the current direct isolated-commit workflow. |

The review rule requires at least one approval, dismissal of stale approvals, approval of the latest push and resolved review threads. These proposals contain no bypass entries. They confer no authority to change permissions or activate protection.

## Verification

The existing isolation job runs `host-policy.test.mjs` and `host-observer.mjs --report`. The observer uses unauthenticated GET requests to the public GitHub API. Its job summary separates test results from observed policy compliance. A failed, incomplete or rate-limited read stays unverified. The default CLI assessment returns nonzero on missing evidence. Report mode preserves the isolated regression job and records a warning when blocked.

Each ref must report protection and the required effective rules from active repository rulesets with explicitly visible empty bypass lists. The observer checks the live PR identity, base and head, review decisions on the exact head and the recorded staging reference. A non-author approval is a signal for independent review. This observer cannot certify the reviewer’s delegation, eligibility or independence. No automated result releases the hold.

## Independent acceptance record

A reviewer must reconcile the recorded staging revision against any newer observed revision, inspect the actual administrative settings and exceptions, validate reviewer authority, and verify the controls on the intended execution paths. Approval of the exact technical changes, a designated exclusive holder and formal release are separate decisions. Branch rules alone cannot attest to API dispatch, scheduler or historical rerun enforcement. No test here attempts a live product mutation.

GitHub reference material covers [branch rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) and [effective rules and ruleset parameters](https://docs.github.com/en/rest/repos/rules).
