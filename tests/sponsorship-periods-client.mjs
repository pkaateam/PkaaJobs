import assert from 'node:assert/strict';
import {createSponsorshipPeriodsClient,projectSponsorshipPeriods,exportSponsorshipPeriodsCsv} from '../client/proposals/sponsorship-periods-client.mjs';
import {summarizeSponsorshipPeriods} from '../server/proposals/sponsorship-reporting.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const records=[{id:id(2),amount:'12.50',currency:'USD',status:'paid',createdAt:'2026-12-03T11:00:00.000001Z'},{id:id(3),amount:'4000.00',currency:'KHR',status:'pending',createdAt:'2026-12-04T11:00:00.000001Z'}];
const report=summarizeSponsorshipPeriods(records,{complete:true,granularity:'day'});
const valid=projectSponsorshipPeriods(report,'day');assert.equal(valid.recordCount,2);assert.ok(Object.isFrozen(valid.periods[0].currencies[0].statuses));assert.ok(!JSON.stringify(valid).includes(id(2)));
for(const change of [
 r=>r.paymentActionsEnabled=true,r=>r.recordCount=3,r=>r.timeZone='Asia/Phnom_Penh',r=>r.periods.reverse(),r=>r.periods[0].period='2026-02-30',r=>r.periods[0].currencies.push(r.periods[0].currencies[0]),r=>r.periods[0].currencies[0].statuses.paid.recordedAmount=12.5,r=>r.periods[0].currencies[0].statuses.failed.recordedAmount='5.00',r=>r.periods[0].recordCount=2
]){const r=structuredClone(report);change(r);assert.throws(()=>projectSponsorshipPeriods(r,'day'));}
const initial={owner:id(1),generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,mode='normal',pending,calls=[];
const origin='https://fixture.invalid';
const config={origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 calls.push({url,options});
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 const granularity=url.split('/').at(-1),report=summarizeSponsorshipPeriods(records,{complete:true,granularity});
 if(mode==='invalid')report.paymentActionsEnabled=true;
 return new Response(JSON.stringify({status:'ok',report}),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createSponsorshipPeriodsClient(config).load('day'));assert.equal(calls.length,0);
const client=createSponsorshipPeriodsClient({...config,enabled:true});
await assert.rejects(()=>client.load('week'));assert.equal(calls.length,0);
for(const g of ['day','month','year']){assert.equal((await client.load(g)).granularity,g);assert.equal(calls.at(-1).url,origin+'/business/sponsorship-report/'+g);assert.equal(calls.at(-1).options.body,undefined);}
mode='invalid';await assert.rejects(()=>client.load('day'));
mode='pending';const task=client.load('month');await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};client.sync();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).options.signal.aborted,true);
console.log('PASS protected period analytics client, date and exact totals validation, authorization and session cancellation');

const csv=exportSponsorshipPeriodsCsv(report,'day');
assert.equal(csv.recordCount,2);assert.equal(csv.filename,'pkaajobs-sponsorship-day-review.csv');
assert.ok(csv.content.includes('day,UTC,record_created_at,2026-12-03,USD,paid,1,12.50'));
assert.ok(csv.content.includes('day,UTC,record_created_at,2026-12-04,KHR,pending,1,4000.00'));
assert.ok(!csv.content.includes(id(2)));assert.equal(csv.content.split('\r\n').length,10);
assert.throws(()=>exportSponsorshipPeriodsCsv({...report,paymentActionsEnabled:true},'day'));
assert.throws(()=>exportSponsorshipPeriodsCsv(report,'year'));
assert.throws(()=>exportSponsorshipPeriodsCsv({...report,periods:[{...report.periods[0],period:'=1+1'},report.periods[1]]},'day'));
assert.equal(exportSponsorshipPeriodsCsv(summarizeSponsorshipPeriods([],{complete:true}),'month').content.split('\r\n').length,2);
console.log('PASS privacy-minimized period CSV, exact decimal values, empty export and invalid input rejection');
