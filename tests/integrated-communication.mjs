import assert from 'node:assert/strict';
import {createIntegratedCommunication as make} from '../server/proposals/integrated-communication.mjs';
import {createApplicationMessagingClient} from '../client/proposals/application-messaging-client.mjs';
import {createApplicationInboxClient} from '../client/proposals/application-inbox-client.mjs';
import {createApplicationModerationClient} from '../client/proposals/application-moderation-dashboard.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://review.example.invalid',candidate=id(1),employer=id(2),admin=id(3),sessionId=id(4),applicationId=id(5),reportId=id(6),created_at='2026-12-03T00:00:00.123456Z';
const credential='synthetic.fixture.token',clock=Date.parse('2026-12-03T00:00:00Z');
let owner=candidate,role='candidate',generation=1,mode='normal',admissions=[],connections=[],releases=[],queries=[];
let messages=[{id:id(10),application_id:applicationId,sender_id:employer,body:'Synthetic incoming',created_at}],read=false,blocked=false,report=null,event=null;
function connection(kind){
 connections.push(kind);assert.equal(kind,role==='admin'?'moderator':'participant');
 const actor=owner;
 return {query:async(sql,args)=>{
  queries.push({kind,sql,args});
  if(sql.includes('current_user::text as capability')){
   const r={capability:'pkaa_communication_'+kind,login:'fixture_login_'+kind,capability_login:false,login_enabled:true,member:true,extra_memberships:mode==='extraMembership',database_owner:false};
   for(const k of ['super','bypass','createrole','createdb','replication','inherit']){r['capability_'+k]=false;r['login_'+k]=false;}
   if(mode==='wrongPool')r.capability='pkaa_communication_moderator';
   if(mode==='elevatedPool')r.login_super=true;
   return {rows:[r]};
  }
  if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
  if(sql==='commit')return {command:mode==='commitFailure'?'ROLLBACK':'COMMIT'};
  if(sql.startsWith('set ')||sql.startsWith('select set_config')||sql.includes('pg_advisory_xact_lock'))return {rows:[{}]};
  if(sql.includes('private.communication_admit_participant')){
   assert.equal(kind,'participant');assert.equal(args[0],sessionId);assert.equal(args[1],role);
   if(mode==='durableBackendFailure')throw Error('Synthetic admission failure');
   if(mode==='durableRoleChange')role='employer';
   return {rows:[{admitted:mode!=='durableQuotaDenied'}]};
  }
  if(sql.includes('private.communication_admit_moderator')){
   assert.equal(kind,'moderator');assert.equal(args[0],sessionId);return {rows:[{admitted:mode!=='durableQuotaDenied'}]};
  }
  if(sql.includes('private.communication_lock_participant_session')){assert.equal(kind,'participant');assert.deepEqual(args,[sessionId,role]);return {rows:[{active:mode!=='missingSession'}]};}
  if(sql.includes('private.communication_lock_moderator_session')){assert.equal(kind,'moderator');assert.deepEqual(args,[sessionId]);return {rows:[{active:mode!=='missingSession'}]};}
  if(sql.includes('private.communication_lock_application')){assert.equal(kind,'participant');assert.deepEqual(args,[applicationId,role]);return {rows:mode==='foreignApplication'?[]:[{id:applicationId,applicant_id:candidate,owner_id:employer}]};}
  if(sql.includes('private.communication_lock_report')){assert.equal(kind,'moderator');assert.deepEqual(args,[reportId]);return {rows:[{id:reportId,status:report.status}]};}
  if(sql.startsWith('select id from auth.users'))return {rows:[{id:actor}]};
  if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='missingSession'?[]:[{id:sessionId}]};
  if(sql.startsWith('select user_id'))return {rows:[{user_id:actor}]};
  if(sql.startsWith('select a.id'))return {rows:mode==='foreignApplication'?[]:[{id:applicationId,applicant_id:candidate,owner_id:employer}]};
  if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,session:true,role_ok:true,permitted:true,can_send:!blocked,administrator:role==='admin'}]};
  if(sql.startsWith('select id,application_id'))return {rows:[...messages].reverse()};
  if(sql.includes('from private.application_message_inbox')){assert.deepEqual(args,[role,null,null,26]);return {rows:[{application_id:applicationId,last_message_id:messages.at(-1).id,last_message_at:created_at,unread_count:read?'0':'1'}]};}
  if(sql.startsWith('select private.can_access_application_message'))return {rows:[{permitted:true,can_send:!blocked}]};
  if(sql.startsWith('select private.mark_application_messages_read')){assert.deepEqual(args,[applicationId,[id(10)]]);read=true;return {rows:[{marked:1}]};}
  if(sql.startsWith('select private.record_application_message')){assert.equal(args[0],applicationId);const m={id:id(11),application_id:applicationId,sender_id:actor,body:args[2],created_at};messages.push(m);return {rows:[{result:{status:'recorded',requestId:args[1],message:m}}]};}
  if(sql.startsWith('insert into public.application_message_blocks')){blocked=true;return {rows:[]};}
  if(sql.startsWith('delete from public.application_message_blocks')){blocked=false;return {rows:[]};}
  if(sql.includes('as own_blocked'))return {rows:[{own_blocked:blocked}]};
  if(sql.startsWith('select id from public.application_messages')){assert.deepEqual(args,[id(10),applicationId,employer]);return {rows:[{id:id(10)}]};}
  if(sql.startsWith('insert into public.application_message_reports')){if(report)return {rows:[]};report={id:reportId,message_id:id(10),category:args[2],status:'pending',created_at};return {rows:[{id:reportId}]};}
  if(sql.startsWith('select id,message_id'))return {rows:report?[report]:[]};
  if(sql.includes('private.application_message_report_evidence'))return {rows:[{report_id:reportId,message_id:id(10),sender_id:employer,body:messages[0].body,created_at}]};
  if(sql.startsWith('select id,status'))return {rows:[{id:reportId,status:report.status}]};
  if(sql.startsWith('select private.resolve_application_message_report')){report.status=args[1];event={id:id(12),reviewer_id:actor,report_id:reportId,decision:args[1],created_at};return {rows:[{report_id:reportId}]};}
  if(sql.includes('from public.application_message_report_events'))return {rows:event?[event]:[]};
  throw Error('Unexpected SQL: '+sql);
 },release:async destroy=>releases.push({kind,destroy})};
}
const config={origin,now:()=>clock,connectParticipant:async()=>connection('participant'),connectModerator:async()=>connection('moderator'),verifyCredential:async token=>{assert.equal(token,credential);return {sub:owner,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},verifySession:async token=>{assert.equal(token,credential);return {verified:true,anonymous:false,ownerId:owner,sessionId,role};},admit:async scope=>{assert.equal(scope.credential,credential);admissions.push(scope.operation);return mode!=='rateLimited';}};
const features={thread:true,submit:true,inbox:true,read:true,safety:true,moderationList:true,moderationEvidence:true,moderationResolve:true,moderationAudit:true};
const router=make({...config,enabled:true,features});
const req=(path,body,handler=router)=>handler(new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+credential,'content-type':'application/json'},body:JSON.stringify(body)}));
const list={before:null,limit:25};
assert.equal((await req('/communication/application-inbox',list,make({origin,features}))).status,503);
assert.equal((await req('/communication/application-read',{applicationId,messageIds:[id(10)]},make({...config,enabled:true,features:{inbox:true}}))).status,503);
assert.throws(()=>make({...config,enabled:true,features,connectModerator:config.connectParticipant}));
assert.throws(()=>make({...config,enabled:true,features,connectModerator:undefined}));
assert.equal(connections.length,0);
const clientConfig={enabled:true,origin,getSession:()=>({owner,generation,role,verified:true,verifiedAdmin:role==='admin',accessToken:credential}),ensureSession:async()=>{},fetchImpl:(url,opts)=>router(new Request(url,{...opts,headers:{...opts.headers,origin}}))};
const chat=createApplicationMessagingClient({...clientConfig,newId:()=>id(20)}),inbox=createApplicationInboxClient(clientConfig);
const thread=await chat.thread({applicationId});assert.equal(thread.participantId,employer);
assert.equal((await inbox.list()).rows[0].unread_count,1);assert.equal((await inbox.markVisibleRead(thread)).marked,1);assert.equal((await inbox.list()).rows[0].unread_count,0);
assert.equal((await chat.send({applicationId,body:'Synthetic reply'})).message.sender_id,candidate);
assert.equal((await req('/communication/application-safety',{applicationId,action:'block'})).status,200);
const sendBody={applicationId,requestId:id(21),body:'Blocked reply'};
assert.equal((await req('/communication/application-messages',sendBody)).status,403);assert.equal(messages.length,2);
assert.equal((await req('/communication/application-safety',{applicationId,action:'unblock'})).status,200);
assert.equal((await req('/communication/application-safety',{applicationId,action:'report',messageId:id(10),category:'spam',reason:'Synthetic report'})).status,200);
assert.equal((await req('/communication-admin/reports',{status:null,category:null,before:null,limit:25})).status,403);
mode='missingSession';assert.equal((await req('/communication/application-inbox',list)).status,503);assert.equal(releases.at(-1).destroy,true);
for(const bad of ['extraMembership','wrongPool','elevatedPool']){
 mode=bad;const prior=queries.length;assert.equal((await req('/communication/application-inbox',list)).status,503);
 assert.equal(releases.at(-1).destroy,true);assert.equal(queries.length,prior+1);
}
mode='rateLimited';const count=connections.length;assert.equal((await req('/communication/application-inbox',list)).status,429);assert.equal(connections.length,count);
mode='normal';role='employer';owner=employer;generation++;assert.equal((await chat.thread({applicationId})).participantId,candidate);
role='admin';owner=admin;generation++;assert.equal((await req('/communication/application-inbox',list)).status,403);
const mod=createApplicationModerationClient(clientConfig);
assert.equal((await mod('list',{status:null,category:null,before:null,limit:25})).rows[0].id,reportId);
assert.equal((await mod('evidence',{reportId})).message.message_id,id(10));
assert.equal((await mod('resolve',{reportId,decision:'resolved',reason:'Synthetic review',confirmation:true})).event.decision,'resolved');
assert.equal((await mod('audit',{reportId})).event.reviewer_id,admin);
assert.equal((await req('/communication-admin/suspend',{})).status,404);
assert.ok(connections.includes('participant')&&connections.includes('moderator'));assert.ok(admissions.length>0);
assert.ok(queries.some(q=>q.sql.includes('pg_advisory_xact_lock')));assert.equal(connections.length,releases.length);
assert.ok(queries.some(q=>q.sql.includes('private.communication_lock_participant_session')));
assert.ok(queries.some(q=>q.sql.includes('private.communication_lock_moderator_session')));
assert.ok(queries.some(q=>q.sql.includes('private.communication_lock_report')));
assert.ok(!queries.some(q=>/from auth\.(users|sessions)|from public\.user_roles/.test(q.sql)));
assert.ok(!queries.some(q=>q.sql.includes('for update')||q.sql.includes('for share')));
console.log('PASS review integrated communication: real clients, router and stores against synthetic SQL connections; role separation and fail-closed gates');

