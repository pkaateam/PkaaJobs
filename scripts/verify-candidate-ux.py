"""Run scoped candidate UX acceptance with existing local Node and Chromium tooling."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ('client/proposals/candidate-alert-cloud-client.mjs',
           'client/proposals/candidate-alert-workspace.mjs')
NODE_TESTS = ('tests/candidate-alert-workspace-ux.mjs',
              'tests/candidate-alert-summary-ux.mjs',
              'tests/candidate-alert-filter-ux.mjs')
BROWSER = 'tests/candidate-alert-browser-ux.py'
RUNNER = 'scripts/verify-candidate-ux.py'
FILES = (*SOURCES, *NODE_TESTS, BROWSER, RUNNER)


def inventory():
    result = {}
    for name in FILES:
        data = (ROOT / name).read_bytes()
        result[name] = hashlib.sha1(b'blob ' + str(len(data)).encode('ascii') + b'\0' + data).hexdigest()
    return result


def main():
    report = {'scope': 'offline candidate UX component only', 'status': 'incomplete', 'checks': []}
    try:
        report['blobs'] = inventory()
        steps = [('syntax: ' + name, ['node', '--check', name], 30) for name in (*SOURCES, *NODE_TESTS)]
        steps += [('regression: ' + name, ['node', name], 60) for name in NODE_TESTS]
        steps.append(('offline browser', [sys.executable, BROWSER], 240))
        for label, command, timeout in steps:
            print('RUN ' + label, flush=True)
            check = {'name': label, 'status': 'failed'}
            report['checks'].append(check)
            result = subprocess.run(command, cwd=ROOT, timeout=timeout, check=False)
            check['exit_code'] = result.returncode
            if result.returncode != 0:
                return 1
            check['status'] = 'passed'
        if inventory() != report['blobs']:
            raise RuntimeError('Input files changed during acceptance')
        report['status'] = 'passed'
        return 0
    except (OSError, subprocess.TimeoutExpired, RuntimeError) as exc:
        report['error'] = type(exc).__name__
        return 1
    finally:
        print('UX_ACCEPTANCE ' + json.dumps(report, sort_keys=True), flush=True)


if __name__ == '__main__':
    sys.exit(main())
