import assert from 'node:assert/strict';
import {projectFounderSecurityIncidentSummary as project,deriveFounderSecurityIncidentInsights as derive} from '../server/proposals/founder-security-incident-intelligence.mjs';
const now=()=>Date.parse('2026-12-05T03:40:00Z'),options={now};
const summary={as_of:'2026-12-05T03:39:00.123456+00:00',total:9,open:3,investigating:2,resolved:4,active_critical:1,active_high:2,created_24h:2,privateNote:'PRIVATE'};
const snapshot={complete:true,summary},result=derive(snapshot,options);
assert.equal(result.summary.active,5);assert.equal(result.summary.otherActive,2);assert.equal(result.summary.asOf,'2026-12-05T03:39:00.123Z');
assert.deepEqual(result.alerts.map(x=>[x.code,x.priority,x.count]),[['active_critical_review','P0',1],['active_high_review','P1',2],['other_active_review','P2',2],['recent_record_review','P2',2]]);
assert.ok(Object.isFrozen(result.summary)&&Object.isFrozen(result.alerts[0]));
assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
for(const k of ['automatedActionsEnabled','deliveryEnabled','productionReleaseAuthorized'])assert.equal(result[k],false);
for(const invalid of [{total:8},{active_high:5},{created_24h:10},{open:-1},{open:'3'},{as_of:'2026-12-05T03:41:00Z'},{as_of:'2026-12-05T03:34:59Z'},{as_of:'2026-02-30T00:00:00Z'},{as_of:'2026-12-05T10:39:00+07:00'}])assert.throws(()=>project({complete:true,summary:{...summary,...invalid}},options));
assert.throws(()=>project({...snapshot,complete:false},options));assert.throws(()=>project(snapshot,{now,maxAgeMs:300001}));assert.throws(()=>project(snapshot,{now:()=>NaN}));
// PostgreSQL microseconds must not turn future evidence into current evidence.
for(const as_of of ['2026-12-05T03:40:00.000001Z','2026-12-05T03:40:00.000999+00:00'])assert.throws(()=>project({complete:true,summary:{...summary,as_of}},options));
for(const as_of of ['2026-12-05T03:40:00.000000Z','2026-12-05T03:39:59.999999Z','2026-12-05T03:35:00.000001Z','2026-12-05T03:35:00.000000Z'])assert.equal(project({complete:true,summary:{...summary,as_of}},options).total,9);
assert.throws(()=>project({complete:true,summary:{...summary,as_of:'2026-12-05T03:34:59.999999Z'}},options));
assert.throws(()=>project(snapshot,{now:()=>8640000000000001}));
const zero=derive({complete:true,summary:{as_of:'2026-12-05T03:40:00Z',total:0,open:0,investigating:0,resolved:0,active_critical:0,active_high:0,created_24h:0}},options);
assert.deepEqual(zero.alerts,[]);assert.match(zero.scope,/not confirmed breaches/);assert.equal(zero.productionReleaseAuthorized,false);
console.log('PASS founder incident intelligence: fresh evidence, reconciled counts, priorities, privacy and no security clearance');

