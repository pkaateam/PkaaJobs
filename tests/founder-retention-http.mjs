import assert from 'node:assert/strict';
import {createPrivacyRouter} from '../server/proposals/privacy-router.mjs';
import {readFileSync} from 'node:fs';
import {createFounderRetentionHandler} from '../server/proposals/founder-retention-http.mjs';
import {createFounderRetentionClient} from '../client/proposals/founder-retention-client.mjs';
import {projectRetentionDashboard} from '../client/proposals/founder-retention-view.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
const founderId=id(1),sessionId=id(2),origin='https://fixture.invalid',token='founder.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z');
const manifest=JSON.parse(readFileSync(new URL('../docs/privacy-retention-governance.json',import.meta.url),'utf8'));
const inventory={scope:'privacy-review-metadata-only',retentionApproved:false,deletionEnabled:false,pendingRequests:4,underReviewRequests:2,closedRequests:1,reviewEvents:3,previousIntakeBuckets:2,previousReadBuckets:1,private:'DO-NOT-DISPLAY'};
let mode='normal',connections=0,reads=0,released=[],checks=0;
const config={enabled:true,origin,founderId,now:()=>clock,loadManifest:async()=>manifest,verifyCredential:async t=>({sub:t===token?founderId:id(3),session_id:sessionId,role:'authenticated',is_anonymous:false,exp:clock/1000+60}),connect:async()=>{connections++;checks=0;return {query:async(sql,p=[])=>{
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users')){assert.deepEqual(p,[founderId]);return {rows:[{id:founderId}]};}
 if(sql.startsWith('select id from auth.sessions')){assert.deepEqual(p,[sessionId,founderId]);return {rows:mode==='revoked'?[]:[{id:sessionId}]};}
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor:founderId,active:true,administrator:mode!=='denied'&&!(mode==='late-denial'&&++checks>1)}]};
 if(sql==='select private.consume_account_access_rate_limit() as allowed')return {rows:[{allowed:mode!=='limited'}]};
 if(sql==='select private.privacy_retention_inventory() as inventory'){reads++;return {rows:[{inventory:mode==='bad-inventory'?{...inventory,deletionEnabled:true}:inventory}]};}
 throw Error('Unexpected SQL');
},release:async discard=>released.push(discard)};}};
const handler=createFounderRetentionHandler(config);
const path='/privacy-founder/retention-report';
const req=(p=path,opts={})=>new Request(origin+p,{method:'POST',headers:{origin,authorization:'Bearer '+token},...opts});
assert.equal((await createFounderRetentionHandler({...config,enabled:false})(req())).status,503);
assert.equal((await handler(req('/privacy-founder/delete'))).status,404);
assert.equal((await handler(req(path,{method:'GET'}))).status,405);
assert.equal((await handler(req(path,{headers:{origin:'https://foreign.invalid'}}))).status,403);
assert.equal((await handler(req(path+'?owner=other'))).status,400);
assert.equal((await handler(req(path,{body:'{}'}))).status,400);
assert.equal((await handler(req(path,{headers:{origin}}))).status,401);
assert.equal((await handler(req(path,{headers:{origin,authorization:'Bearer other.fixture.token'}}))).status,403);
assert.equal(connections,0);
for(const failure of ['revoked','denied','late-denial','bad-inventory']){
 mode=failure;assert.equal((await handler(req())).status,503);assert.equal(released.at(-1),true);
}
mode='limited';const before=reads;assert.equal((await handler(req())).status,429);assert.equal(reads,before);
mode='normal';const response=await handler(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store, private');
const output=await response.json();assert.ok(!JSON.stringify(output).includes('DO-NOT-DISPLAY'));assert.equal(projectRetentionDashboard(output.report).counts.pendingRequests,4);
let session={owner:founderId,verifiedAdmin:true,generation:1,accessToken:token},calls=0;
const clientOptions={enabled:true,origin,founderId,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,opts)=>{calls++;assert.equal(url,origin+path);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.body,undefined);return handler(new Request(url,{...opts,headers:{...opts.headers,origin}}));}};
await assert.rejects(createFounderRetentionClient({...clientOptions,enabled:false})());
assert.equal(calls,0);
const client=createFounderRetentionClient(clientOptions);assert.equal(projectRetentionDashboard(await client()).counts.pendingRequests,4);
const late=createFounderRetentionClient({...clientOptions,fetchImpl:async()=>{session={...session,generation:2};return new Response(JSON.stringify(output),{headers:{'content-type':'application/json'}});}});
await assert.rejects(late());
session={...session,owner:id(3)};await assert.rejects(client());assert.equal(calls,1);
console.log('PASS founder retention HTTP/client composition: founder-only, closed gate, rate admission, live-session revalidation, minimized report and stale-session denial');

 // Cancellation must dispose the unread stream, not merely refuse to display it.
 for(const failure of ['stale-session','wrong-content-type','non-success']){
  session={owner:founderId,verifiedAdmin:true,generation:5,accessToken:token};
  let cancelled=0;
  const denied=createFounderRetentionClient({...clientOptions,fetchImpl:async()=>{
   if(failure==='stale-session')session={...session,generation:6};
   const stream=new ReadableStream({cancel(){cancelled++;}});
   return new Response(stream,{status:failure==='non-success'?403:200,headers:{'content-type':failure==='wrong-content-type'?'text/plain':'application/json'}});
  }});
  await assert.rejects(denied());assert.equal(cancelled,1);
 }
 console.log('PASS founder retention denied response streams cancelled without parsing');


