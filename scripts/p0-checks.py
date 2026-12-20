"""Fail closed on missing, stale, skipped or failed staging checks. Requires GitHub CLI."""
import json,subprocess,sys

def read(*args):
    return subprocess.check_output(args,text=True).strip()

repo='pkaateam/PkaaJobs'
branch='staging/unified-acceptance'
sha=read('git','rev-parse','HEAD')
expected={'auth-verification':3,'candidate-ux-integrated':1,'exact-layout-acceptance':1,
          'ux-r58-int-r01-authoritative-recovery':3,'local-acceptance-runtime':1,
          'can-r07-integrated-acceptance':3,'can-r07-native-auth':1}

def api(path):
    return json.loads(read('gh','api','repos/'+repo+'/'+path))

runs=api('actions/runs?event=push&head_sha='+sha+'&per_page=100')['workflow_runs']
ok=True
for name,count in expected.items():
    relevant=[r for r in runs if r['head_branch']==branch and r['head_sha']==sha
              and r['path']=='.github/workflows/'+name+'.yml']
    if not relevant:
        print(name,'missing')
        ok=False
        continue
    run=max(relevant,key=lambda r:r['id'])
    jobs=api('actions/runs/'+str(run['id'])+'/jobs?filter=latest')['jobs']
    passed=sum(j['conclusion']=='success' and j['head_sha']==sha for j in jobs)
    print(name,passed,'/',count,run['html_url'])
    ok &= passed==len(jobs)==count and run['conclusion']=='success'
if not ok or api('git/ref/heads/'+branch)['object']['sha']!=sha:
    sys.exit('HOLD — unresolved checks or branch changed')
print('All staging checks passed at',sha)
