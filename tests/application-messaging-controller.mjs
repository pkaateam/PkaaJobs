import assert from 'node:assert/strict';
import {createApplicationMessagingController as make} from '../client/proposals/application-messaging-controller.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const base={owner:id(1),generation:1,role:'candidate',verified:true};
let session=base,state,mode='normal',requests=[],pending=false,sends=0,release;
const app=id(3),otherApp=id(4),participant=id(2),created_at='2026-12-03T00:00:00.123456Z';
const row=(n,body='Synthetic message')=>({id:id(n),application_id:app,sender_id:base.owner,body,created_at});
const cursor={id:id(5),created_at};
const client={sync:()=>Boolean(session?.verified&&['candidate','employer'].includes(session.role)),pending:()=>pending?id(10):null,
 thread:async q=>{
 requests.push(q);
 if(mode==='deferred')await new Promise(resolve=>{release=resolve;});
 if(mode==='refreshFailure')throw Error('private error');
 return {applicationId:q.applicationId,owner:session.owner,generation:session.generation,participantId:participant,messages:q.before?[row(4)]:[row(5),...(sends?[row(6,'New message')]:[])],hasEarlier:!q.before,nextCursor:q.before?null:cursor};
 },
 send:async()=>{sends++;if(mode==='uncertain'){pending=true;throw Error('unknown');}return {requestId:id(10),message:row(6,'New message'),deliveryConfirmed:false,readConfirmed:false};}
};
const config={client,getSession:()=>session,render:s=>{state=s;},pageSize:2};
assert.equal(await make(config).open(app),false);assert.equal(requests.length,0);
const c=make({...config,enabled:true});
assert.equal(await c.open(app),true);assert.equal(state.status,'ready');assert.equal(state.canSend,true);
assert.equal(await c.older(),true);assert.equal(state.latest,false);assert.equal(state.canSend,false);
assert.equal(await c.send('New message'),false);
assert.equal(await c.latest(),true);assert.equal(await c.send('New message'),true);assert.equal(state.status,'ready');assert.equal(state.thread.messages.at(-1).id,id(6));
assert.equal(await c.send(' '),false);
mode='uncertain';assert.equal(await c.send('New message'),false);assert.equal(state.status,'outcome_unconfirmed');assert.equal(state.pending,true);assert.equal(state.thread,null);
mode='normal';assert.equal(await c.latest(),true);assert.equal(state.canSend,false);assert.equal(await c.send('New message'),false);
pending=false;assert.equal(await c.latest(),true);
mode='refreshFailure';assert.equal(await c.send('New message'),false);assert.equal(state.status,'recorded_refresh_required');assert.equal(state.canSend,false);
mode='deferred';const loading=c.open(otherApp);assert.equal(state.thread,null);assert.equal(state.applicationId,otherApp);
session={...base,generation:2};c.sync();assert.equal(state.applicationId,null);release();assert.equal(await loading,false);assert.equal(state.thread,null);
mode='normal';assert.equal(await c.open(app),true);session={...base,role:'admin'};assert.equal(c.sync(),false);assert.equal(state.thread,null);
console.log('PASS review dashboard controller, paging, confirmed send refresh, unconfirmed lock and session clearing');
