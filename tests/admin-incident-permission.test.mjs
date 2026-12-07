import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const guard=html.match(/if\(!confirm\(tr\('Confirm incident status change\?'[^\n]*?\)\)\|\|!same\(\)[^\n]*?\)return;/)?.[0];
assert.ok(guard);
for(const [confirmed,active,connected,locked] of [[true,true,true,false],[false,true,true,false],[true,false,true,false],[true,true,false,false],[true,true,true,true]]){
 test('incident confirmation guard '+[confirmed,active,connected,locked].join('/'),()=>{
 const result=runInNewContext('(function(){'+guard+'return true;})()', {confirm:()=>confirmed,tr:x=>x,same:()=>active,card:{isConnected:connected},locked});
 assert.equal(result,confirmed&&active&&connected&&!locked?true:undefined);
 });
}
