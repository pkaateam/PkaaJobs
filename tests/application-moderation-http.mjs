import assert from 'node:assert/strict';
import {createApplicationModerationHandler as make} from '../server/proposals/application-moderation-http.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://review.example.invalid',ownerId=id(1),sessionId=id(2),reportId=id(3),messageId=id(4),created_at='2026-12-03T00:00:00.123456Z';
const session={verified:true,anonymous:false,ownerId,sessionId,role:'admin'};
const row=n=>({id:id(n),message_id:messageId,category:'spam',status:'pending',created_at,reason:'private'});
const event={id:id(5),reviewer_id:ownerId,report_id:reportId,decision:'resolved',created_at,reason:'private'};
let calls=0;
const config={enabled:true,origin,verifySession:async()=>session,admit:async()=>true,
 list:async a=>{calls++;assert.equal(a.ownerId,ownerId);assert.equal(a.sessionId,sessionId);assert.equal(a.limit,3);return {status:'ok',ownerId,rows:[row(9),row(8),row(7)]};},
 evidence:async a=>{calls++;return {status:'ok',ownerId,reportId:a.reportId,message:{message_id:messageId,sender_id:id(6),body:'Synthetic evidence',created_at,otherMessage:'private'}};},
 resolve:async a=>{calls++;assert.equal(a.decision,'resolved');assert.equal(a.reason,'Synthetic review');assert.equal('confirmation' in a,false);return {status:'recorded',ownerId,reportId:a.reportId,event,accountChanged:false,messageDeleted:false};},
 audit:async a=>{calls++;return {status:'ok',ownerId,reportId:a.reportId,event};}};
const query={status:'pending',category:'spam',before:null,limit:2},decision={reportId,decision:'resolved',reason:'Synthetic review',confirmation:true};
const invoke=(path='reports',body=query,over={})=>make({...config,...over})(new Request(origin+'/communication-admin/'+path,{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(body)}));
let r=await invoke();assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);const page=await r.json();assert.deepEqual(page.rows.map(x=>x.id),[id(9),id(8)]);assert.deepEqual(page.nextCursor,{id:id(8),created_at});assert.equal(page.hasMore,true);assert.equal('reason' in page.rows[0],false);assert.equal(page.suspensionEnabled,false);
r=await invoke('evidence',{reportId});assert.equal(r.status,200);const e=await r.json();assert.equal(e.message.body,'Synthetic evidence');assert.equal('otherMessage' in e.message,false);
r=await invoke('decisions',decision);assert.equal(r.status,200);const d=await r.json();assert.equal(d.event.decision,'resolved');assert.equal(d.accountChanged,false);assert.equal(d.messageDeleted,false);assert.equal('reason' in d.event,false);
r=await invoke('audit',{reportId});assert.equal(r.status,200);assert.equal((await r.json()).event.id,event.id);
assert.equal((await invoke('reports',query,{enabled:false})).status,503);
assert.equal((await invoke('reports',query,{verifySession:async()=>({...session,role:'candidate'})})).status,403);
assert.equal((await invoke('reports',query,{verifySession:async()=>({...session,anonymous:true})})).status,403);
assert.equal((await invoke('reports',query,{admit:async()=>false})).status,429);
for(const v of [{...query,limit:50},{...query,ownerId},{...query,status:'closed'},{...query,category:'other-invalid'}])assert.equal((await invoke('reports',v)).status,400);
for(const v of [{...decision,confirmation:false},{...decision,decision:'suspend'},{...decision,reason:' '},{...decision,reason:'x'.repeat(1001)},{...decision,ownerId}])assert.equal((await invoke('decisions',v)).status,400);
assert.equal((await invoke('evidence',{reportId,threadId:id(9)})).status,400);
assert.equal((await invoke('reports',query,{list:async()=>({status:'ok',ownerId,rows:[row(7),row(8)]})})).status,503);
assert.equal((await invoke('reports',query,{list:async()=>({status:'ok',ownerId,rows:[{...row(7),status:'resolved'}]})})).status,503);
assert.equal((await invoke('evidence',{reportId},{evidence:async()=>({status:'ok',ownerId,reportId:id(9),message:e.message})})).status,503);
assert.equal((await invoke('decisions',decision,{resolve:async()=>({status:'conflict'})})).status,409);
r=await invoke('decisions',decision,{resolve:async()=>{throw Error('Private provider failure');}});assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'outcome_unconfirmed'});
let checks=0;r=await invoke('decisions',decision,{verifySession:async()=>++checks<3?session:{...session,sessionId:id(9)}});assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'outcome_unconfirmed'});
assert.equal(calls,5);
console.log('PASS review-only moderation API: scoped evidence, filtered queue, confirmed decisions, audit and session checks');
