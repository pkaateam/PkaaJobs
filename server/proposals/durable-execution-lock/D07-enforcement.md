# C07-D07 execution boundaries

Product execution is on hold. The work in PR 25 applies only to its isolation branch. A successful verification job confers no write, rerun or release authority.

## Hosted checks

The five product workflow copies in this branch call `c07-execution-boundary.yml` without a verification request. The reusable job receives no token permissions, performs no checkout and fails a product request before any of the seven dependent jobs can start. Its sole state is `held`. The job conditions also require an explicit release value which this revision cannot emit. Existing branch conditions remain in force.

The C07 verifier is the only caller requesting isolated tests. It checks the repository, event, branch, first attempt, and for PRs the head repository, PR number and base branch. Manual dispatch and repeat attempts have no exception. The test job named `held-canary` uses the same condition as a product job and must be skipped. A successful run requires inspecting the gate and both test jobs as well as this intentional skip.

This is job admission. It does not prevent creating a GitHub run, editing the branch, pushing to GitHub, selecting another ref, or rerunning an older revision without the check. The hold is independent of synthetic leases. There is no release variable, user-supplied grant or live execution principal.

## Evidence and limits

- `workflow-hold.test.mjs` exercises the checked-in gate with isolated action contexts. It checks all product job dependencies, removes the inserted guards in memory and verifies the original Git blob identities. Additional workflow files, policy edits that change the expected predicates, and source drift require review.
- `workflow-inventory.json` pins the observed staging snapshot separately from the isolation branch. The verification job reads those 22 workflow definitions by immutable revision into a separate sparse checkout. The compiler rehearses coverage of 34 jobs in memory. It preserves existing job predicates, rejects unexpected structure and never executes the staging files. No staging patch is applied.
- `product-hold.test.mjs` installs receive and reference-transaction handlers only in a new temporary bare Git repository. It checks create, update and delete attempts against unchanged refs. A loopback HTTP listener terminates requests for writes, dispatches and reruns with HTTP 423. The test never connects to the GitHub API or a product endpoint. Neither handler is registered in production.

## Independent decision

Review the two GitHub run logs and their exact Git trees separately. Confirm protection of the target ref and workflow files, write principals and providers, dispatch and rerun permissions, historical revisions and scheduler enforcement before accepting real execution coverage. The observed staging revision is not an approved release target. No reviewer approval, host rules, independent acceptance or formal release can be inferred from these tests.
