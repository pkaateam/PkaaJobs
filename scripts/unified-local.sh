#!/usr/bin/env bash
# Local, synthetic checks only. Run with Node 24, Python Playwright, Node Playwright and Chromium.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
git rev-parse HEAD
git diff --quiet HEAD || { echo 'Commit tracked changes before testing'; exit 1; }
failed=0
check() {
  echo "Checking $*"
  if "$@"; then echo "PASS $1 $2"; else echo "FAIL $1 $2"; failed=1; fi
}
check bash scripts/check-unified-history.sh
check node --test --test-reporter=tap tests/*.test.mjs
check python tests/milestone-workflows-browser.py
for module in local-authenticated-browser local-native-runner local-candidate-consent-runtime protected-provider-lifecycle-runtime; do
  check node --check "tests/$module.mjs"
done
check node tests/local-fixture-provisioning.mjs --self-test
for suite in auth-behavior vacancy-submission-idempotency candidate-alert-cloud-client candidate-alert-workspace verified-candidate-consent int-r03-b-alert-browser can-r07-native-host-browser homepage-smart-search; do
  check node "tests/$suite.mjs"
done
for suite in pending-feedback reconciliation; do
  check python "tests/employer-stage-$suite-ux.py"
done
check python scripts/p0-stage.py --drill
exit "$failed"
