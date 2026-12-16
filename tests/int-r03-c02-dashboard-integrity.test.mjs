import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const base='6de01a76f739dd25aee11eab5f08ddf3d0e19c57', accepted='0cf4049cc0b6df865bab32052f42eb13ae3cc4c3';
const root=new URL('../',import.meta.url);
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const read=p=>readFileSync(new URL(p,root),'utf8');
const start=' let candidateDashboardRevision=0;', end=" handle('candidateDashboardRefresh',refreshCandidateDashboard);";
function section(s){assert.equal(s.split(start).length,2);assert.equal(s.split(end).length,2);const i=s.indexOf(start),j=s.indexOf(end,i);assert.ok(j>i);return s.slice(i,j);}
test('native host differs from C01 only by the exact accepted dashboard function',()=>{
 const before=git('show',base+':index.html'), approved=section(git('show',accepted+':index.html'));
 assert.notEqual(section(before),approved);
 assert.equal(read('index.html'),before.replace(section(before),()=>approved));
});
test('three accepted dashboard regression files are byte-identical',()=>{
 for(const p of ["tests/candidate-dashboard-progress-ux.py","tests/candidate-dashboard-navigation-ux.py","tests/candidate-dashboard-history-focus-ux.py"])assert.equal(read(p),git('show',accepted+':'+p));
});
test('historical AI acceptance checks and manifest are unchanged',()=>{
 for(const p of ['tests/ai-r06-final-acceptance.test.mjs','tests/ai-cross-module-auth-runner.test.mjs','docs/ai-r06-final-acceptance.json','.github/workflows/ai-r06-integrated-regression.yml'])assert.equal(read(p),git('show',base+':'+p));
});
