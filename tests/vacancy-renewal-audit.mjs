import assert from 'node:assert/strict';
import {createVacancyRenewalAudit,projectRenewalAudit,validateRenewalAuditFilter} from '../server/proposals/vacancy-renewal-audit.mjs';
import {createVacancyRenewalAuditHandler} from '../server/proposals/vacancy-renewal-audit-http.mjs';
import {createRecruitmentAdminRouter} from '../server/proposals/recruitment-admin-router.mjs';
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',eventId='94000000-0000-4000-8000-000000000003',now=()=>Date.parse('2026-12-04T00:00:00Z');
const f={mode:'receipt',sourceId:'fixture',eventId,expectedThrough:'2026-12-31',permissionThrough:'2027-12-31'},r={...f,createdAt:'2026-12-04T00:00:00.123456Z',priorReference:'SECRET',actorId:actor};
const receipt=projectRenewalAudit([r],f);assert.equal(receipt.status,'recorded');assert.equal(receipt.activationAuthorized,false);assert.ok(!JSON.stringify(receipt).includes('SECRET'));assert.equal(projectRenewalAudit([],f).retryAuthorized,false);
assert.throws(()=>projectRenewalAudit([{...r,permissionThrough:'2028-12-31'}],f));assert.throws(()=>validateRenewalAuditFilter({...f,actorId:actor}));
const history={mode:'history',sourceId:'fixture',limit:1},older={...r,eventId:session,createdAt:'2026-12-04T00:00:00.123455Z'},page=projectRenewalAudit([r,older],history);
assert.deepEqual(page.nextCursor,{createdAt:r.createdAt,eventId});assert.throws(()=>projectRenewalAudit([older,r],history));assert.ok(!JSON.stringify(page).includes('SECRET'));
const calls=[],client={release:async()=>{},query:async(q,p)=>{
 calls.push(q);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config')||q.startsWith('lock table'))return {rows:[]};
 if(q.includes('from private.vacancy_source_renewal_events')){assert.ok(q.includes('actor_id=$1::uuid'));assert.ok(!q.includes('prior_reference'));assert.deepEqual(p,[actor,'fixture',eventId]);return {rows:[r]};}throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})};
