import assert from 'node:assert/strict';
import {createApplicationMessagingClient as make} from '../client/proposals/application-messaging-client.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://review.example.invalid',owner=id(1),participant=id(2),applicationId=id(3);
const base={owner,generation:1,role:'candidate',verified:true,accessToken:'synthetic.fixture.token'};
let session=base,mode='normal',calls=[],serial=10,ensures=0;
const created_at='2026-12-03T00:00:00.123456Z';
const row=(n,sender=participant,body='Synthetic '+n)=>({id:id(n),application_id:applicationId,sender_id:sender,body,created_at});
const reply=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const config={origin,getSession:()=>session,ensureSession:async()=>{ensures++;},newId:()=>id(serial++),fetchImpl:async(url,options)=>{
 const input=JSON.parse(options.body);calls.push({url,input,options});assert.equal(options.headers.Authorization,'Bearer synthetic.fixture.token');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'omit');
 if(mode==='network')throw Error('private provider failure');
 if(url.endsWith('/application-thread')){
  const messages=input.before?[row(4)]:[row(5),row(6)];
  const data={status:'ok',applicationId,participantId:participant,messages,hasEarlier:!input.before,nextCursor:input.before?null:{id:id(5),created_at}};
  if(mode==='foreign')data.messages=[row(5,id(9))];
  if(mode==='unordered')data.messages.reverse();
  if(mode==='cursor')data.nextCursor={id:id(6),created_at};
  if(mode==='switch')session={...base,generation:2};
  return reply(data);
 }
 assert.ok(url.endsWith('/application-messages'));
 if(mode==='switch')session={...base,generation:2};
 if(mode==='unconfirmed')return reply({status:'outcome_unconfirmed'},503);
 return reply({status:'recorded',requestId:input.requestId,message:row(9,mode==='foreign'?id(8):owner,input.body),deliveryConfirmed:false,readConfirmed:false},201);
}};
const disabled=make(config);await assert.rejects(()=>disabled.thread({applicationId}));assert.equal(calls.length,0);
const c=make({...config,enabled:true});
let page=await c.thread({applicationId,limit:2});
assert.equal(page.owner,owner);assert.equal(page.generation,1);assert.deepEqual(page.messages.map(m=>m.id),[id(5),id(6)]);assert.equal(page.hasEarlier,true);
page=await c.thread({applicationId,limit:2,before:page.nextCursor});assert.deepEqual(page.messages.map(m=>m.id),[id(4)]);assert.equal(page.hasEarlier,false);
for(const m of ['foreign','unordered','cursor']){mode=m;await assert.rejects(()=>c.thread({applicationId,limit:2}));}
mode='normal';const sent=await c.send({applicationId,body:'ខ្មែរ 中文 English'});assert.equal(sent.message.body,'ខ្មែរ 中文 English');assert.equal(sent.deliveryConfirmed,false);assert.equal(c.pending(applicationId),null);
mode='unconfirmed';await assert.rejects(()=>c.send({applicationId,body:'Uncertain'}),/outcome unconfirmed/);const pending=c.pending(applicationId);assert.ok(pending);const count=calls.length;
await assert.rejects(()=>c.send({applicationId,body:'Retry'}));assert.equal(calls.length,count);assert.equal(c.pending(applicationId),pending);
session={...base,generation:2};assert.equal(c.pending(applicationId),null);
mode='network';await assert.rejects(()=>c.send({applicationId,body:'Network failure'}));assert.ok(c.pending(applicationId));
session=base;c.sync();mode='switch';await assert.rejects(()=>c.thread({applicationId,limit:2}));assert.equal(c.pending(applicationId),null);
session=base;c.sync();mode='switch';await assert.rejects(()=>c.send({applicationId,body:'Session changed'}));assert.equal(c.pending(applicationId),null);
session={...base,role:'admin'};await assert.rejects(()=>c.thread({applicationId}));assert.equal(c.sync(),false);
session=base;c.sync();const before=calls.length;
for(const body of ['','   ','x'.repeat(2001),'bad\u0000'])await assert.rejects(()=>c.send({applicationId,body}));
assert.equal(calls.length,before);assert.ok(ensures>0);
console.log('PASS review communication client: pagination, identity changes, bounded transport and unconfirmed send lock');

 // Simulate a page reload by constructing an entirely new client with the
 // same tab storage. No body, JWT, or delivery claim is persisted.
