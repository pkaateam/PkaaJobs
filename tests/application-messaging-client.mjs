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
