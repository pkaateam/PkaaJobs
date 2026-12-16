import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const parent="e978a9a52a0c29dd2d5a8f56538f8b61e3290084",ux="0cf4049cc0b6df865bab32052f42eb13ae3cc4c3";
const prior=(ref,path)=>execFileSync('git',['show',ref+':'+path],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const read=path=>readFileSync(new URL(path,root),'utf8');
const once=(s,a,b)=>{assert.equal(s.split(a).length,2);return s.replace(a,()=>b);};
const span=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i);return s.slice(i,j);};
test('only accepted UX application tracker deltas are transplanted; all other host bytes remain unchanged',()=>{
 const base=prior(parent,'index.html'),accepted=prior(ux,'index.html');
 const begin=' function displayApplication(',end=' async function reviewUnlinkedCvAttachments';
 let expected=once(base,span(base,begin,end),span(accepted,' function candidateApplicationPageOrdered(',end));
 const line=(s,marker)=>{const matches=s.split('\n').filter(l=>l.includes(marker));assert.equal(matches.length,1,marker);return matches[0];};
 for(const marker of ["let query='/rest/v1/applications?select=id,applicant_id,cover_letter,applied_at,status,","map(row=>displayApplication("])expected=once(expected,line(base,marker),line(accepted,marker));
 const cursor='       cursors[page]=cursor;cursors.length=page+1;\n';
 expected=once(expected,cursor,line(accepted,"if(scope==='mine'&&!candidateApplicationPageOrdered(rows,cursor))")+'\n'+cursor);
 assert.equal(read('index.html'),expected);
});
test('original UX tests and historical AI integrity assertions are unchanged',()=>{
 for(const name of ["employer-application-stage-feedback-ux.py","employer-received-filter-feedback-ux.py","employer-stage-pending-feedback-ux.py","employer-stage-reconciliation-ux.py"])assert.equal(read('tests/'+name),prior(ux,'tests/'+name));
 for(const path of ['tests/ai-r06-final-acceptance.test.mjs','tests/ai-r06-integrated-platform.test.mjs','tests/ai-cross-module-native-browser.mjs','tests/ai-cross-module-auth-runner.mjs','.github/workflows/ai-r06-integrated-regression.yml','docs/ai-r06-final-acceptance.json','client/proposals/candidate-alert-workspace.mjs','client/proposals/candidate-alert-cloud-client.mjs'])assert.equal(read(path),prior(parent,path),path);
});
