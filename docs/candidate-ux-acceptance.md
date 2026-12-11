# Candidate UX scoped acceptance — UX-R07

Run from a local checkout using existing Node.js 22, Python 3, Python Playwright and Chromium. Set CHROME_BIN to the installed Chromium executable if needed. No package installation, hosted infrastructure, external service or deployment is initiated by this runner.

    python scripts/verify-candidate-ux.py

The runner executes five JavaScript syntax checks, three cumulative synthetic-DOM regression files (UX-R01–R05), and the UX-R06 offline Chromium fixture (three languages at 320, 390 and 1440 px). It stops on a missing file, nonzero exit, timeout or changed input inventory, and prints a machine-readable UX_ACCEPTANCE JSON record. Exit zero and status passed are required; absent later checks after failure are not passes.

The seven Git SHA-1 blob identifiers in the record identify the tested inputs including the runner. Compare all seven against the intended GitHub revision before associating evidence with that revision. The runner does not itself certify a repository commit, working tree cleanliness, CI success or the complete release gate.

Local implementation verification on the UX-R06 baseline and the new runner: nine execution steps passed, including nine offline browser scenarios. Two separate disposable negative fixtures confirmed nonzero exit and incomplete acceptance for a missing input and invalid JavaScript syntax.

Scope: review-only candidate alert components; synthetic data, offline fixture CSS and existing local tooling. This is not full website layout, native-language quality, physical database, screen-reader or hosted runtime acceptance. Existing mandatory CI gates remain unchanged. No production migrations, live delivery, schedulers, Founder Bot integration, deployment or merge authorization is implied.