const records=new Map(),storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)};
let recoveryMode='lost',requestCount=0,receiptCount=0,requestId;
session=base;
const recoveryConfig={...config,enabled:true,recoveryStorage:storage,fetchImpl:async(url,opts)=>{
 const input=JSON.parse(opts.body);
 if(url.endsWith('/application-messages')){requestCount++;requestId=input.requestId;throw Error('Synthetic lost response');}
 assert.ok(url.endsWith('/application-receipt'));receiptCount++;assert.deepEqual(input,{applicationId,requestId});
 if(recoveryMode==='switch')session={...base,owner:id(99)};
 return reply({status:recoveryMode==='unknown'?'unconfirmed':'recorded',applicationId,requestId,messageId:recoveryMode==='unknown'?null:id(91),deliveryConfirmed:false,readConfirmed:false});
}};
let reload=make(recoveryConfig);
await assert.rejects(()=>reload.send({applicationId,body:'Private fixture body'}));
assert.equal(requestCount,1);assert.equal(records.size,1);assert.deepEqual([...records.values()],[requestId]);assert.ok(!JSON.stringify([...records]).includes('Private fixture body'));assert.ok(!JSON.stringify([...records]).includes(base.accessToken));
reload=make(recoveryConfig);assert.equal(reload.pending(applicationId),requestId);
await assert.rejects(()=>reload.send({applicationId,body:'Duplicate'}));assert.equal(requestCount,1);
session={...base,owner:id(99)};assert.equal(reload.pending(applicationId),null);await assert.rejects(()=>reload.recover(applicationId));assert.equal(receiptCount,0);
session=null;assert.equal(reload.pending(applicationId),null);
session={...base,generation:9};assert.equal(reload.pending(applicationId),requestId);
recoveryMode='unknown';assert.equal((await reload.recover(applicationId)).status,'unconfirmed');assert.equal(reload.pending(applicationId),requestId);
recoveryMode='switch';await assert.rejects(()=>reload.recover(applicationId));assert.equal(records.size,1);
session=base;recoveryMode='recorded';assert.equal((await reload.recover(applicationId)).messageId,id(91));assert.equal(records.size,0);assert.equal(reload.pending(applicationId),null);assert.equal(requestCount,1);
const broken=make({...recoveryConfig,recoveryStorage:{...storage,setItem(){throw Error('Unavailable');}}});
await assert.rejects(()=>broken.send({applicationId,body:'No storage'}));assert.equal(requestCount,1);
storage.setItem('pkaa:message-receipt:v1:'+owner+':candidate:'+applicationId,'bad');
assert.equal(reload.pending(applicationId),'unavailable');await assert.rejects(()=>reload.send({applicationId,body:'Corrupt pending'}));assert.equal(requestCount,1);
console.log('PASS tab-scoped recovery identifiers, reload, account isolation, unknown receipt and confirmed recovery without resend');

 // A receipt belongs to the account, role and application, not merely the tab.
const scopedKey='pkaa:message-receipt:v1:'+owner+':candidate:'+applicationId;
storage.setItem(scopedKey,id(98));
session={...base,role:'employer'};
assert.equal(reload.pending(applicationId),null);
await assert.rejects(()=>reload.recover(applicationId));
session={...base,verified:false};
assert.equal(reload.pending(applicationId),null);
await assert.rejects(()=>reload.recover(applicationId));
session=base;
assert.equal(reload.pending(id(77)),null);
await assert.rejects(()=>reload.recover(id(77)));
assert.equal(reload.pending(applicationId),id(98));
assert.equal(storage.getItem(scopedKey),id(98));
assert.equal(requestCount,1);
assert.equal(receiptCount,3);
storage.removeItem(scopedKey);
console.log('PASS recovery role, verification and application scope isolation without transport');


