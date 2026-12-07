import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=s.indexOf('const adminAdvisoryAuditReleased=false;');
const end=s.indexOf('function appendAdministratorAdvisoryDisclosure',start);
assert.ok(start>=0&&end>start);
const source=s.slice(start,end);
function fixture({released=false,lang=0,response=true,request,refresh=async()=>{}}={}){
 const nodes=[],calls=[];
 let current=true;
 const document={createElement(tag){return {tag,isConnected:true,disabled:false,textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v;}};}};
 const api=async(...args)=>{calls.push(args);return request?request(...args):response;};
 // Enable only in the isolated VM to exercise the dormant handler.
 const append=vm.runInNewContext(source.replace('adminAdvisoryAuditReleased=false','adminAdvisoryAuditReleased='+released)+';appendAdminAdvisoryAcknowledgment',{document,tr:(...args)=>args[lang],api,ensureSession:refresh});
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

const reportStart=s.indexOf('function validateAdminAdvisorySummary(data)');
const reportEnd=s.indexOf('// Release requires approved retention',reportStart);
assert.ok(reportStart>=0&&reportEnd>reportStart);
const reportSource=s.slice(reportStart,reportEnd);
const summary={window_start:'2026-12-02',window_end:'2026-12-08',counts:{overview:2,company:0,vacancy:1,security:0}};
function reportFixture({released=false,lang=0,request=async()=>summary,refresh=async()=>{}}={}){
 const nodes=[],calls=[];
 let current=true;
 const document={createElement(tag){return {tag,isConnected:true,disabled:false,textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v;}};}};
 const api=async(...args)=>{calls.push(args);return request(...args);};
 const context=vm.runInNewContext(reportSource+';({append:appendAdminAdvisoryAuditReport,validate:validateAdminAdvisorySummary})',{document,tr:(...args)=>args[lang],api,ensureSession:refresh,adminAdvisoryAuditReleased:released});
 return {...context,nodes,calls,parent:{append(...n){nodes.push(...n);}},same:()=>current,stale(){current=false;}};
}
test('report integration remains gated and read-only; no request on render',async()=>{
 assert.ok(s.includes('if(!appendAdminAdvisoryAuditReport(fragment,same))return;'));
 for(const lang of [0,1,2]){
  const f=reportFixture({lang});assert.equal(f.append(f.parent,f.same),true);
  const [,button,status]=f.nodes;assert.equal(button.disabled,true);assert.equal(status.attrs.role,'status');assert.ok(status.textContent.length>10);
  button.disabled=false;await button.onclick();assert.equal(f.calls.length,0);
 }
});
test('report validates exact shape, dates and safe counts without exposing identity',()=>{
 const f=reportFixture();
 assert.deepEqual(JSON.parse(JSON.stringify(f.validate(summary))),{start:'2026-12-02',end:'2026-12-08',counts:[2,0,1,0]});
 for(const bad of [null,{...summary,actor_id:'private@example.invalid'},{...summary,counts:{...summary.counts,extra:1}},{...summary,counts:{...summary.counts,company:-1}},{...summary,counts:{...summary.counts,security:1.5}},{...summary,counts:{...summary.counts,security:Number.MAX_SAFE_INTEGER+1}},{...summary,window_start:'2026-12-01'},{...summary,window_start:'2026-02-30',window_end:'2026-03-08'}])assert.throws(()=>f.validate(bad));
});
test('authorized explicit refresh sends empty arguments and renders counts with caveat',async()=>{
 const f=reportFixture({released:true});f.append(f.parent,f.same);
 assert.equal(f.calls.length,0);await f.nodes[1].onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(f.calls)),[['/rest/v1/rpc/admin_advisory_acknowledgment_summary','POST',{}]]);
 assert.match(f.nodes[2].textContent,/Overview: 2/);assert.match(f.nodes[2].textContent,/not proof of human review/);
});
test('report rejects stale sessions, duplicate clicks and malformed responses',async()=>{
 let resolve;const f=reportFixture({released:true,request:()=>new Promise(r=>{resolve=r;})});
 assert.equal(f.append(f.parent,()=>false),false);
 f.append(f.parent,f.same);const [,button,status]=f.nodes;
 button.isConnected=false;await button.onclick();assert.equal(f.calls.length,0);
 button.isConnected=true;const pending=button.onclick();await button.onclick();assert.equal(f.calls.length,1);
 const loading=status.textContent;f.stale();resolve(summary);await pending;assert.equal(status.textContent,loading);
 const bad=reportFixture({released:true,request:async()=>({...summary,actor_id:'private@example.invalid'})});bad.append(bad.parent,bad.same);await bad.nodes[1].onclick();assert.match(bad.nodes[2].textContent,/summary unavailable/);assert.doesNotMatch(bad.nodes[2].textContent,/private@example.invalid/);
});

test('session refresh failure or changed authorization stops both advisory RPCs',async()=>{
 for(const report of [false,true]){
  const make=opts=>report?reportFixture(opts):fixture(opts);
  const render=f=>report?f.append(f.parent,f.same):f.append(f.parent,f.same,'overview');
  const button=f=>f.nodes[report?1:0];
  const rejected=make({released:true,refresh:async()=>{throw Error('session expired');}});
  render(rejected);await button(rejected).onclick();assert.equal(rejected.calls.length,0);
  let resume;const stale=make({released:true,refresh:()=>new Promise(r=>{resume=r;})});
  render(stale);const pending=button(stale).onclick();stale.stale();resume();await pending;assert.equal(stale.calls.length,0);
 }
});
