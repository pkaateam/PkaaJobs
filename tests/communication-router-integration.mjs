import assert from 'node:assert/strict';
import {createCommunicationRouter as make} from '../server/proposals/communication-router.mjs';
import {createApplicationMessagingClient} from '../client/proposals/application-messaging-client.mjs';
import {createApplicationInboxClient} from '../client/proposals/application-inbox-client.mjs';
import {createApplicationModerationClient} from '../client/proposals/application-moderation-dashboard.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://review.example.invalid',candidate=id(1),employer=id(2),admin=id(3),sessionId=id(4),applicationId=id(5),reportId=id(6),created_at='2026-12-03T00:00:00.123456Z';
const credential='synthetic.fixture.token';
let role='candidate',owner=candidate,calls=[],messages=[{id:id(10),application_id:applicationId,sender_id:employer,body:'Synthetic incoming',created_at}],marked=false;
const config={origin,verifySession:async token=>{assert.equal(token,credential);return {verified:true,anonymous:false,ownerId:owner,sessionId,role};},
 admit:async scope=>{assert.equal(scope.credential,credential);assert.equal(scope.ownerId,owner);calls.push(scope.operation);return true;},
 readPage:async a=>({ownerId:a.ownerId,applicationId:a.applicationId,participantId:a.ownerId===candidate?employer:candidate,messages:[...messages].reverse()}),
 submit:async a=>{const m={id:id(11),application_id:a.applicationId,sender_id:a.ownerId,body:a.body,created_at};messages.push(m);return {status:'recorded',requestId:a.requestId,message:m};},
 readInbox:async a=>({ownerId:a.ownerId,rows:[{application_id:applicationId,last_message_id:messages.at(-1).id,last_message_at:created_at,unread_count:marked?0:1}]}),
 markRead:async a=>{assert.deepEqual(a.messageIds,[id(10)]);marked=true;return {status:'recorded',ownerId:a.ownerId,applicationId:a.applicationId,marked:1};},
 applySafety:async a=>({status:'ok',ownerId:a.ownerId,applicationId:a.applicationId,ownBlocked:a.action==='block'}),
 list:async a=>({status:'ok',ownerId:a.ownerId,rows:[{id:reportId,message_id:id(10),category:'spam',status:'pending',created_at}]}),
 evidence:async a=>({status:'ok',ownerId:a.ownerId,reportId:a.reportId,message:{message_id:id(10),sender_id:employer,body:messages[0].body,created_at}}),
 resolve:async a=>({status:'recorded',ownerId:a.ownerId,reportId:a.reportId,event:{id:id(12),reviewer_id:a.ownerId,report_id:a.reportId,decision:a.decision,created_at},accountChanged:false,messageDeleted:false}),
 audit:async a=>({status:'ok',ownerId:a.ownerId,reportId:a.reportId,event:{id:id(12),reviewer_id:admin,report_id:a.reportId,decision:'resolved',created_at}})};
const features={thread:true,submit:true,inbox:true,read:true,safety:true,moderationList:true,moderationEvidence:true,moderationResolve:true,moderationAudit:true};
const router=make({...config,enabled:true,features});
const req=(path,body,handler=router)=>handler(new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+credential,'content-type':'application/json'},body:JSON.stringify(body)}));
const listInput={before:null,limit:25};
assert.equal((await req('/communication/application-inbox',listInput,make({origin,features}))).status,503);
assert.equal((await req('/communication/application-read',{applicationId,messageIds:[id(10)]},make({...config,enabled:true,features:{inbox:true}}))).status,503);
assert.equal((await req('/communication-admin/decisions',{},make({...config,enabled:true,features:{moderationList:true}}))).status,503);
assert.equal((await req('/communication-admin/suspend',{})).status,404);
assert.throws(()=>make({origin,enabled:true,features:{thread:true}}));assert.throws(()=>make({origin,features:{unknown:true}}));assert.equal(calls.length,0);
const clientConfig={enabled:true,origin,getSession:()=>({owner,generation:1,role,verified:true,verifiedAdmin:role==='admin',accessToken:credential}),ensureSession:async()=>{},fetchImpl:(url,opts)=>router(new Request(url,{...opts,headers:{...opts.headers,origin}}))};
const chat=createApplicationMessagingClient({...clientConfig,newId:()=>id(20)}),inbox=createApplicationInboxClient(clientConfig);
let thread=await chat.thread({applicationId});assert.equal(thread.messages.length,1);assert.equal(thread.participantId,employer);
assert.equal((await inbox.list()).rows[0].unread_count,1);assert.equal((await inbox.markVisibleRead(thread)).marked,1);assert.equal((await inbox.list()).rows[0].unread_count,0);
assert.equal((await chat.send({applicationId,body:'Synthetic reply'})).message.sender_id,candidate);
assert.equal((await chat.thread({applicationId})).messages.length,2);
assert.equal((await req('/communication/application-safety',{applicationId,action:'block'})).status,200);
assert.equal((await req('/communication-admin/reports',{status:null,category:null,before:null,limit:25})).status,403);
role='employer';owner=employer;assert.equal((await chat.thread({applicationId})).participantId,candidate);
role='admin';owner=admin;assert.equal((await req('/communication/application-inbox',listInput)).status,403);
const moderation=createApplicationModerationClient(clientConfig);
assert.equal((await moderation('list',{status:null,category:null,before:null,limit:25})).rows[0].id,reportId);
assert.equal((await moderation('evidence',{reportId})).message.message_id,id(10));
assert.equal((await moderation('resolve',{reportId,decision:'resolved',reason:'Synthetic review',confirmation:true})).event.decision,'resolved');
assert.equal((await moderation('audit',{reportId})).event.reviewer_id,admin);
console.log('PASS review communication router: real client-handler composition, independent gates, participant/admin separation and credential-bound admission');
