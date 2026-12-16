import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {normalizeHistoricalSource} from './integration-historical-source.mjs';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root));
const record=JSON.parse(read('docs/adm-r06-integrated-source-integrity.json'));
test('exact host delta and historical test extensions reject unrelated edits',()=>{
 assert.equal(record.historicalRevision,'403983ab0e7defa67589ebfd1825f884ab4cae26');
 assert.equal(record.predecessorRevision,'5e66e7e36dd4b1ccf6e5c209bc0d9c4077b71379');
 assert.equal(record.host.integratedBlob,'7f1a5c97dc48e9d7a89d066662a8d3e2ad2be276');
 assert.equal(record.host.blocks.length,2);
 assert.equal(record.host.additions,43);assert.equal(record.host.deletions,0);
 assert.equal(record.productionApproved,false);assert.equal(record.founderAcceptance,false);
 for(const path of ['index.html',...Object.keys(record.historicalTestExtensions)]){
  const current=read(path),old=execFileSync('git',['show',record.historicalRevision+':'+path],{cwd:root,maxBuffer:16*1024*1024});
  assert.deepEqual(normalizeHistoricalSource(path,current,root),old);
  assert.throws(()=>normalizeHistoricalSource(path,old,root),/Unrecorded/);
  assert.throws(()=>normalizeHistoricalSource(path,Buffer.concat([current,Buffer.from('\n')]),root),/Unrecorded/);
 }
 assert.equal(read('index.html').toString('utf8').split('const candidateCloudAlertsReleased=false;').length,2);
});