const {admit:unusedAdmission,...durableConfig}=config;
assert.throws(()=>make({...config,enabled:true,features,durableAdmission:true}),/one communication admission/);
const durableRouter=make({...durableConfig,enabled:true,features,durableAdmission:true});
owner=candidate;role='candidate';generation++;mode='durableQuotaDenied';
let startQueries=queries.length;
assert.equal((await req('/communication/application-inbox',list,durableRouter)).status,429);
assert.ok(queries.slice(startQueries).some(q=>q.sql.includes('communication_admit_participant')));
assert.ok(!queries.slice(startQueries).some(q=>q.sql.includes('application_message_inbox_for_role')));
assert.equal(releases.at(-1).destroy,false);
mode='durableBackendFailure';startQueries=queries.length;
assert.equal((await req('/communication/application-inbox',list,durableRouter)).status,503);
assert.ok(queries.slice(startQueries).some(q=>q.sql==='rollback'));
assert.equal(releases.at(-1).destroy,true);
mode='normal';
assert.equal((await req('/communication/application-inbox',list,durableRouter)).status,200);
owner=admin;role='admin';generation++;
assert.equal((await req('/communication-admin/reports',{status:null,category:null,before:null,limit:25},durableRouter)).status,200);
assert.ok(queries.some(q=>q.sql.includes('communication_admit_moderator')));
console.log('PASS durable admission composition: confirmed quota rejection, unavailable backend rollback, no downstream execution, separate moderator capability');
 // The admission transaction must never authorize business execution on an
 // ambiguous commit or on a role change observed after quota reservation.
 owner=candidate;role='candidate';generation++;
 for(const failure of ['commitFailure','durableRoleChange']){
  mode=failure;startQueries=queries.length;const beforeConnections=connections.length;
  assert.equal((await req('/communication/application-inbox',list,durableRouter)).status,503);
  const operations=queries.slice(startQueries);
  assert.ok(operations.some(q=>q.sql.includes('communication_admit_participant')));
  assert.ok(operations.some(q=>q.sql==='rollback'));
  assert.ok(!operations.some(q=>q.sql.includes('application_message_inbox_for_role')));
  assert.equal(connections.length,beforeConnections+1);
  assert.equal(releases.at(-1).destroy,true);
  if(failure==='durableRoleChange')assert.ok(!operations.some(q=>q.sql==='commit'));
  role='candidate';
 }
 mode='normal';startQueries=queries.length;
 assert.equal((await req('/communication/application-inbox',list,durableRouter)).status,200);
 const completed=queries.slice(startQueries);
 const admissionIndex=completed.findIndex(q=>q.sql.includes('communication_admit_participant'));
 const commitIndex=completed.findIndex(q=>q.sql==='commit');
 const businessIndex=completed.findIndex(q=>q.sql.includes('application_message_inbox_for_role'));
 assert.ok(admissionIndex>=0&&commitIndex>admissionIndex&&businessIndex>commitIndex,'Admission must commit before business execution');
 assert.equal(connections.length,releases.length);
 console.log('PASS durable admission role-change rollback, uncertain commit denial and confirmed commit-before-business ordering');

