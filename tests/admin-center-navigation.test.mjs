import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.match(/function openAdministratorCenter\(\)\{[\s\S]*?\n\}/)?.[0];
assert.ok(source);
for(const [role,cloudHidden,centerHidden] of [[false,false,false],[true,true,false],[true,false,true],[true,false,false]]){
 test('administrator navigation '+[role,cloudHidden,centerHidden].join('/'),()=>{
 const calls=[];
 const nodes={cloudAccount:{hidden:cloudHidden},adminControlCenter:{hidden:centerHidden},cloudSettings:{open:false},pkaiTools:{open:false,showModal(){calls.push('modal');this.open=true;}},adminCenterHeading:{focus(o){assert.equal(o.preventScroll,true);calls.push('focus');},scrollIntoView(o){assert.equal(o.block,'start');assert.equal(o.behavior,'instant');calls.push('scroll');}}};
 const result=runInNewContext(source+'\nopenAdministratorCenter()',{$:id=>nodes[id],hasVerifiedRole:r=>r==='admin'&&role,closeUserDropdown:()=>calls.push('close')});
 const allowed=role&&!cloudHidden&&!centerHidden;
 assert.equal(result,allowed);
 assert.deepEqual(calls,allowed?['close','modal','focus','scroll']:[]);
 assert.equal(nodes.cloudSettings.open,allowed);
 });
}
