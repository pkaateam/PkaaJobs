import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const prior = JSON.parse(read('docs/int-r01-master-integration-readiness.json'));
const ledger = JSON.parse(read('docs/v2-r01-master-baseline-reconciliation.json'));
const roadmap = read('docs/master-milestone-traceability.md');
const sha = s => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s);
const unique = a => new Set(a).size === a.length;
const pct = (n,d) => Number((n*100/d).toFixed(2));
const jobs = e => e.runs.flatMap(r => r.jobs);

function validate(reg) {
  const original = roadmap.split('\n').filter(l=>/^\| \d{3}(?:-[A-F])? \|/.test(l)).map(l=>{
    const [id,requirement,originalStatus,originalEvidence]=l.split('|').slice(1,5).map(s=>s.trim());
    return {id,requirement,originalStatus,originalEvidence};
  });
  assert.equal(original.length,101);
  assert.equal(reg.reviewBase,'01791d7d5fc5fb8fdc477ceacf39c5995b0180f6');
  assert.equal(reg.acceptedAIBaseline,prior.baseline);
  assert.equal(reg.main,prior.main);
  assert.deepEqual(reg.milestones.map(({id,requirement,originalStatus,originalEvidence})=>({id,requirement,originalStatus,originalEvidence})),original);
  assert.ok(unique(reg.milestones.map(m=>m.id)));
  const heads=new Map(reg.branchSnapshot.map(b=>[b.name,b.sha]));
  assert.ok(unique(reg.branchSnapshot.map(b=>b.name)));
  assert.equal(heads.size,reg.metrics.branchHeads);
  assert.equal(heads.get('main'),reg.main);
  for(const b of reg.branchSnapshot)assert.ok(sha(b.sha));
  for(const b of prior.branchSnapshot)assert.ok(heads.has(b.name));
  const evidence=new Map(reg.evidence.map(e=>[e.id,e]));
  assert.ok(unique(reg.evidence.map(e=>e.id)));
  assert.equal(evidence.size,reg.metrics.inspectedHeads);
  const runs=reg.evidence.flatMap(e=>e.runs);
  const jobList=runs.flatMap(r=>r.jobs);
  assert.ok(unique(runs.map(r=>r.id)));
  assert.ok(unique(jobList.map(j=>j.id)));
  assert.equal(runs.length,reg.metrics.exactRuns);
  assert.equal(jobList.length,reg.metrics.observedJobs);
  assert.equal(jobList.length,reg.metrics.uniqueJobs);
  for(const e of reg.evidence){
    assert.equal(e.sha,heads.get(e.branch));
    for(const run of e.runs) {
      assert.equal(run.exactHeadSha,e.sha);
      assert.ok(Number.isSafeInteger(run.id));
      assert.ok(run.jobs.length>0);
      for(const j of run.jobs)assert.ok(Number.isSafeInteger(j.id)&&j.name);
    }
    if(e.scopeStatus==='observed-passing-scoped-ci'){
      assert.ok(e.runs.length);
      assert.ok(e.runs.every(r=>r.status==='completed'&&r.conclusion==='success'));
      assert.ok(jobs(e).every(j=>j.status==='completed'&&j.conclusion==='success'));
    } else if(e.scopeStatus==='no-exact-push-ci-returned') assert.equal(e.runs.length,0);
  }
  const ids=new Set(original.map(m=>m.id));
  for(const [i,m] of reg.milestones.entries()){
    const old=prior.milestones[i];
    assert.equal(m.group,old.group);
    assert.equal(m.disposition,old.disposition);
    assert.equal(m.historicalReconciliation,old.currentReconciliation);
    assert.ok(['partial-scoped','not-established'].includes(m.masterStatus));
    assert.equal(m.masterStatus,old.disposition.startsWith('not established')?'not-established':'partial-scoped');
    assert.ok(unique(m.evidenceRefs)&&m.evidenceRefs.length&&old.evidenceRefs.every(ref=>m.evidenceRefs.includes(ref)));
    for(const ref of m.evidenceRefs)assert.ok(evidence.has(ref));
    assert.ok(['P0','P1','P2'].includes(m.priority));
    assert.ok(m.nextAction&&m.currentReconciliation);
    for(const dep of m.planningDependencies)assert.ok(ids.has(dep)&&dep!==m.id);
  }
  for(const decision of Object.values(reg.scopedDecisions)){
    const e=evidence.get(decision.ref);
    assert.equal(decision.decision,'passed');
    assert.equal(e.scopeStatus,'observed-passing-scoped-ci');
    assert.equal(jobs(e).length,decision.mandatoryJobs);
    assert.ok(jobs(e).every(j=>j.conclusion==='success'));
  }
  const ux=reg.scopedDecisions.ux;
  assert.equal(ux.manifest.revision,evidence.get('ux').sha);
  assert.equal(ux.manifest.scenarios,144);
  assert.equal(ux.manifest.inputHashes,52);
  assert.equal(ux.manifest.status,'passed');
  assert.match(ux.manifest.scope,/offline/);
  for(const [ref,decision] of [['ux',ux],['auth',reg.scopedDecisions.auth]]){
    assert.ok(jobs(evidence.get(ref)).some(j=>j.id===decision.runtimeJob&&j.name==='runtime'));
  }
  assert.ok(jobs(evidence.get('ux')).some(j=>j.id===ux.hostManifestJob&&j.name==='candidate-ux-integrated'));
  assert.equal(reg.scopedDecisions.auth.priorFailedJob,152335279714);
  const partial=reg.milestones.filter(m=>m.masterStatus==='partial-scoped').length;
  const ne=reg.milestones.length-partial;
  assert.deepEqual([reg.metrics.denominator,reg.metrics.mapped,reg.metrics.partialScoped,reg.metrics.notEstablished,reg.metrics.masterAccepted],[101,101,partial,ne,0]);
  assert.deepEqual([reg.metrics.traceabilityPercent,reg.metrics.partialScopedPercent,reg.metrics.notEstablishedPercent,reg.metrics.masterAcceptedPercent],[100,pct(partial,101),pct(ne,101),0]);
  for(const [name,bucket] of Object.entries(reg.metrics.groups)){
    const rows=reg.milestones.filter(m=>m.group===name);
    const p=rows.filter(m=>m.masterStatus==='partial-scoped').length;
    assert.deepEqual(bucket,{total:rows.length,partialScoped:p,notEstablished:rows.length-p,masterAccepted:0});
  }
  assert.equal(Object.values(reg.metrics.groups).reduce((sum,g)=>sum+g.total,0),101);
  assert.deepEqual(reg.gate,prior.gate);
  assert.ok(Object.values(reg.gate).every(v=>v===false));
  assert.equal(reg.masterReleaseStatus,'not-ready');
  assert.equal(reg.reviewStatus,'scoped-reconciliation-accepted');
  assert.equal(reg.closureEvidence.acceptedRevision,'26f2231ee22038d1882197dc9f12113846c20d44');
  assert.equal(reg.closureEvidence.workflowRun,49686676931);
  assert.equal(reg.closureEvidence.job,153049650726);
  assert.equal(reg.closureEvidence.conclusion,'success');
  assert.deepEqual([reg.closureEvidence.testsPassed,reg.closureEvidence.testsFailed],[6,0]);
  assert.match(reg.closureEvidence.scope,/reconciliation/);
  assert.ok(reg.limits.some(x=>x.includes('MDM')));
}

