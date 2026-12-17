import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const parent='9ae7a04d6aabd4ab3829135739ec1f26d8613220';
const read=path=>readFileSync(new URL(path,root),'utf8');
const prior=path=>execFileSync('git',['show',parent+':'+path],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const span=s=>{const a=s.indexOf(' let notificationPreferenceRevision='),b=s.indexOf(' let employerDashboardRevision=',a);assert.ok(a>=0&&b>a);return s.slice(a,b);};
test('C17 host changes remain confined to notification preference operation lifecycle',()=>{
 const original=prior('index.html'),current=read('index.html');
 assert.notEqual(span(current),span(original));
 assert.equal(current.replace(span(current),()=>span(original)),original);
 assert.match(span(current),/notificationPreferenceOperation/);
 assert.match(span(current),/finally\{if\(notificationPreferenceOperation===operation\)notificationPreferenceOperation=null;/);
 assert.ok(current.includes('const candidateCloudAlertsReleased=false;'));
});
test('historical acceptance inputs remain byte identical',()=>{
 for(const path of ['tests/int-r03-c16-source.test.mjs','tests/int-r03-c16-r01-source.test.mjs','tests/int-r03-c16-r01-history-lifecycle.py','tests/employer-application-stage-feedback-ux.py','tests/employer-received-filter-feedback-ux.py','tests/employer-stage-pending-feedback-ux.py','tests/employer-stage-reconciliation-ux.py','.github/workflows/int-r03-c16-r01-history-reconciliation.yml','tests/ai-cross-module-auth-runner.mjs','tests/ai-cross-module-native-browser.mjs','client/proposals/candidate-alert-workspace.mjs','client/proposals/candidate-alert-cloud-client.mjs'])assert.equal(read(path),prior(path),path);
});