import {createFounderSecurityIncidentHandler} from '../server/proposals/founder-security-incident-http.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
{
 const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founderId=id(50),sessionId=id(51);
 const origin='https://fixture.invalid',token='synthetic.fixture.token';
 let mode='normal',connections=0,verifications=0,admissions=0,queries=[],released=[];
 const config={enabled:true,origin,founderId,now,authorizeRequest:async credential=>{assert.equal(credential,token);admissions++;return {actorId:mode==='foreign'?id(52):founderId,allowed:mode!=='limited'};},verifyCredential:async credential=>{assert.equal(credential,token);verifications++;return {sub:founderId,session_id:mode==='changed_session'&&verifications>1?id(53):sessionId,role:'authenticated',is_anonymous:false,exp:now()/1000+60};},incidentConnect:async()=>{
  connections++;let checks=0;
  return {query:async(sql,params)=>{
   queries.push(sql);
   if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
   if(sql.startsWith('select set_config'))return {rows:[{}]};
   if(sql.startsWith('select id from auth.users'))return {rows:[{id:founderId}]};
   if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='missing_session'?[]:[{id:sessionId}]};
   if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founderId,active:true,administrator:!(mode==='revoked'&&checks===2)}]};}
   if(sql==='select public.admin_security_incident_summary() as summary'){assert.equal(params,undefined);return {rows:[{summary:mode==='stale'?{...summary,as_of:'2026-12-04T00:00:00Z'}:mode==='invalid'?{...summary,total:0}:summary}]};}
   throw Error('Unexpected query');
  },release:async discard=>released.push(discard)};
 }};
 const req=({url=origin+'/business-admin/security-incidents-summary',headerOrigin=origin,method='POST',credential=token,body}={})=>new Request(url,{method,headers:{origin:headerOrigin,authorization:'Bearer '+credential},...(body===undefined?{}:{body})});
 const handle=createFounderSecurityIncidentHandler(config);
 assert.equal((await createFounderSecurityIncidentHandler({...config,enabled:false})(req())).status,503);
 assert.equal((await createBusinessAdministrationRouter({enabled:true,origin})(req())).status,503);
 assert.equal((await handle(req({url:'https://foreign.invalid/business-admin/security-incidents-summary'}))).status,403);
 assert.equal((await handle(req({headerOrigin:'https://foreign.invalid'}))).status,403);
 assert.equal((await handle(req({method:'GET'}))).status,405);
 assert.equal((await handle(req({body:'{}'}))).status,400);
 assert.equal((await handle(req({url:origin+'/business-admin/security-incidents-summary?actor=forged'}))).status,400);
 assert.equal((await handle(req({credential:'invalid'}))).status,401);assert.equal(admissions,0);assert.equal(connections,0);
 const response=await handle(req());assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);assert.deepEqual((await response.json()).report,result);assert.deepEqual(released,[false]);assert.equal(verifications,4);
 for(const [scenario,status] of [['foreign',403],['limited',429]]){mode=scenario;assert.equal((await handle(req())).status,status);}
 assert.equal(connections,1);
 for(const scenario of ['missing_session','invalid','stale','revoked','changed_session']){
  mode=scenario;queries=[];verifications=0;assert.equal((await handle(req())).status,503);assert.equal(released.at(-1),true);
  if(['missing_session','changed_session'].includes(scenario))assert.ok(!queries.some(q=>q.includes('admin_security_incident_summary')));
 }
}
console.log('PASS founder security incident HTTP: closed route, existing aggregate RPC, bound session, fresh evidence and no writes');

import {formatFounderIncidentSummary} from '../server/proposals/telegram-founder-incident-summary.mjs';
assert.match(formatFounderIncidentSummary(snapshot,{now}),/P0 \| Active critical: 1/);
assert.match(formatFounderIncidentSummary(snapshot,{now,locale:'km'}),/ហេតុការណ៍សុវត្ថិភាព/);
assert.match(formatFounderIncidentSummary(snapshot,{now,locale:'zh'}),/已记录安全事件/);
assert.doesNotMatch(formatFounderIncidentSummary(snapshot,{now}),/PRIVATE/);
assert.throws(()=>formatFounderIncidentSummary({complete:false},{now}));
assert.throws(()=>formatFounderIncidentSummary(snapshot,{now:()=>Date.parse('2026-12-06T00:00:00Z')}));
console.log('PASS founder incident summary presentation: multilingual, aggregate-only, stale evidence rejected');

