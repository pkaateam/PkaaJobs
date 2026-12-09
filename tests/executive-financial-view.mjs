import assert from 'node:assert/strict';
import {buildExecutiveFinancialSummary} from '../server/proposals/executive-financial-summary.mjs';
import {projectExecutiveFinancialSummary,exportExecutiveFinancialReview} from '../client/proposals/executive-financial-projection.mjs';
import {mountExecutiveFinancialView} from '../client/proposals/executive-financial-view.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0'),founderId=id(1);
const fixture={complete:true,capturedAt:'2026-12-05T03:38:00.000Z',quotes:[{requestId:id(2),companyId:id(3),planId:'featured-weekly',status:'quote_review'}],reviewHeads:[],payments:[{id:id(4),provider:'fixture',reference:'PRIVATE-REF',currency:'USD',amount:'12.34',status:'paid'},{id:id(5),provider:'fixture',reference:'PRIVATE-KHR',currency:'KHR',amount:'40000',status:'pending'}],auditEvents:[]};
const raw={...buildExecutiveFinancialSummary(fixture),private:'PRIVATE-EXTRA'};
const p=projectExecutiveFinancialSummary(raw),csv=exportExecutiveFinancialReview(raw);
assert.equal(p.recordedPayments.recordCount,2);assert.equal(p.reconciliation.matchedRecords,null);
assert.ok(csv.content.includes('recorded_payment,USD,paid,1,12.34'));
assert.ok(csv.content.includes('recorded_payment,KHR,pending,1,40000.00'));
assert.ok(!csv.content.includes('PRIVATE'));assert.ok(!csv.content.includes(id(4)));
assert.ok(csv.content.includes('reconciliation,,evidence-unavailable,,'));
assert.ok(!csv.content.includes('reconciliation,,matchedRecords,0,'));
for(const mutate of [r=>r.paymentActionsEnabled=true,r=>r.recognizedRevenue=0,r=>r.recordedPayments.recordCount=3,r=>r.recordedPayments.currencies[0].currency='=SUM(A1)',r=>r.recordedPayments.currencies[0].statuses.paid.recordedAmount='=1+1',r=>r.audit.eventCount=1,r=>r.reconciliation.matchedRecords=0,r=>r.pipeline.requestCount=9]){const r=structuredClone(raw);mutate(r);assert.throws(()=>projectExecutiveFinancialSummary(r));}
// An empty aggregate with a missing currency slot is not a verified empty report.
const emptyFinancial=buildExecutiveFinancialSummary({...fixture,payments:[]});
assert.equal(projectExecutiveFinancialSummary(emptyFinancial).recordedPayments.recordCount,0);
for(const currencies of [new Array(1),new Array(2),[raw.recordedPayments.currencies[0],,]]){
 const malformed={...emptyFinancial,recordedPayments:{...emptyFinancial.recordedPayments,currencies,recordCount:currencies[0]?1:0}};
 assert.throws(()=>projectExecutiveFinancialSummary(malformed));
 assert.throws(()=>exportExecutiveFinancialReview(malformed));
}
const reviewed=buildExecutiveFinancialSummary({...fixture,statements:[]});assert.equal(projectExecutiveFinancialSummary(reviewed).reconciliation.recordsRequiringReview,2);
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.events={};}
 append(n){this.children.push(n);}replaceChildren(){this.children=[];}setAttribute(){}addEventListener(k,f){this.events[k]=f;}
}
const root=new Element('root'),document={createElement:tag=>new Element(tag)};
let session={owner:founderId,verifiedAdmin:true,generation:1},locale='en',calls=0,files=[],resolve,signal;
const options={founderId,document,root,getSession:()=>session,getLocale:()=>locale,loadReport:({signal:s})=>{calls++;signal=s;return new Promise(r=>{resolve=r;});},saveFile:(name,content)=>files.push({name,content})};
const buttons=()=>root.children.filter(n=>n.tag==='button'),output=()=>root.children.map(n=>n.textContent).join('\n'),settle=()=>new Promise(r=>setImmediate(r));
mountExecutiveFinancialView(options).sync();assert.equal(root.children.length,0);
const view=mountExecutiveFinancialView({...options,enabled:true});
buttons()[0].events.click();assert.equal(calls,1);resolve(raw);await settle();
assert.match(output(),/USD 12\.34/);assert.match(output(),/KHR 40000\.00/);assert.match(output(),/counts unknown/);assert.ok(!output().includes('PRIVATE'));
const staleExport=buttons()[1];staleExport.events.click();assert.equal(files.length,1);assert.equal(files[0].content,csv.content);
locale='km';view.sync();assert.match(output(),/\p{Script=Khmer}/u);locale='zh-Hans';view.sync();assert.match(output(),/\p{Script=Han}/u);
buttons()[0].events.click();const pending=resolve;session={owner:id(9),verifiedAdmin:true,generation:2};view.sync();assert.equal(root.children.length,0);assert.equal(signal.aborted,true);
staleExport.events.click();assert.equal(files.length,1);pending(raw);await settle();assert.equal(root.children.length,0);
session={owner:founderId,verifiedAdmin:true,generation:3};view.sync();assert.equal(buttons().length,1);
view.reset();view.sync();assert.equal(root.children.length,0);session={...session,generation:4};view.sync();assert.equal(buttons().length,1);view.destroy();assert.equal(root.children.length,0);
console.log('PASS executive financial dashboard: exact currency strings, unknown evidence, protected export, locale and session isolation');

