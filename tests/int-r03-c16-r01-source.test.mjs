import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const parent="7df4cbebe089bd3b4fecd6e32840186fee343877",ux="0cf4049cc0b6df865bab32052f42eb13ae3cc4c3";
const prior=(ref,path)=>execFileSync('git',['show',ref+':'+path],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const read=path=>readFileSync(new URL(path,root),'utf8');
const once=(s,a,b)=>{assert.equal(s.split(a).length,2);return s.replace(a,()=>b);};
const span=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i);return s.slice(i,j);};
test('exact accepted history lifecycle and event bindings are the only new host deltas',()=>{
 const base=prior(parent,'index.html'),accepted=prior(ux,'index.html');
 const a=" async function openApplicationHistory(",b=" handle('cloudHistory',()=>openApplicationHistory());";
 const anchor=" window.addEventListener('pkaa-business-auth-change',syncCandidateNotificationIdentity);",events="\n window.addEventListener('pkaa-business-reset',()=>clearCandidateHistoryIfRevoked(true));\n window.addEventListener('pkaa-business-auth-change',()=>clearCandidateHistoryIfRevoked());";
 assert.ok(accepted.includes(anchor+events));
 const expected=once(once(base,span(base,a,b),span(accepted,a,b)),anchor,anchor+events);
 assert.equal(read('index.html'),expected);
});
test('all four original UX regressions and previous integrity checks remain intact',()=>{
 for(const path of ['tests/employer-application-stage-feedback-ux.py','tests/employer-received-filter-feedback-ux.py','tests/employer-stage-pending-feedback-ux.py','tests/employer-stage-reconciliation-ux.py']){
  assert.equal(read(path),prior(ux,path),path);
  assert.equal(read(path),prior(parent,path),path);
 }
 for(const path of ['tests/int-r03-c16-source.test.mjs','tests/ai-r06-final-acceptance.test.mjs','tests/ai-r06-integrated-platform.test.mjs','tests/ai-cross-module-auth-runner.mjs','tests/ai-cross-module-native-browser.mjs','.github/workflows/ai-r06-integrated-regression.yml','.github/workflows/int-r03-c16-authenticated-runtime.yml','docs/ai-r06-final-acceptance.json','client/proposals/candidate-alert-workspace.mjs','client/proposals/candidate-alert-cloud-client.mjs'])assert.equal(read(path),prior(parent,path),path);
});
