import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const host=readFileSync(new URL('../index.html',import.meta.url),'utf8');
function restore(source,after,before){
 assert.equal(source.split(after).length,2,'Expected exactly one C19 edit');
 return source.replace(after,()=>before);
}
test('C19 host changes reverse exactly to the committed C18 source',()=>{
 let prior=restore(host,"// Every multi-row page or continuation must obey the same microsecond/UUID cursor contract.\n       if((scope==='mine'||rows.length>1||cursor)&&!candidateApplicationPageOrdered(rows,cursor))throw Error('Invalid application page order.');","if(scope==='mine'&&!candidateApplicationPageOrdered(rows,cursor))throw Error('Invalid candidate application page order.');");
 prior=restore(prior,"receivedView&&row.applicant_id!==owner?selectedStatus:'')));","scope==='received'?selectedStatus:'')));");
 assert.equal(createHash('sha256').update(prior).digest('hex'),'ca5c9a5425dc8b55fb0be632397bc1fa7634739f8a8e485af229214c72360327');
});
