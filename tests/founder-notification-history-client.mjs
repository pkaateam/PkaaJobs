import assert from 'node:assert/strict';
import {createFounderNotificationHistoryClient as create,projectFounderNotificationPage as project} from '../client/proposals/founder-notification-history-client.mjs';
import {projectFounderNotificationHistory} from '../server/proposals/telegram-founder-notification-history.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const at='2026-12-05T08:00:00.000001Z',authorized='2026-12-05T08:00:00.000002Z';
const rows=[3,2,1].map((n,i)=>({receiptId:id(n),eventId:id(100+n),botRole:'founder',kind:'daily_report',outcome:['delivered','uncertain','claimed'][i],createdAt:at,authorizedAt:i===2?null:authorized}));
const filter={limit:2},page=projectFounderNotificationHistory(rows,filter),expected=project(page,filter);
assert.equal(expected.records.length,2);assert.deepEqual(expected.nextCursor,{receiptId:id(2),createdAt:at});assert.ok(Object.isFrozen(expected.records[0]));
assert.equal(project({...page,records:page.records.map(r=>({...r,chatId:42,text:'PRIVATE'}))},filter).records[0].chatId,undefined);
for(const mutate of [p=>p.retryEnabled=true,p=>p.nextCursor.receiptId=id(3),p=>p.nextCursor.extra=true,p=>p.records.reverse(),p=>p.records[1]=p.records[0],p=>p.records[0].manualReviewRequired=true,p=>p.records[0].authorizedAt=null,p=>p.records[0].botRole='user']){
 const bad=structuredClone(page);mutate(bad);assert.throws(()=>project(bad,filter));
}
const origin='https://fixture.invalid',founderId=id(50),initial={owner:founderId,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,calls=[],mode='normal',pending;
const config={origin,founderId,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 calls.push({url,options});if(mode==='pending')await new Promise(resolve=>pending=resolve);
 const input=JSON.parse(options.body);
 const result=input.cursor?projectFounderNotificationHistory([rows[2]],input):page;
 return new Response(mode==='oversize'?' '.repeat(65537):JSON.stringify({status:'ok',page:mode==='unsafe'?{...result,deliveryEnabled:true}:result}),{status:200,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>create(config).history(filter));assert.equal(calls.length,0);
const client=create({...config,enabled:true});
for(const invalid of [{limit:51},{actorId:founderId},{cursor:{...page.nextCursor,extra:1}},{kind:'recruitment_status'}])await assert.rejects(()=>client.history(invalid));
assert.equal(calls.length,0);
assert.deepEqual(await client.history(filter),expected);assert.equal(calls[0].url,origin+'/business-admin/notification-history');assert.equal(calls[0].options.credentials,'omit');
assert.equal((await client.history({...filter,cursor:expected.nextCursor})).records[0].receiptId,id(1));
for(const scenario of ['unsafe','oversize']){mode=scenario;await assert.rejects(()=>client.history(filter));}
session={...initial,owner:id(51)};const before=calls.length;await assert.rejects(()=>client.history(filter));assert.equal(calls.length,before);
session=initial;mode='pending';const task=client.history(filter);await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};client.sync();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).options.signal.aborted,true);
console.log('PASS founder notification browser client: scope, pagination, privacy, bounded response and session isolation');
