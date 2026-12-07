import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=s.indexOf('const adminAdvisoryAuditReleased=false;');
const end=s.indexOf('function appendAdministratorAdvisoryDisclosure',start);
assert.ok(start>=0&&end>start);
const source=s.slice(start,end);
function fixture({released=false,lang=0,response=true,request}={}){
 const nodes=[],calls=[];
 let current=true;
 const document={createElement(tag){return {tag,isConnected:true,disabled:false,textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v;}};}};
 const api=async(...args)=>{calls.push(args);return request?request(...args):response;};
 // Enable only in the isolated VM to exercise the dormant handler.
 const append=vm.runInNewContext(source.replace('adminAdvisoryAuditReleased=false','adminAdvisoryAuditReleased='+released)+';appendAdminAdvisoryAcknowledgment',{document,tr:(...args)=>args[lang],api});
 return {append,nodes,calls,parent:{append(...n){nodes.push(...n);}},same:()=>current,stale(){current=false;}};
}
test('production release gate is literal false; four guarded integration points',()=>{
 assert.match(source,/const adminAdvisoryAuditReleased=false;/);
 for(const [parent,scope] of [['card','company'],['fragment','overview'],['card','vacancy'],['out','security']]){
  assert.ok(s.includes("if(!appendAdminAdvisoryAcknowledgment("+parent+",same,'"+scope+"'))return;"));
 }
});
test('disabled release cannot write even when click handler is invoked directly',async()=>{
 for(const lang of [0,1,2]){
  const f=fixture({lang});assert.equal(f.append(f.parent,f.same,'overview'),true);
  assert.equal(f.nodes[0].disabled,true);assert.equal(f.nodes[1].attrs.role,'status');
  assert.ok(f.nodes[1].textContent.length>10);
  f.nodes[0].disabled=false;await f.nodes[0].onclick();assert.equal(f.calls.length,0);
 }
});
test('invalid scope, missing guard and stale render fail closed',()=>{
 const f=fixture({released:true});
 assert.equal(f.append(f.parent,f.same,'private@example.invalid'),false);
 assert.equal(f.append(f.parent,null,'overview'),false);
 let n=0;assert.equal(f.append(f.parent,()=>++n===1,'overview'),false);
 assert.equal(f.nodes.length,0);
});
test('explicit authorized click sends fixed scope only; both boolean outcomes preserve oversight',async()=>{
 for(const response of [true,false]){
  const f=fixture({released:true,response});
  assert.equal(f.append(f.parent,f.same,'company'),true);
  assert.equal(f.calls.length,0);await f.nodes[0].onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)),[['/rest/v1/rpc/record_admin_advisory_acknowledgment','POST',{p_scope:'company'}]]);
  assert.match(f.nodes[1].textContent,/human review is not confirmed/);
 }
});
test('invalid response or failure is never reported as saved',async()=>{
 for(const options of [{response:{}},{request:async()=>{throw Error('private@example.invalid');}}]){
  const f=fixture({released:true,...options});f.append(f.parent,f.same,'security');await f.nodes[0].onclick();
  assert.match(f.nodes[1].textContent,/Recording not confirmed/);
  assert.doesNotMatch(f.nodes[1].textContent,/private@example.invalid/);
 }
});
test('stale or detached interface cannot issue requests; in-flight result discarded and duplicate blocked',async()=>{
 let resolve;const f=fixture({released:true,request:()=>new Promise(r=>{resolve=r;})});
 f.append(f.parent,f.same,'vacancy');const [button,status]=f.nodes;
 button.isConnected=false;await button.onclick();assert.equal(f.calls.length,0);
 button.isConnected=true;const initial=status.textContent;
 const pending=button.onclick();await button.onclick();assert.equal(f.calls.length,1);
 f.stale();resolve(true);await pending;assert.equal(status.textContent,initial);
 await button.onclick();assert.equal(f.calls.length,1);
});