const {createExecutiveFinancialClient}=await import('../client/proposals/executive-financial-client.mjs');
{
 const initial={owner:founderId,verifiedAdmin:true,generation:1,accessToken:'synthetic.fixture.token'};
 let current=initial,requests=[],mode='normal',reads=0,swapAt=0,cancelled=0;
 const config={origin:'https://fixture.invalid',founderId,getSession:()=>++reads===swapAt?{...initial,owner:id(9),accessToken:'foreign.fixture.token'}:current,ensureSession:async()=>{},fetchImpl:async(url,opts)=>{
  requests.push({url,opts});
  if(mode==='revoked')current={...initial,verifiedAdmin:false};
  const body=mode==='oversized'?JSON.stringify({status:'ok',report:raw,padding:'x'.repeat(33000)}):JSON.stringify({status:'ok',report:mode==='unsafe'?{...raw,paymentActionsEnabled:true}:raw});
  if(mode==='revoked'||mode==='wrongType')return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(body));},cancel(){cancelled++;}}),{status:200,headers:{'content-type':mode==='wrongType'?'text/plain':'application/json'}});
  return new Response(body,{status:200,headers:{'content-type':'application/json'}});
 }};
 const load=createExecutiveFinancialClient({...config,enabled:true});
 await assert.rejects(()=>createExecutiveFinancialClient(config)());assert.equal(requests.length,0);
 const report=await load();assert.deepEqual(projectExecutiveFinancialSummary(report),p);assert.equal(exportExecutiveFinancialReview(report).content,csv.content);assert.ok(!JSON.stringify(report).includes('PRIVATE'));
 assert.equal(requests[0].url,config.origin+'/business-admin/executive-financial-review');assert.equal(requests[0].opts.headers.Authorization,'Bearer '+initial.accessToken);
 for(const [k,v] of Object.entries({method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}))assert.equal(requests[0].opts[k],v);
 for(const bad of ['oversized','unsafe','wrongType','revoked']){mode=bad;current=initial;await assert.rejects(()=>load());}
 assert.equal(cancelled,2);
 mode='normal';current=initial;const count=requests.length;
 for(const invalid of [{...initial,verifiedAdmin:false},{...initial,owner:id(9)},{...initial,accessToken:'invalid'}]){current=invalid;await assert.rejects(()=>load());}
 current=initial;reads=0;swapAt=3;await assert.rejects(()=>load());swapAt=0;
 const controller=new AbortController();controller.abort();await assert.rejects(()=>load({signal:controller.signal}));assert.equal(requests.length,count);
}
console.log('PASS executive financial transport: minimized report, exact session credential, bounded response, cancellation and disabled gate');
