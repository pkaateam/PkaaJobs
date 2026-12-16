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
 const expected=Buffer.from(source,'utf8');
 if(path==='index.html'){
  assert.equal(blob(old),record.host.historicalBlob,'Historical application host blob mismatch');
  assert.equal(blob(expected),record.host.integratedBlob,'Integrated host blob mismatch');
 }
 // Verify EVERY current byte before returning the historical representation.
 assert.ok(bytes.equals(expected),'Unrecorded integrated source change: '+path);
 return old;
}
export function readHistoricalSource(path,root,encoding){
 const bytes=normalizeHistoricalSource(path,readFileSync(new URL(path,root)),root);
 return encoding?bytes.toString(encoding):bytes;
}
