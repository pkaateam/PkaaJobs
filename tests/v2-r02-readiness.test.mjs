import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {readInputs,validateManifest,inspectPair,evaluate} from '../scripts/v2-r02-merge-readiness.mjs';

const [manifest, prior]=readInputs();
const snapshot=JSON.parse(readFileSync(new URL('../docs/v2-r02-merge-snapshot.json',import.meta.url),'utf8'));
const check=(mutate)=>{const m=structuredClone(manifest);mutate(m);assert.throws(()=>validateManifest(m,prior));};
test('accepts pinned scoped evidence with all release and live gates closed',()=>validateManifest(manifest,prior));
test('rejects replacing accepted UX or AI pin with a newer unaccepted revision',()=>{
  check(m=>m.pins.ux.sha=m.pins.homepage.sha);
  check(m=>m.pins.ai.sha=m.pins.auth.sha);
});
test('rejects missing, failed, unrelated, or duplicate CI evidence',()=>{
  check(m=>m.ci.pop());
  check(m=>m.ci[0].jobs[0].conclusion='failure');
  check(m=>m.ci[0].runHeadSha=m.pins.auth.sha);
  check(m=>m.ci.push(m.ci[0]));
  check(m=>m.ci[0].jobs.push(m.ci[0].jobs[0]));
});
test('rejects release authorization and removal of a required pair',()=>{
  for(const name of Object.keys(manifest.gate))check(m=>m.gate[name]=true);
  check(m=>m.pairs.pop());
});
test('native Git simulation reproduces all pinned pair findings without touching refs or worktree',()=>{
  const report=evaluate(manifest,prior);
  assert.deepEqual(report,snapshot);
  assert.equal(report.pairs.filter(x=>x.mergeStatus==='conflicted').length,7);
  assert.equal(new Set(report.pairs.flatMap(x=>x.conflicts)).size,15);
  const advisor=report.pairs.find(x=>x.left==='ai'&&x.right==='advisor');
  assert.equal(advisor.rightOnlyCommits,0);
  assert.equal(advisor.mergeStatus,'textually-clean');
});
test('separates identical independent changes from real content conflicts using synthetic commits',t=>{
  const d=mkdtempSync(join(tmpdir(),'pkajobs-readiness-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd:d,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-q','-b','base');
  git('config','user.name','Synthetic Test');git('config','user.email','synthetic@example.invalid');
  const put=(file,text)=>writeFileSync(join(d,file),text+'\n');
  const commit=(message)=>{git('add','.');git('commit','-qm',message);return git('rev-parse','HEAD');};
  put('conflict.txt','base');put('identical.txt','old');const base=commit('base');
  git('switch','-qc','left');put('conflict.txt','left');put('identical.txt','same');const left=commit('left');
  git('switch','-qc','right',base);put('conflict.txt','right');put('identical.txt','same');const right=commit('right');
  const r=inspectPair(left,right,d);
  assert.equal(r.mergeStatus,'conflicted');
  assert.deepEqual(r.conflicts,['conflict.txt']);
  assert.deepEqual(r.commonChanges,[{path:'conflict.txt',classification:'divergent'},{path:'identical.txt',classification:'identical'}]);
  assert.equal(git('rev-parse','HEAD'),right);assert.equal(git('status','--porcelain'),'');
});