// Same-tab workspace notifications must be scoped and contain no private payload.
const sharedRecords=new Map(),sharedStorage={getItem:k=>sharedRecords.get(k)??null,setItem:(k,v)=>sharedRecords.set(k,v),removeItem:k=>sharedRecords.delete(k)};
let sharedSession=base,foreignSession={...base,owner:id(99)},sharedRequest,sharedSends=0;
const sharedConfig={...config,enabled:true,recoveryStorage:sharedStorage,getSession:()=>sharedSession,fetchImpl:async(url,opts)=>{
 const input=JSON.parse(opts.body);
 if(url.endsWith('/application-messages')){sharedSends++;sharedRequest=input.requestId;throw Error('Synthetic lost response');}
 assert.ok(url.endsWith('/application-receipt'));assert.equal(input.requestId,sharedRequest);
 return reply({status:'recorded',applicationId,requestId:sharedRequest,messageId:id(92),deliveryConfirmed:false,readConfirmed:false});
}};
const sender=make(sharedConfig),observer=make(sharedConfig),foreignObserver=make({...sharedConfig,getSession:()=>foreignSession});
const signals=[],foreignSignals=[],otherSignals=[];
const unsubscribe=observer.subscribe(applicationId,(...args)=>signals.push({args,pending:observer.pending(applicationId)}));
const offForeign=foreignObserver.subscribe(applicationId,(...args)=>foreignSignals.push(args));
const offOther=observer.subscribe(id(77),(...args)=>otherSignals.push(args));
await assert.rejects(()=>sender.send({applicationId,body:'Private observer fixture'}));
assert.equal(sharedSends,1);assert.deepEqual(signals,[{args:[],pending:sharedRequest}]);
assert.deepEqual(foreignSignals,[]);assert.deepEqual(otherSignals,[]);
await assert.rejects(()=>observer.send({applicationId,body:'Duplicate'}));assert.equal(sharedSends,1);
assert.equal((await observer.recover(applicationId)).status,'recorded');
assert.deepEqual(signals,[{args:[],pending:sharedRequest},{args:[],pending:null}]);
assert.equal(sender.pending(applicationId),null);assert.equal(sharedRecords.size,0);
unsubscribe();offForeign();offOther();
await assert.rejects(()=>sender.send({applicationId,body:'After unsubscribe'}));
assert.equal(signals.length,2);assert.deepEqual(foreignSignals,[]);assert.deepEqual(otherSignals,[]);
assert.equal(sharedSends,2);
console.log('PASS same-tab receipt observer isolation, duplicate blocking, shared recovery and unsubscribe');

 // An expired session must not transmit a recovery request or erase its receipt.
let expiredSession=base,expiredTransport=0;
const expiredRecords=new Map([[scopedKey,id(96)]]);
const expiredStorage={getItem:k=>expiredRecords.get(k)??null,setItem:(k,v)=>expiredRecords.set(k,v),removeItem:k=>expiredRecords.delete(k)};
const expiredClient=make({...config,enabled:true,recoveryStorage:expiredStorage,getSession:()=>expiredSession,ensureSession:async()=>{expiredSession=null;throw Error('Synthetic expired session');},fetchImpl:async()=>{expiredTransport++;throw Error('Unexpected transport');}});
assert.equal(expiredClient.pending(applicationId),id(96));
await assert.rejects(()=>expiredClient.recover(applicationId));
assert.equal(expiredTransport,0);
assert.equal(expiredClient.pending(applicationId),null);
assert.equal(expiredRecords.get(scopedKey),id(96));
expiredSession={...base,generation:10};
assert.equal(expiredClient.pending(applicationId),id(96));
console.log('PASS expired session recovery fails closed and preserves scoped pending receipt');

 // Storage failures must never silently permit a second send.
let storageFailureCalls=0;
const failureConfig={...config,enabled:true,getSession:()=>base,fetchImpl:async()=>{storageFailureCalls++;throw Error('Unexpected transport');}};
for(const brokenStorage of [
 {getItem(){throw Error('Read unavailable');},setItem(){throw Error('Unexpected write');},removeItem(){throw Error('Unexpected delete');}},
 {getItem(){return null;},setItem(){},removeItem(){throw Error('Unexpected delete');}}
]){
 const client=make({...failureConfig,recoveryStorage:brokenStorage});
 await assert.rejects(()=>client.send({applicationId,body:'Synthetic storage failure'}));
 await assert.rejects(()=>client.recover(applicationId));
 assert.equal(storageFailureCalls,0);
}
const lockedRecords=new Map([[scopedKey,id(95)]]);
const lockedStorage={getItem:k=>lockedRecords.get(k)??null,setItem:(k,v)=>lockedRecords.set(k,v),removeItem(){throw Error('Delete unavailable');}};
let lockedReceipts=0;
const lockedClient=make({...failureConfig,recoveryStorage:lockedStorage,fetchImpl:async(url,opts)=>{
 assert.ok(url.endsWith('/application-receipt'));lockedReceipts++;
 assert.deepEqual(JSON.parse(opts.body),{applicationId,requestId:id(95)});
 return reply({status:'recorded',applicationId,requestId:id(95),messageId:id(94),deliveryConfirmed:false,readConfirmed:false});
}});
await assert.rejects(()=>lockedClient.recover(applicationId));
assert.equal(lockedClient.pending(applicationId),id(95));
await assert.rejects(()=>lockedClient.send({applicationId,body:'Blocked duplicate'}));
assert.equal(lockedReceipts,1);
assert.equal(lockedRecords.get(scopedKey),id(95));
console.log('PASS recovery storage read, persistence and deletion failures fail closed');

 // A delayed receipt must not erase a newer request written by another mount.