await assert.rejects(createVacancyRenewalAudit(deps)('token',actor,f));assert.deepEqual(await createVacancyRenewalAudit({...deps,enabled:true})('token',actor,f),receipt);
assert.ok(calls.every(q=>!/^(insert|update|delete)/i.test(q)));
const origin='https://fixture.invalid',req=v=>new Request(origin+'/vacancy-import/renewal-audit',{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(v)});
const handler=createVacancyRenewalAuditHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),audit:async(t,a,v)=>v.mode==='receipt'?{...receipt,private:'SECRET'}:page});
assert.deepEqual(await (await handler(req(f))).json(),{status:'ok',audit:receipt});assert.deepEqual(await (await handler(req(history))).json(),{status:'ok',audit:page});
assert.equal((await handler(req({...f,actorId:actor}))).status,400);assert.equal((await createRecruitmentAdminRouter({origin,features:{renewalAudit:true}})(req(f))).status,503);
// Rejected requests must never reach the audit adapter.
let auditCalls=0;
const guarded=createVacancyRenewalAuditHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),audit:async()=>{auditCalls++;return receipt;}});
const headers={origin,authorization:'Bearer a.b.c','content-type':'application/json'};
for(const [url,method,h,body,status] of [
 [origin+'/vacancy-import/renewal-audit','GET',headers,undefined,405],
 [origin+'/vacancy-import/renewal-audit','POST',{...headers,origin:'https://other.invalid'},JSON.stringify(f),403],
 [origin+'/vacancy-import/renewal-audit?extra=1','POST',headers,JSON.stringify(f),400],
 [origin+'/vacancy-import/renewal-audit','POST',{...headers,authorization:'Bearer invalid'},JSON.stringify(f),401],
 [origin+'/vacancy-import/renewal-audit','POST',{...headers,'content-type':'text/plain'},JSON.stringify(f),400],
 [origin+'/vacancy-import/renewal-audit','POST',headers,' '.repeat(2049),400]
]){
 const response=await guarded(new Request(url,{method,headers:h,body}));
 assert.equal(response.status,status);
 assert.equal(response.headers.get('cache-control'),'no-store, private');
 assert.equal(response.headers.get('vary'),'Origin, Authorization');
}
assert.equal(auditCalls,0);
assert.equal((await guarded(req(f))).status,200);assert.equal(auditCalls,1);
// Authorization failures and throttled sessions must never query private audit data.
let deniedAuditCalls=0;
for(const [authorizeRequest,status] of [
 [async()=>{throw Error('Synthetic private authorization failure');},403],
 [async()=>null,403],
 [async()=>({actorId:'invalid',allowed:true}),403],
 [async()=>({actorId:actor,allowed:'true'}),403],
 [async()=>({actorId:actor,allowed:false}),429]
]){
 const protectedHandler=createVacancyRenewalAuditHandler({enabled:true,origin,authorizeRequest,audit:async()=>{deniedAuditCalls++;return receipt;}});
 const response=await protectedHandler(req(f));
 assert.equal(response.status,status);
 assert.ok(!JSON.stringify(await response.json()).includes('Synthetic private authorization failure'));
 assert.equal(response.headers.get('cache-control'),'no-store, private');
}
assert.equal(deniedAuditCalls,0);
// Untrusted adapter output cannot grant activation, authorize retries or disclose a mismatched receipt.
for(const result of [
 {...receipt,activationAuthorized:true},
 {...receipt,retryAuthorized:true},
 {...receipt,historicalOnly:false},
 {...receipt,sourceId:'another-source'},
 {...receipt,eventId:session},
 {...receipt,permissionThrough:'2028-12-31'}
]){
 const protectedHandler=createVacancyRenewalAuditHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),audit:async()=>result});
 const response=await protectedHandler(req(f));
 assert.equal(response.status,503);
 assert.deepEqual(await response.json(),{status:'unavailable'});
}
// Equal timestamps require UUID ordering; cursor boundaries must remain exclusive.
const tied={...r,eventId:session};
const tiedPage=projectRenewalAudit([r,tied],history);
assert.deepEqual(tiedPage.nextCursor,{createdAt:r.createdAt,eventId:r.eventId});
const nextFilter={...history,cursor:tiedPage.nextCursor};
const nextPage=projectRenewalAudit([tied],nextFilter);
assert.deepEqual(nextPage.records.map(x=>x.eventId),[session]);
assert.equal(nextPage.nextCursor,null);
assert.throws(()=>projectRenewalAudit([r],nextFilter));
assert.throws(()=>projectRenewalAudit([tied,r],history));
assert.throws(()=>projectRenewalAudit([{...r,sourceId:'another-source'}],history));
for(const invalid of [{...history,limit:0},{...history,limit:51},{...history,cursor:{createdAt:'2026-12-04T00:00:00.123Z',eventId}},{...history,cursor:{createdAt:r.createdAt,eventId:'invalid'}}])assert.throws(()=>validateRenewalAuditFilter(invalid));
// Never expose an inconsistent or fabricated continuation cursor.
for(const result of [
 {...page,nextCursor:{...page.nextCursor,eventId:session}},
 {...page,nextCursor:{...page.nextCursor,createdAt:older.createdAt}},
 {...page,records:[],nextCursor:page.nextCursor},
 {...page,records:[{...r,sourceId:'another-source'}]}
]){
 const protectedHandler=createVacancyRenewalAuditHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),audit:async()=>result});
 const response=await protectedHandler(req(history));
 assert.equal(response.status,503);
 assert.deepEqual(await response.json(),{status:'unavailable'});
}
// Exercise transaction-level history scoping and live-session revalidation.
for(const scenario of ['valid','missing-session','lost-role','changed-credential']){
 let sessionChecks=0,roleChecks=0,credentialChecks=0,historyQueries=0;
 const transactions=[],releases=[];
 const historyClient={release:async discard=>{releases.push(discard);},query:async(q,p)=>{
  if(['begin','commit','rollback'].includes(q)){transactions.push(q);return {command:q.toUpperCase()};}
  if(q.startsWith('select set_config'))return {rows:[]};
  if(q.includes('from auth.users'))return {rows:[{id:actor}]};
  if(q.includes('from auth.sessions')){
   assert.deepEqual(p,[session,actor]);sessionChecks++;
   return {rows:scenario==='missing-session'?[]:[{id:session}]};
  }
  if(q.includes('private.is_admin()')){
   roleChecks++;return {rows:[{actor,active:true,administrator:!(scenario==='lost-role'&&roleChecks===2)}]};
  }
  if(q.includes('from private.vacancy_source_renewal_events')){
   historyQueries++;
   assert.ok(q.includes('actor_id=$1::uuid')&&q.includes('(created_at,event_id)<($3::timestamptz,$4::uuid)'));
   assert.ok(q.includes('order by created_at desc,event_id desc limit $5')&&!q.includes('prior_reference'));
   assert.deepEqual(p,[actor,'fixture',r.createdAt,r.eventId,2]);
   return {rows:[tied]};
  }
  throw Error('Unexpected history SQL');
 }};
 const historyAudit=createVacancyRenewalAudit({enabled:true,now,connect:async()=>historyClient,verifyCredential:async()=>{
  credentialChecks++;
  return {sub:actor,session_id:scenario==='changed-credential'&&credentialChecks===2?eventId:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600};
 }});
 if(scenario==='valid'){
  assert.deepEqual(await historyAudit('token',actor,nextFilter),nextPage);
  assert.deepEqual(transactions,['begin','commit']);assert.deepEqual(releases,[false]);
  assert.equal(sessionChecks,2);assert.equal(roleChecks,2);
 }else{
  await assert.rejects(historyAudit('token',actor,nextFilter));
  assert.deepEqual(transactions,['begin','rollback']);assert.deepEqual(releases,[true]);
 }
 assert.equal(historyQueries,scenario==='missing-session'?0:1);
}
// A different valid administrator must not inherit another administrator's receipt.
const secondAdmin='94000000-0000-4000-8000-000000000004';
const secondSession='94000000-0000-4000-8000-000000000005';
for(const requestedActor of [secondAdmin,actor]){
 const statements=[],released=[];
 const scopedClient={release:async discard=>released.push(discard),query:async(q,p)=>{
  statements.push(q);
  if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};
  if(q.startsWith('select set_config')){assert.equal(p[1],secondAdmin);return {rows:[]};}
  if(q.includes('from auth.users')){assert.deepEqual(p,[secondAdmin]);return {rows:[{id:secondAdmin}]};}
  if(q.includes('from auth.sessions')){assert.deepEqual(p,[secondSession,secondAdmin]);return {rows:[{id:secondSession}]};}
  if(q.includes('private.is_admin()'))return {rows:[{actor:secondAdmin,active:true,administrator:true}]};
  if(q.startsWith('lock table'))return {rows:[]};
  if(q.includes('from private.vacancy_source_renewal_events')){
   assert.ok(q.includes('actor_id=$1::uuid'));
   assert.deepEqual(p,[secondAdmin,'fixture',eventId]);
   return {rows:[]};
  }
  throw Error('Unexpected second-administrator SQL');
 }};
 const scopedAudit=createVacancyRenewalAudit({enabled:true,now,connect:async()=>scopedClient,verifyCredential:async()=>({sub:secondAdmin,session_id:secondSession,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})});
 if(requestedActor===secondAdmin){
  const absent=await scopedAudit('second-admin-token',requestedActor,f);
  assert.deepEqual(absent,projectRenewalAudit([],f));
  assert.equal(absent.retryAuthorized,false);assert.equal(absent.activationAuthorized,false);
  assert.equal(statements.filter(q=>q.includes('from private.vacancy_source_renewal_events')).length,1);
  assert.deepEqual(released,[false]);
 }else{
  await assert.rejects(scopedAudit('second-admin-token',requestedActor,f));
  assert.deepEqual(statements,[]);assert.deepEqual(released,[true]);
 }
}
// Inclusive UTC range, exact response scope and bounded input.
const dated={...history,from:'2026-12-04',through:'2026-12-04'};
const datedPage=projectRenewalAudit([r,older],dated);
assert.equal(datedPage.from,dated.from);assert.equal(datedPage.through,dated.through);
assert.deepEqual(datedPage.records,page.records);
for(const bad of [{...history,from:'2026-12-04'},{...dated,through:'2026-12-03'},{...dated,from:'2025-12-03'},{...dated,from:'2026-11-31'}])assert.throws(()=>validateRenewalAuditFilter(bad));
assert.throws(()=>projectRenewalAudit([{...r,createdAt:'2026-12-05T00:00:00.000000Z'}],dated));
assert.throws(()=>projectRenewalAudit([{...r,createdAt:'2026-12-03T23:59:59.999999Z'}],dated));
for(const [result,status] of [[datedPage,200],[page,503],[{...datedPage,through:'2026-12-05'},503]]){
 const handler=createVacancyRenewalAuditHandler({enabled:true,origin,authorizeRequest:async()=>({actorId:actor,allowed:true}),audit:async()=>result});
 assert.equal((await handler(req(dated))).status,status);
}
console.log('PASS renewal audit: own historical events, exact receipt, no absence retry, safe cursor and minimized projection');
