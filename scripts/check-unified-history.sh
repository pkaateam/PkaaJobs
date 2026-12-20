#!/usr/bin/env bash
set -euo pipefail
root=$(mktemp -d)
trap 'for dir in "$root"/*; do if [[ -d "$dir" ]]; then git worktree remove "$dir"; fi; done; rmdir "$root"' EXIT
git worktree add --detach "$root/ai" 403983ab0e7defa67589ebfd1825f884ab4cae26
git worktree add --detach "$root/int" 01791d7d5fc5fb8fdc477ceacf39c5995b0180f6
git worktree add --detach "$root/p0" 91cfb9a2a13dcd34568aeeb5a1018c2fe7eaa02c
(cd "$root/ai" && node --test tests/ai-{multilingual-workspace,r0{3,4,5,6}-final-acceptance,r06-integrated-platform}.test.mjs)
(cd "$root/int" && node --test tests/int-r01-master-readiness.test.mjs)
(cd "$root/p0" && node tests/ux-r20-preserved-consent-test.mjs)
# Verify Build 006 source identity after reversing only the staging admission change.
python3 - <<'PY'
from pathlib import Path
import subprocess
path='tests/local-candidate-consent-runtime.mjs'
original=subprocess.check_output(['git','show','1a8f691f7250c3c3683f9a19d4cf80cbee0e16c0:'+path]).decode()
guard="assert.ok((['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)||isUxR20DisposablePush(process.env)),'Unapproved disposable CI branch');"
actual=Path(path).read_text().replace("import {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';\n",'',1).replace(guard,"assert.equal(process.env.GITHUB_REF,'refs/heads/develop/build-006-authentication');",1)
if actual!=original: raise SystemExit('Unexpected consent changes')
PY
node tests/ux-r20-disposable-branch-test.mjs