test('preserves all 101 original master requirements and history with exact revision evidence and conservative coverage',()=>validate(ledger));
test('rejects duplicate or missing original requirements',()=>{
  let changed=structuredClone(ledger);
  changed.milestones[1]=changed.milestones[0];
  assert.throws(()=>validate(changed));
  changed=structuredClone(ledger);
  changed.milestones.pop();
  assert.throws(()=>validate(changed));
});
test('rejects unbound or ambiguous workflow evidence',()=>{
  const changed=structuredClone(ledger);
  changed.evidence.find(e=>e.runs.length).runs[0].exactHeadSha='0'.repeat(40);
  assert.throws(()=>validate(changed));
});
test('rejects a missing or failed mandatory job',()=>{
  let changed=structuredClone(ledger);
  changed.evidence.find(e=>e.id==='ux').runs[0].jobs.pop();
  assert.throws(()=>validate(changed));
  changed=structuredClone(ledger);
  changed.evidence.find(e=>e.id==='auth').runs[0].jobs[0].conclusion='failure';
  assert.throws(()=>validate(changed));
});
test('rejects duplicate-count inflation or inferred full acceptance',()=>{
  const changed=structuredClone(ledger);
  changed.metrics.masterAccepted=1;
  assert.throws(()=>validate(changed));
});
test('rejects production authorization or master status escalation',()=>{
  const changed=structuredClone(ledger);
  changed.gate.productionDeploymentAuthorized=true;
  assert.throws(()=>validate(changed));
});