import {createFounderIncidentSnapshotReader} from '../server/proposals/telegram-founder-incident-adapter.mjs';
{
 const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founderId=id(80),sessionId=id(81),credential='synthetic.founder.credential';
 let mode='normal',credentials=0,verifications=0,admissions=0,reads=0,queries=[],released=[];
 const connection=async role=>{
  if(role==='admission')admissions++;else reads++;
  let checks=0;
  return {query:async(sql,params)=>{
   queries.push([role,sql]);
   if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
   if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
   if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
   if(sql.startsWith('select set_config'))return {rows:[{}]};
   if(sql.startsWith('select id from auth.users'))return {rows:[{id:founderId}]};
   if(sql.startsWith('select id from auth.sessions'))return {rows:mode==='missing_session'||(mode==='lost_after_admission'&&role==='incident')?[]:[{id:sessionId}]};
   if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founderId,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&role==='incident'&&checks===2)}]};}
   if(sql.startsWith('select private.consume_account_access_rate_limit')){assert.equal(role,'admission');return {rows:[{allowed:mode!=='limited'}]};}
   if(sql==='select public.admin_security_incident_summary() as summary'){assert.equal(role,'incident');return {rows:[{summary:mode==='stale'?{...summary,as_of:'2026-12-04T00:00:00Z'}:summary}]};}
   throw Error('Unexpected SQL');
  },release:async discard=>released.push([role,discard])};
 };
 const config={founderId,now,getCredential:async()=>{credentials++;return credential;},verifyCredential:async supplied=>{
  assert.equal(supplied,credential);verifications++;
  return {sub:mode==='wrong_founder'?id(99):founderId,role:'authenticated',is_anonymous:false,session_id:mode==='changed_session'&&verifications>1?id(82):sessionId,exp:now()/1000+60};
 },admissionConnect:()=>connection('admission'),incidentConnect:()=>connection('incident')};
 assert.deepEqual(await createFounderIncidentSnapshotReader(config)(),{complete:false});assert.equal(credentials,0);
 const reader=createFounderIncidentSnapshotReader({...config,enabled:true});
 assert.deepEqual(await reader({actorId:founderId}),{complete:false});assert.equal(credentials,0);
 const fresh=await reader();assert.equal(fresh.complete,true);assert.equal(fresh.summary.total,9);assert.doesNotMatch(JSON.stringify(fresh),/PRIVATE|credential/);assert.equal(admissions,1);assert.equal(reads,1);
 assert.ok(Object.isFrozen(fresh.summary));assert.equal(queries.filter(([role,sql])=>role==='incident'&&sql.includes('admin_security_incident_summary')).length,1);
 for(const [failure,a,b] of [['wrong_founder',0,0],['changed_session',0,0],['denied',1,0],['limited',1,0],['missing_session',1,0],['lost_after_admission',1,1],['revoked',1,1],['stale',1,1]]){
  mode=failure;verifications=admissions=reads=0;queries=[];released=[];
  assert.deepEqual(await reader(),{complete:false});assert.equal(admissions,a);assert.equal(reads,b);
  if(b){assert.equal(released.at(-1)[0],'incident');assert.equal(released.at(-1)[1],true);}
 }
 const {createTelegramDualBotReview}=await import('../server/proposals/telegram-dual-bot-composition.mjs');
 const seen=new Set(),secret='f'.repeat(32),userSecret='u'.repeat(32);
 const service=createTelegramDualBotReview({reviewEnabled:true,gates:{founderWebhook:true,securityIncidentSummary:true,executiveReport:true},user:{webhookSecret:userSecret},founder:{id:42,webhookSecret:secret,now,readIncidentSnapshot:reader,admitUpdate:async({updateId})=>{if(seen.has(updateId))return false;seen.add(updateId);return true;}}});
 const request=(updateId,actor,text)=>({method:'POST',secretHeader:secret,body:JSON.stringify({update_id:updateId,message:{chat:{type:'private',id:actor},from:{id:actor,is_bot:false},text}})});
 mode='normal';verifications=admissions=reads=0;
 assert.equal((await service.founderWebhook(request(1,7,'/incidents'))).body,null);assert.equal(reads,0);
 const reply=await service.founderWebhook(request(2,42,'/incidents'));assert.match(reply.body.text,/Total recorded: 9/);assert.doesNotMatch(reply.body.text,/PRIVATE|credential/);assert.equal(reads,1);
 assert.equal((await service.founderWebhook(request(2,42,'/incidents'))).body,null);assert.equal(reads,1);
 const report=await service.founderWebhook(request(3,42,'/report'));assert.match(report.body.text,/Incident register available/);assert.match(report.body.text,/Active critical incidents: 1/);assert.equal(reads,2);
 mode='missing_session';const denied=await service.founderWebhook(request(4,42,'/incidents'));assert.equal(denied.body.text,'Summary unavailable.');
 assert.equal((await service.founderNotification({})).status,'unavailable');
}
console.log('PASS trusted incident snapshot adapter: separate admission and read connections, session binding, denied scope and fresh evidence');
