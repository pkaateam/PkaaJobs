import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(readFileSync(new URL('./build-021-c21-source-reconciliation.json',import.meta.url),'utf8'));
test('C21 tracker changes reverse exactly to the C20 source, preserving unrelated host code',()=>{
 const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const begin=source.indexOf(' async function openApplicationHistory(');
 const end=source.indexOf(" handle('cloudHistory',()=>openApplicationHistory());",begin);
 assert.ok(begin>=0&&end>begin);
 let block=source.slice(begin,end);
 for(const change of [...manifest.changes].reverse()){
   assert.equal(block.split(change.after).length,2);
   block=block.replace(change.after,change.before);
 }
 const restored=source.slice(0,begin)+block+source.slice(end);
 assert.equal(createHash('sha256').update(restored).digest('hex'),manifest.baselineSha256);
});
