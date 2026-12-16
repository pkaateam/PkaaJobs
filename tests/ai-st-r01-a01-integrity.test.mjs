import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trimEnd();
const m=JSON.parse(read('docs/ai-st-r01-a01-integration.json'));
const base='403983ab0e7defa67589ebfd1825f884ab4cae26',candidate='8d9449ed3d5899b818ffc02c6ab625502cdad995';
const digest=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const paths=(a,b)=>git('diff','--name-only',a,b).split('\n').filter(Boolean).sort();
const head=git('rev-parse','HEAD');
test('exact candidate ancestry and reviewed file inventory remain intact',()=>{
 assert.equal(m.acceptedAiRevision,base);assert.equal(m.candidateRevision,candidate);
 execFileSync('git',['merge-base','--is-ancestor',base,candidate],{cwd:root});
 execFileSync('git',['merge-base','--is-ancestor',candidate,head],{cwd:root});
 assert.deepEqual(paths(base,candidate),m.candidateDeltaPaths);
 assert.deepEqual(paths(candidate,head),m.remediationPaths);
 for(const p of m.candidateDeltaPaths)assert.equal(digest(read(p)),git('rev-parse',candidate+':'+p),p);
});
test('only the exact 43 additive alert host lines differ from accepted AI-R06',()=>{
 const bytes=read('index.html');
 assert.equal(digest(bytes),m.host.candidateBlob);
 assert.equal(git('rev-parse',base+':index.html'),m.host.historicalBlob);
 assert.equal(git('rev-parse',candidate+':index.html'),m.host.candidateBlob);
 assert.equal(m.host.additions.length,43);
 const lines=bytes.toString('utf8').split('\n');
 let previous=0;
 for(const {line,text} of m.host.additions){assert.ok(Number.isSafeInteger(line)&&line>previous);assert.equal(lines[line-1],text);previous=line;}
 for(const {line} of [...m.host.additions].reverse())lines.splice(line-1,1);
 assert.equal(digest(Buffer.from(lines.join('\n'))),m.host.historicalBlob);
 assert.equal((bytes.toString().match(/const candidateCloudAlertsReleased=false;/g)||[]).length,1);
});
test('all original AI acceptance inputs, workflows and Founder Bot files except reviewed host delta remain unchanged',()=>{
 const historical=JSON.parse(read('docs/ai-r06-final-acceptance.json'));
 assert.equal(Object.keys(historical.sourceBlobs).length,88);
 for(const p of Object.keys(historical.sourceBlobs)){
  if(p==='index.html')continue;
  assert.equal(digest(read(p)),git('rev-parse',base+':'+p),p);
 }
 for(const p of ['docs/ai-r06-final-acceptance.json','tests/ai-r06-final-acceptance.test.mjs','server/founder-telegram.mjs','server/proposals/telegram-ai-orchestrator.mjs','server/proposals/telegram-founder-bot.mjs'])assert.equal(digest(read(p)),git('rev-parse',base+':'+p),p);
});
test('architecture register remains open and all release gates remain closed',()=>{
 const register=JSON.parse(read(m.architecture.sourceRegister));
 assert.equal(register.milestones.length,101);
 assert.ok(register.milestones.every(x=>x.disposition.includes('open')));
 assert.deepEqual(m.architecture,{builds:101,mbmSections:118,domains:30,logicalEngines:154,logicalViews:135,fullScopeClosures:0,sourceRegister:'docs/int-r03-a-integration-baseline.json'});
 assert.equal(m.status,'remediation-candidate-not-accepted');
 assert.ok(Object.values(m.gates).every(x=>x===false));
});
