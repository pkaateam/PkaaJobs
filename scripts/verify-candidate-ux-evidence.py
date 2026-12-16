"""Verify scoped candidate UX runner evidence against the checked-out commit."""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ('client/proposals/candidate-alert-cloud-client.mjs',
           'client/proposals/candidate-alert-workspace.mjs')
TESTS = ('tests/candidate-alert-workspace-ux.mjs',
         'tests/candidate-alert-summary-ux.mjs',
         'tests/candidate-alert-filter-ux.mjs')
FILES = (*SOURCES, *TESTS, 'tests/candidate-alert-browser-ux.py',
         'scripts/verify-candidate-ux.py')
CHECKS = ['syntax: ' + p for p in (*SOURCES, *TESTS)] + [
    'regression: ' + p for p in TESTS] + ['offline browser']


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def verify(log, revision):
    require(re.fullmatch(r'[a-f0-9]{40}', revision), 'Full revision required')
    require(git('rev-parse', 'HEAD') == revision, 'Revision mismatch')
    records = [line[len('UX_ACCEPTANCE '):] for line in log.splitlines()
               if line.startswith('UX_ACCEPTANCE ')]
    require(len(records) == 1, 'Expected one acceptance record')
    report = json.loads(records[0])
    require(report.get('scope') == 'offline candidate UX component only'
            and report.get('status') == 'passed', 'Scoped acceptance incomplete')
    checks = report.get('checks')
    require(isinstance(checks, list) and len(checks) == len(CHECKS), 'Check inventory mismatch')
    for name, check in zip(CHECKS, checks):
        require(check == {'name': name, 'status': 'passed', 'exit_code': 0},
                'Required check did not pass')
    blobs = report.get('blobs')
    require(isinstance(blobs, dict) and set(blobs) == set(FILES), 'Blob inventory mismatch')
    for path in FILES:
        require(blobs[path] == git('rev-parse', revision + ':' + path),
                'Committed blob mismatch: ' + path)
    print('PASS exact-revision candidate UX evidence: nine checks, seven committed blobs')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('Usage: verify-candidate-ux-evidence.py LOG FULL_REVISION')
    verify(Path(sys.argv[1]).read_text(encoding='utf-8'), sys.argv[2])
