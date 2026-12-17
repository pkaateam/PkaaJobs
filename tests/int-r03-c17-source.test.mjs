import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const parent='9ae7a04d6aabd4ab3829135739ec1f26d8613220';
const read=path=>readFileSync(new URL(path,root),'utf8');
const revision=(sha,path)=>execFileSync('git',['show',sha+':'+path],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const prior=path=>revision(parent,path);
const acceptedUX='465e3c6f281fbccf5c891dd8fc1d3fe5249d7364';
const historySpan=s=>{const a=s.indexOf(' async function openApplicationHistory('),b=s.indexOf(' function clearCandidateHistoryIfRevoked(',a);assert.ok(a>=0&&b>a);return s.slice(a,b);};
const span=s=>{const a=s.indexOf(' let notificationPreferenceRevision='),b=s.indexOf(' let employerDashboardRevision=',a);assert.ok(a>=0&&b>a);return s.slice(a,b);};
test('C17 host changes remain confined to preference lifecycle and exact accepted UX history reconciliation',()=>{
 const original=prior('index.html'),current=read('index.html');
 assert.notEqual(span(current),span(original));
 assert.equal(historySpan(current),historySpan(revision(acceptedUX,'index.html')));
 assert.notEqual(historySpan(current),historySpan(original));
 assert.equal(current.replace(span(current),()=>span(original)).replace(historySpan(current),()=>historySpan(original)),original);
 assert.match(span(current),/notificationPreferenceOperation/);
 assert.match(span(current),/finally\{if\(notificationPreferenceOperation===operation\)notificationPreferenceOperation=null;/);
 assert.ok(current.includes('const candidateCloudAlertsReleased=false;'));
});
test('historical acceptance inputs remain byte identical',()=>{
 for(const path of ['tests/int-r03-c16-source.test.mjs','tests/int-r03-c16-r01-source.test.mjs','tests/int-r03-c16-r01-history-lifecycle.py','tests/employer-application-stage-feedback-ux.py','tests/employer-received-filter-feedback-ux.py','tests/employer-stage-pending-feedback-ux.py','tests/employer-stage-reconciliation-ux.py','.github/workflows/int-r03-c16-r01-history-reconciliation.yml','tests/ai-cross-module-auth-runner.mjs','tests/ai-cross-module-native-browser.mjs','tests/ai-candidate-native-browser.mjs','tests/ai-local-auth-acceptance.mjs','client/proposals/candidate-alert-workspace.mjs','client/proposals/candidate-alert-cloud-client.mjs'])assert.equal(read(path),prior(path),path);
});
