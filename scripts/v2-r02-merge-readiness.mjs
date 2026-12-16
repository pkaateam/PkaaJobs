// Read-only integration assessment: no checkout, merge commit, ref update,
// database, service, or deployment. merge-tree writes only local Git objects.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SHA = /^[0-9a-f]{40}$/;
const PIN_IDS = ['ai','auth','ux','alerts','admin','advisor','disputes','cvReal','build007','r01','int03a','homepage'];
const REQUIRED = {ai:6,auth:5,ux:6,alerts:5,admin:2,advisor:3,disputes:2,cvReal:1,r01:1,int03a:1,homepage:1};
const GATES = ['combinedRuntimeVerified','authoritativeMdmVerified','productionAuthorized','mergeToMain','productionMigrations','liveNotifications','livePayments','founderBotRuntimeChanges','additionalInfrastructureCostAuthorized'];
export const PAIRS = [['ai','auth'],['ai','ux'],['auth','ux'],['ai','alerts'],['ux','alerts'],['auth','alerts'],['ai','admin'],['ai','advisor'],['ai','disputes'],['ux','cvReal'],['auth','build007'],['ux','homepage'],['r01','int03a']];

function git(args, cwd = ROOT, allowed = [0]) {
  const r = spawnSync('git', args, {cwd, encoding:'utf8', maxBuffer:32*1024*1024});
  if (r.error || !allowed.includes(r.status)) throw new Error(`git ${args[0]} failed: ${r.error?.message || r.stderr || r.status}`);
  return r;
}
function tree(sha, cwd) {
  const items = git(['ls-tree','-r','-z',sha], cwd).stdout.split('\0').filter(Boolean);
  return new Map(items.map(line => {
    const i = line.indexOf('\t');
    assert.ok(i > 0, 'invalid Git tree');
    return [line.slice(i+1),line.slice(0,i)];
  }));
}