const raceRecords=new Map([[scopedKey,id(93)]]);
const raceStorage={getItem:k=>raceRecords.get(k)??null,setItem:(k,v)=>raceRecords.set(k,v),removeItem:k=>raceRecords.delete(k)};
let raceCalls=0,releaseRace,enteredRace;
const raceEntered=new Promise(resolve=>{enteredRace=resolve;});
const raceClient=make({...failureConfig,recoveryStorage:raceStorage,fetchImpl:async(url,opts)=>{
 assert.ok(url.endsWith('/application-receipt'));raceCalls++;
 assert.deepEqual(JSON.parse(opts.body),{applicationId,requestId:id(93)});
 await new Promise(resolve=>{releaseRace=resolve;enteredRace();});
 return reply({status:'recorded',applicationId,requestId:id(93),messageId:id(92),deliveryConfirmed:false,readConfirmed:false});
}});
const racePending=raceClient.recover(applicationId);
await raceEntered;
await assert.rejects(()=>raceClient.recover(applicationId));
await assert.rejects(()=>raceClient.send({applicationId,body:'Concurrent duplicate'}));
assert.equal(raceCalls,1);
raceStorage.setItem(scopedKey,id(94));
releaseRace();
await assert.rejects(()=>racePending);
assert.equal(raceStorage.getItem(scopedKey),id(94));
assert.equal(raceClient.pending(applicationId),id(94));
assert.equal(raceCalls,1);
console.log('PASS concurrent recovery and stale receipt cannot clear newer request');

 // Malformed or mismatched receipts cannot unlock an unconfirmed message.
const invalidReceiptRecords=new Map([[scopedKey,id(90)]]);
const invalidReceiptStorage={getItem:k=>invalidReceiptRecords.get(k)??null,setItem:(k,v)=>invalidReceiptRecords.set(k,v),removeItem:k=>invalidReceiptRecords.delete(k)};
const validReceipt={status:'recorded',applicationId,requestId:id(90),messageId:id(89),deliveryConfirmed:false,readConfirmed:false};
let invalidReceiptResponse,invalidReceiptCalls=0;
const invalidReceiptClient=make({...failureConfig,recoveryStorage:invalidReceiptStorage,fetchImpl:async(url,opts)=>{
 assert.ok(url.endsWith('/application-receipt'));invalidReceiptCalls++;
 assert.deepEqual(JSON.parse(opts.body),{applicationId,requestId:id(90)});
 return invalidReceiptResponse();
}});
const invalidReceipts=[
 ()=>reply({...validReceipt,applicationId:id(77)}),
 ()=>reply({...validReceipt,requestId:id(91)}),
 ()=>reply({...validReceipt,messageId:null}),
 ()=>reply({...validReceipt,status:'unconfirmed'}),
 ()=>reply({...validReceipt,deliveryConfirmed:true}),
 ()=>reply({...validReceipt,readConfirmed:true}),
 ()=>reply({...validReceipt,status:'unknown'}),
 ()=>reply(validReceipt,503),
 ()=>new Response('not JSON',{headers:{'content-type':'application/json'}}),
 ()=>new Response(JSON.stringify(validReceipt),{headers:{'content-type':'text/plain'}}),
 ()=>reply({...validReceipt,extra:'x'.repeat(8193)})
];
for(const response of invalidReceipts){
 invalidReceiptResponse=response;
 await assert.rejects(()=>invalidReceiptClient.recover(applicationId));
 assert.equal(invalidReceiptClient.pending(applicationId),id(90));
 await assert.rejects(()=>invalidReceiptClient.send({applicationId,body:'Blocked unsafe resend'}));
}
assert.equal(invalidReceiptCalls,invalidReceipts.length);
invalidReceiptResponse=()=>reply(validReceipt);
assert.equal((await invalidReceiptClient.recover(applicationId)).messageId,id(89));
assert.equal(invalidReceiptRecords.size,0);
assert.equal(invalidReceiptCalls,invalidReceipts.length+1);
console.log('PASS invalid recovery response matrix preserves pending receipt until valid confirmation');




