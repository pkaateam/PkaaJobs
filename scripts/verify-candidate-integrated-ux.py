"""UX-R18: require the entire offline UX scenario inventory and committed inputs."""
import hashlib
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LOCALES=('en','km','zh-Hans')
HOST_TESTS=(
 'tests/candidate-alert-host-layout-ux.py',
 'tests/candidate-alert-host-interactions-ux.py',
 'tests/candidate-alert-keyboard-ux.py',
 'tests/candidate-alert-draft-ux.py',
 'tests/candidate-alert-dialog-ux.py',
 'tests/candidate-alert-review-ux.py',
 'tests/candidate-alert-operation-ux.py',
 'tests/candidate-alert-contrast-ux.py',
 'tests/candidate-alert-validation-ux.py',
 'tests/candidate-alert-form-context-ux.py',
 'tests/candidate-alert-change-review-ux.py',
 'tests/candidate-dashboard-progress-ux.py',
 'tests/candidate-profile-skills-ux.py',
 'tests/candidate-career-preferences-ux.py',
 'tests/candidate-application-draft-ux.py',
 'tests/candidate-draft-action-guidance-ux.py',
 'tests/candidate-saved-draft-guidance-ux.py',
 'tests/candidate-draft-restore-ux.py',
 'tests/candidate-vacancy-switch-ux.py',
 'tests/candidate-draft-lifecycle-ux.py',
 'tests/candidate-private-pdf-guidance-ux.py',
 'tests/candidate-translation-guidance-ux.py',
 'tests/candidate-tool-navigation-ux.py',
 'tests/candidate-import-guidance-ux.py',
 'tests/candidate-shared-vacancy-region-ux.py',
 'tests/candidate-preference-localization-ux.py',
 'tests/candidate-vacancy-pagination-ux.py',
 'tests/candidate-vacancy-matching-ux.py',
 'tests/candidate-vacancy-salary-ux.py',
 'tests/candidate-dashboard-navigation-ux.py',
 'tests/candidate-dashboard-history-focus-ux.py',
 'tests/candidate-local-application-history-ux.py',
 'tests/employer-dashboard-history-focus-ux.py',
 'tests/employer-company-workspace-selection-ux.py',
 'tests/employer-vacancy-status-ux.py',
 'tests/employer-job-posting-feedback-ux.py',
 'tests/employer-application-stage-feedback-ux.py',
 'tests/employer-received-filter-feedback-ux.py',
 'tests/employer-stage-pending-feedback-ux.py',
 'tests/employer-stage-reconciliation-ux.py',
)
FILES=(
 'index.html',
 'client/proposals/candidate-alert-cloud-client.mjs',
 'client/proposals/candidate-alert-workspace.mjs',
 'tests/candidate-alert-workspace.mjs',
 'tests/candidate-alert-workspace-ux.mjs',
 'tests/candidate-alert-summary-ux.mjs',
 'tests/candidate-alert-filter-ux.mjs',
 'tests/candidate-alert-browser-ux.py',
 *HOST_TESTS,
 'scripts/verify-candidate-ux.py',
 'scripts/verify-candidate-ux-evidence.py',
 'scripts/verify-candidate-integrated-ux.py',
 '.github/workflows/candidate-ux-integrated.yml',
)

def require(condition,message):
    if not condition:
        raise ValueError(message)

def git(*args):
    return subprocess.check_output(['git',*args],cwd=ROOT,text=True).strip()

def expected():
    return Counter(
        [f'UX-R06 {w}px {lang}' for w in (320,390,1440) for lang in LOCALES]
        +[f'UX-R10 {w}px {lang}' for w in (320,390,1440) for lang in LOCALES]
        +[f'UX-R{r} {lang}' for r in range(11,17) for lang in LOCALES]
        +[f'UX-R17 {lang} forced-colors={mode}' for lang in LOCALES for mode in ('False','True')]
        +[f'UX-R{r} {lang}' for r in (22,23,24,26,28,29,30,31,32,33,34,35,36,37,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58) for lang in LOCALES]
    )

def scenarios(component,host):
    return Counter(m.group(1) for line in (component+'\n'+host).splitlines()
                   if (m:=re.fullmatch(r'PASS (UX-R(?:06|10|11|12|13|14|15|16|17|22|23|24|26|28|29|30|31|32|33|34|35|36|37|39|40|41|42|43|44|45|46|47|48|49|50|51|52|53|54|55|56|57|58) [^:]+): .+',line)))

def verify(component,host,revision):
    require(re.fullmatch(r'[0-9a-f]{40}',revision) and git('rev-parse','HEAD')==revision,'Exact revision mismatch')
    require(scenarios(component,host)==expected(),'Browser scenario inventory missing, duplicate or unexpected')
    require(sum(1 for line in host.splitlines() if line.startswith('PASS gated candidate alert workspace:'))==1,'Original workspace evidence missing or duplicate')
    require(not any(line.startswith('Traceback (most recent call last):') for line in (component+'\n'+host).splitlines()),'Traceback in acceptance log')
    blobs={}
    for name in FILES:
        data=(ROOT/name).read_bytes()
        actual=hashlib.sha1(b'blob '+str(len(data)).encode('ascii')+b'\0'+data).hexdigest()
        require(actual==git('rev-parse',revision+':'+name),'Committed input mismatch: '+name)
        blobs[name]=actual
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    require(html.count('const candidateCloudAlertsReleased=false;')==1,'Protected alert release flag changed')
    require('const candidateCloudAlertsReleased=true;' not in html,'Unexpected enabled alert release flag')
    report={'scope':'offline component and reconstructed host only','revision':revision,'scenarios':sum(expected().values()),'blobs':blobs,'status':'passed'}
    print('UX_INTEGRATED_ACCEPTANCE '+json.dumps(report,sort_keys=True),flush=True)

if __name__=='__main__':
    if len(sys.argv)!=4:
        sys.exit('Usage: verify-candidate-integrated-ux.py COMPONENT_LOG HOST_LOG FULL_REVISION')
    verify(Path(sys.argv[1]).read_text(encoding='utf-8'),Path(sys.argv[2]).read_text(encoding='utf-8'),sys.argv[3])