export function validateManifest(m, prior) {
  assert.equal(m.version,1);
  assert.equal(m.milestone,'V2-R02');
  assert.equal(m.status,'readiness-review-only');
  assert.deepEqual(Object.keys(m.pins).sort(), PIN_IDS.slice().sort());
  assert.deepEqual(m.pairs, PAIRS);
  assert.match(m.mainAtSnapshot,SHA);
  assert.equal(m.baseRevision,m.pins.r01.sha);
  assert.equal(m.pins.ai.sha,prior.acceptedAIBaseline);
  assert.equal(prior.milestones.length,101);
  assert.equal(new Set(prior.milestones.map(x=>x.id)).size,101);
  for (const [id,p] of Object.entries(m.pins)) {
    assert.match(p.sha,SHA);
    assert.match(p.branch,/^develop\//);
    const existing=prior.evidence.find(e=>e.id===id);
    if(existing) {
      assert.equal(p.sha,existing.sha);
      assert.equal(p.branch,existing.branch);
    }
  }
  assert.deepEqual(m.expectedJobs,REQUIRED);
  const seenRuns=new Set(), seenJobs=new Set(), counts={};
  for(const r of m.ci) {
    assert.ok(Object.hasOwn(REQUIRED,r.id),'unexpected CI workstream');
    assert.equal(r.runHeadSha,m.pins[r.id].sha,'run not bound to exact pinned revision');
    assert.equal(r.runStatus,'completed');
    assert.equal(r.runConclusion,'success');
    assert.ok(Number.isSafeInteger(r.run)&&r.run>0&&!seenRuns.has(r.run));
    seenRuns.add(r.run);
    assert.ok(r.jobs.length>0);
    for(const j of r.jobs) {
      assert.ok(Number.isSafeInteger(j.id)&&j.id>0&&!seenJobs.has(j.id));
      seenJobs.add(j.id);
      assert.equal(j.status,'completed');
      assert.equal(j.conclusion,'success');
      assert.ok(j.name);
      counts[r.id]=(counts[r.id]||0)+1;
    }
  }
  assert.deepEqual(counts,REQUIRED);
  assert.deepEqual(Object.keys(m.gate).sort(), GATES.slice().sort());
  for (const name of GATES) assert.equal(m.gate[name],false,`gate ${name} must remain closed`);
  assert.ok(m.blocked.length>=5);
}

export function inspectPair(left, right, cwd=ROOT) {
  assert.match(left,SHA); assert.match(right,SHA);
  const bases=git(['merge-base','--all',left,right],cwd).stdout.trim().split('\n').sort();
  assert.ok(bases.every(b=>SHA.test(b)),'no valid merge base');
  const counts=git(['rev-list','--left-right','--count',left+'...'+right],cwd).stdout.trim().split(/\s+/).map(Number);
  // Only use one actual base to classify shared changes. Multiple bases are
  // explicitly unknown rather than selecting a misleading one.
  let commonChanges=null, leftChanged=null, rightChanged=null;
  if(bases.length===1) {
    const a=tree(left,cwd), b=tree(right,cwd), base=tree(bases[0],cwd);
    const paths=[...new Set([...a.keys(),...b.keys(),...base.keys()])].sort();
    leftChanged=0; rightChanged=0; commonChanges=[];
    for(const p of paths) {
      const l=a.get(p),r=b.get(p),o=base.get(p);
      const lc=l!==o,rc=r!==o;
      leftChanged+=Number(lc); rightChanged+=Number(rc);
      if(lc&&rc) commonChanges.push({path:p,classification:l===r?'identical':!l||!r?'delete-modify':!o?'add-add':'divergent'});
    }
  }
  // Native Git merge simulation (including rename and content conflict checks).
  // --no-messages -z provides machine-readable tree ID followed by conflict paths.
  const result=git(['merge-tree','--write-tree','--name-only','--no-messages','-z',left,right],cwd,[0,1]);
  const tokens=result.stdout.split('\0').filter(Boolean);
  assert.match(tokens.shift()||'',SHA,'invalid merge-tree output');
  const conflicts=[...new Set(tokens)].sort();
  if(result.status===0) assert.equal(conflicts.length,0);
  else assert.ok(conflicts.length>0,'merge returned a conflict without identifiable paths');
  return {bases,leftOnlyCommits:counts[0],rightOnlyCommits:counts[1],leftChanged,rightChanged,commonChanges,mergeStatus:result.status===0?'textually-clean':'conflicted',conflicts};
}

export function evaluate(m, prior, cwd=ROOT) {
  validateManifest(m,prior);
  const before=git(['rev-parse','HEAD'],cwd).stdout;
  const refs=git(['for-each-ref','--format=%(refname) %(objectname)'],cwd).stdout;
  const status=git(['status','--porcelain=v1','-z'],cwd).stdout;
  for (const p of Object.values(m.pins)) git(['cat-file','-e',p.sha+'^{commit}'],cwd);
  const pairs=m.pairs.map(([a,b])=>({left:a,right:b,...inspectPair(m.pins[a].sha,m.pins[b].sha,cwd)}));
  assert.equal(git(['rev-parse','HEAD'],cwd).stdout,before,'HEAD changed');
  assert.equal(git(['for-each-ref','--format=%(refname) %(objectname)'],cwd).stdout,refs,'refs changed');
  assert.equal(git(['status','--porcelain=v1','-z'],cwd).stdout,status,'worktree changed');
  return {version:1,milestone:m.milestone,masterRequirements:prior.milestones.length,ciJobs:m.ci.reduce((n,r)=>n+r.jobs.length,0),pairCount:pairs.length,pairs,gate:m.gate,disposition:'integration-not-authorized-by-this-review'};
}

export function readInputs(cwd=ROOT) {
  return [JSON.parse(readFileSync(resolve(cwd,'docs/v2-r02-readiness.json'),'utf8')),JSON.parse(readFileSync(resolve(cwd,'docs/v2-r01-master-baseline-reconciliation.json'),'utf8'))];
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const report=evaluate(...readInputs());
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
}
