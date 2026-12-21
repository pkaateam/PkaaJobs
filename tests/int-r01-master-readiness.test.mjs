import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url),base='403983ab0e7defa67589ebfd1825f884ab4cae26';
const read=p=>readFileSync(new URL(p,root),'utf8');
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
const reg=JSON.parse(read('docs/int-r01-master-integration-readiness.json'));
test('all 101 original master rows and evidence remain ordered and unmodified',()=>{
 const source=git(['show',base+':docs/master-milestone-traceability.md']);
 assert.equal(read('docs/master-milestone-traceability.md'),source);
 const expected=source.split('\n').filter(l=>/^\| \d{3}(?:-[A-F])? \|/.test(l)).map(l=>{const [id,requirement,originalStatus,originalEvidence]=l.split('|').slice(1,5).map(s=>s.trim());return {id,requirement,originalStatus,originalEvidence};});
 assert.equal(expected.length,101);assert.equal(new Set(reg.milestones.map(x=>x.id)).size,101);
 assert.deepEqual(reg.milestones.map(({id,requirement,originalStatus,originalEvidence})=>({id,requirement,originalStatus,originalEvidence})),expected);
 for(const x of reg.milestones){assert.ok(Object.hasOwn(reg.groups,x.group));assert.deepEqual(x.evidenceRefs,reg.groups[x.group].refs);assert.match(x.disposition,/open$/);assert.ok(x.currentReconciliation.length>0);}
});
test('snapshot retains exact evidence, unresolved blockers and overlap limitations',()=>{
 assert.equal(reg.baseline,base);assert.equal(reg.main,'40964a2e3626989644cb0fca312ddcf05b173553');
 assert.equal(new Set(reg.branchSnapshot.map(x=>x.name)).size,reg.branchSnapshot.length);assert.equal(reg.branchSnapshot.length,90);
 const heads=new Map(reg.branchSnapshot.map(x=>[x.name,x.sha]));const evidence=new Map(reg.inspectedEvidence.map(x=>[x.id,x]));
 assert.equal(evidence.size,13);
 for(const e of evidence.values()){assert.equal(e.headAtSnapshot,heads.get(e.name));assert.match(e.sha,/^[0-9a-f]{40}$/);assert.ok(e.runs.every(r=>Number.isSafeInteger(r.id)&&['success','failure','in_progress'].includes(r.status)));}
 for(const m of reg.milestones)for(const id of m.evidenceRefs)assert.ok(evidence.has(id));
 assert.deepEqual(evidence.get('ai').runs.map(x=>x.status),['success','success','success','success']);
 assert.ok(evidence.get('auth').runs.some(x=>x.status==='failure'));assert.ok(evidence.get('ux').runs.some(x=>x.status==='in_progress'));
 assert.equal(evidence.get('language').runs.length,0);
 assert.deepEqual(reg.overlaps.map(x=>[x.id,x.shared]),[['auth',5],['ux',10],['alerts',10],['admin',0],['disputes',0],['rc',32]]);
 assert.equal(reg.overlaps.find(x=>x.id==='rc').lowerBound,true);
});
test('INT-R01 changed exactly four files and its evidence remains intact',()=>{
 const integration='01791d7d5fc5fb8fdc477ceacf39c5995b0180f6';
 const changed=git(['diff','--name-only',base,integration]).trim().split('\n').filter(Boolean).sort();
 assert.deepEqual(changed,['.github/workflows/int-r01-master-readiness.yml','docs/int-r01-master-integration-readiness.json','docs/int-r01-master-integration-readiness.md','tests/int-r01-master-readiness.test.mjs'].sort());
 for(const path of changed){
  if(path==='tests/int-r01-master-readiness.test.mjs') continue;
  assert.equal(read(path),git(['show',integration+':'+path]),path);
 }
 assert.deepEqual(reg.gate,{"productionReady":false,"authoritativeMdmVerified":false,"mainMergeAuthorized":false,"productionDeploymentAuthorized":false,"productionMigrationAuthorized":false,"liveNotificationsAuthorized":false,"externalBillingAuthorized":false,"founderBotRuntimeChangesAuthorized":false,"applicantAssessmentAuthorized":false});
 assert.ok(reg.limits.some(x=>x.includes('MDM')));
});