const gateConfig={...config,loadRetentionManifest:config.loadManifest};
const disabled=createPrivacyRouter({origin,features:{retention:true}});
const independent=createPrivacyRouter({...gateConfig,features:{}});
const beforeRouter=connections;
assert.equal((await disabled(req())).status,503);
assert.equal((await independent(req())).status,503);
assert.equal(connections,beforeRouter);
assert.throws(()=>createPrivacyRouter({...gateConfig,features:{retention:true},founderId:undefined}));
assert.throws(()=>createPrivacyRouter({...gateConfig,features:{retention:true},loadRetentionManifest:undefined}));
const routed=createPrivacyRouter({...gateConfig,features:{retention:true}});
assert.equal((await routed(req('/privacy-admin/requests'))).status,503);
assert.equal((await routed(req('/privacy/requests'))).status,503);
assert.equal((await routed(req('/privacy-founder/delete'))).status,404);
assert.equal((await routed(req(path,{headers:{origin,authorization:'Bearer other.fixture.token'}}))).status,403);
assert.equal(connections,beforeRouter);
mode='normal';
const routedResponse=await routed(req());
assert.equal(routedResponse.status,200);
assert.deepEqual((await routedResponse.json()).report,output.report);
mode='revoked';assert.equal((await routed(req())).status,503);
mode='limited';assert.equal((await routed(req())).status,429);
console.log('PASS retention router gate: independent activation, required trusted configuration, founder isolation and read-only report');

 // A release failure must suppress the confidential response, regardless
 // of whether the underlying read completed or failed. No automatic retry.
 for(const failure of ['normal','bad-inventory','limited']){
  mode=failure;let checkouts=0,releaseAttempts=0;const previousReads=reads;
  const releaseFailure=createFounderRetentionHandler({...config,connect:async()=>{
   checkouts++;const db=await config.connect();
   return {...db,release:async discard=>{
    releaseAttempts++;assert.equal(discard,failure==='bad-inventory');
    throw Error('Retention release unconfirmed');
   }};
  }});
  const denied=await releaseFailure(req());
  assert.equal(denied.status,503);assert.deepEqual(await denied.json(),{status:'unavailable'});
  assert.equal(checkouts,1);assert.equal(releaseAttempts,1);
  assert.equal(reads-previousReads,failure==='limited'?0:1);
 }
 console.log('PASS founder retention release failure: closed response, no retry and no report disclosure');

