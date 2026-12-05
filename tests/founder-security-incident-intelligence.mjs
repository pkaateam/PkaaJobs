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
