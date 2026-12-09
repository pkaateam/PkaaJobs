import assert from 'node:assert/strict';
import {createBusinessPerformanceClient,projectBusinessPerformance} from '../client/proposals/business-performance-client.mjs';
import {summarizeBusinessPerformance} from '../server/proposals/business-performance-report.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const quotes=[{requestId:id(2),companyId:id(3),planId:'featured-weekly',status:'quote_review'},{requestId:id(4),companyId:id(3),planId:'sponsorship-monthly',status:'cancelled'}];
const report=summarizeBusinessPerformance({quotes,reviewHeads:[{...quotes[0],decision:'eligible_for_review'}],complete:true});
const projected=projectBusinessPerformance({...report,privateNote:'PRIVATE'});assert.equal(projected.requestCount,2);assert.equal(projected.recurring.currentReview.eligible_for_review,1);assert.ok(Object.isFrozen(projected.recurring.currentReview));assert.ok(!JSON.stringify(projected).includes('PRIVATE'));
for(const mutate of [r=>r.paymentActionsEnabled=true,r=>r.subscriptionActivationEnabled=true,r=>r.requestCount=3,r=>r.distinctRequestingCompanies=0,r=>r.plans[0]=r.plans[1],r=>r.plans[2].requests=9,r=>r.recurring.currentReview.eligible_for_review=2,r=>r.recurring.distinctRequestingCompanies=3,r=>r.recurring.currentReview.extra=0]){
 const bad=structuredClone(report);mutate(bad);assert.throws(()=>projectBusinessPerformance(bad));
}
assert.equal(projectBusinessPerformance(summarizeBusinessPerformance({quotes:[],reviewHeads:[],complete:true})).requestCount,0);
const initial={owner:id(1),generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,mode='normal',calls=[],pending;
const origin='https://fixture.invalid';
const config={origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 calls.push({url,options});
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 const body=mode==='oversize'?' '.repeat(32769):JSON.stringify({status:'ok',report:{...report,paymentActionsEnabled:mode==='unsafe'}});
 return new Response(body,{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createBusinessPerformanceClient(config).load());assert.equal(calls.length,0);
const client=createBusinessPerformanceClient({...config,enabled:true});
assert.deepEqual(await client.load(),projected);assert.equal(calls[0].url,origin+'/business-admin/performance');assert.equal(calls[0].options.body,undefined);assert.equal(calls[0].options.credentials,'omit');
for(const scenario of ['unsafe','oversize']){mode=scenario;await assert.rejects(()=>client.load());}
// Malformed reports and non-JSON responses must not expose financial metrics.
const invalidReportResponses=[
 ()=>new Response(JSON.stringify({status:'ok',report}),{status:403,headers:{'content-type':'application/json'}}),
 ()=>new Response(JSON.stringify({status:'ok',report}),{headers:{'content-type':'text/plain'}}),
 ()=>new Response('{invalid',{headers:{'content-type':'application/json'}}),
 ()=>new Response(new Uint8Array([0xc3,0x28]),{headers:{'content-type':'application/json'}}),
 ()=>new Response(JSON.stringify({status:'denied',report}),{headers:{'content-type':'application/json'}})
];
for(const response of invalidReportResponses){
 const rejected=createBusinessPerformanceClient({...config,enabled:true,fetchImpl:async()=>response()});
 await assert.rejects(()=>rejected.load());
}
for(const patch of [{owner:id(99),verifiedAdmin:false},{generation:-1},{accessToken:'invalid'}]){
 session={...initial,...patch};const before=calls.length;await assert.rejects(()=>client.load());assert.equal(calls.length,before);
}
session=initial;
mode='pending';const task=client.load();await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};client.sync();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).options.signal.aborted,true);
console.log('PASS protected business performance client, aggregate consistency, bounded response and session isolation');
