// Exact integration delta, never an integrity-check opt-out.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
export function normalizeHistoricalSource(path,bytes,root){
 const record=JSON.parse(readFileSync(new URL('docs/adm-r06-integrated-source-integrity.json',root),'utf8'));
 const changes=path==='index.html'?record.host.blocks:Object.hasOwn(record.historicalTestExtensions,path)?record.historicalTestExtensions[path]:null;
 if(!changes)return bytes;
 const old=execFileSync('git',['show',record.historicalRevision+':'+path],{cwd:root,maxBuffer:16*1024*1024});
 let source=old.toString('utf8');
 for(const {before,after,occurrences=1} of changes){
  assert.equal(source.split(before).length,occurrences+1,'Historical delta anchor mismatch');
  source=source.split(before).join(after);
 }
 let expected=Buffer.from(source,'utf8');
 if(path==='index.html'){
  assert.equal(blob(old),record.host.historicalBlob,'Historical application host blob mismatch');
  assert.equal(blob(expected),record.host.integratedBlob,'Integrated host blob mismatch');
  const native=record.nativeAdvisor;
  if(native){
   assert.equal(native.baseRevision,'425071cd9f81c6dc39d8f0729088a7d08a957321');
   assert.equal(native.sourceRevision,'9ea6042d26d2cf8cf06eba4855610ff0c12675ab');
   assert.equal(native.baseBlob,record.host.integratedBlob);
   assert.ok(expected.equals(execFileSync('git',['show',native.baseRevision+':index.html'],{cwd:root,maxBuffer:16*1024*1024})),'Native advisor base mismatch');
   for(const {before,after} of native.blocks){
    assert.equal(source.split(before).length,2,'Native advisor delta anchor mismatch');
    source=source.replace(before,()=>after);
   }
   expected=Buffer.from(source,'utf8');
   assert.equal(blob(expected),native.integratedBlob,'Native advisor integrated blob mismatch');
   assert.ok(expected.equals(execFileSync('git',['show',native.sourceRevision+':index.html'],{cwd:root,maxBuffer:16*1024*1024})),'Native advisor source revision mismatch');
  }
 }
 // Verify EVERY current byte before returning the historical representation.
 assert.ok(bytes.equals(expected),'Unrecorded integrated source change: '+path);
 return old;
}
export function readHistoricalSource(path,root,encoding){
 const bytes=normalizeHistoricalSource(path,readFileSync(new URL(path,root)),root);
 return encoding?bytes.toString(encoding):bytes;
}
