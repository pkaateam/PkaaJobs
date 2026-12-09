import assert from 'node:assert/strict';
import {createFounderEntitlementReviewDirectory} from '../server/proposals/founder-entitlement-review-directory.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),companyId=id(2),requestId=id(3),targetId=id(4),session=id(5),ts='2026-12-03T12:00:00.000001Z',now=()=>Date.parse(ts),token='synthetic.fixture.token';
const scope={companyId,requestId,targetKind:'job',targetId};
const row=(n,prev,extra={})=>({event_id:id(n),request_id:requestId,company_id:companyId,plan_id:'featured-weekly',price_revision:'v1',target_kind:'job',target_id:targetId,publication_event_id:id(6),subscription_review_event_id:id(7),previous_event_id:prev===null?null:id(prev),decision:'eligible_for_further_review',reason:'Synthetic entitlement review',evidence_fingerprint:'a'.repeat(64),created_at:ts,actor_id:founder,...extra});
let current=row(10,9),rows=[current,row(9,8),row(8,null)],mode='normal',checks=0,connections=0,calls=[],releases=[];
const config={founderId:founder,now,verifyCredential:async()=>({sub:founder,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 calls.push({sql,p});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founder,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select id from public.companies'))return {rows:[{id:companyId}]};
 if(sql.startsWith('select id,company_id'))return {rows:[{id:requestId,company_id:mode==='foreign'?id(99):companyId,plan_id:'featured-weekly',price_revision:'v1'}]};
 if(sql.includes('not exists(select 1'))return {rows:current?[current]:[]};
 if(sql.includes('from private.business_entitlement_review_events e'))return {rows};
 throw Error('Unexpected query: '+sql);
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createFounderEntitlementReviewDirectory(config)(token,founder,scope));
const list=createFounderEntitlementReviewDirectory({...config,enabled:true});
await assert.rejects(()=>list(token,id(99),scope));await assert.rejects(()=>list(token,founder,{...scope,limit:51}));assert.equal(connections,0);
const inheritedCursor=Object.assign(Object.create({event_id:id(9),created_at:ts}),{unexpected:1,other:2});
await assert.rejects(()=>list(token,founder,{...scope,cursor:inheritedCursor}));
await assert.rejects(()=>list(token,founder,{...scope,cursor:{event_id:id(9),created_at:ts,other:1}}));
await assert.rejects(()=>list(token,founder,{...scope,eventId:id(8),cursor:{event_id:id(9),created_at:ts}}));
assert.equal(connections,0);
let page=await list(token,founder,{...scope,limit:2});assert.equal(page.current.eventId,id(10));assert.deepEqual(page.records.map(r=>r.eventId),[id(10),id(9)]);assert.deepEqual(page.nextCursor,{event_id:id(9),created_at:ts});
assert.ok(!JSON.stringify(page).includes('actor_id'));for(const k of ['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'])assert.equal(page[k],false);
assert.ok(!calls.some(c=>/from public\.(jobs|advertisements)|insert into/.test(c.sql)));
rows=[row(8,null)];page=await list(token,founder,{...scope,cursor:{event_id:id(9),created_at:ts},limit:2});assert.equal(page.records[0].eventId,id(8));
page=await list(token,founder,{...scope,eventId:id(8),limit:1});assert.equal(page.records[0].eventId,id(8));
rows=[];page=await list(token,founder,{...scope,eventId:id(99)});assert.equal(page.records.length,0);
for(const invalid of [row(10,9,{reason:'Different audit reason'}),row(10,9,{target_id:id(99)}),row(10,9,{evidence_fingerprint:'invalid'}),row(10,9,{subscription_review_event_id:null})]){
 rows=[invalid];await assert.rejects(()=>list(token,founder,{...scope,eventId:id(10)}));
}
rows=[current];for(const failure of ['foreign','denied','revoked']){mode=failure;checks=0;calls=[];await assert.rejects(()=>list(token,founder,scope));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);}
console.log('PASS entitlement history scope, exact recovery, pagination, authorization and historical target independence');

import {createFounderEntitlementReviewHandler} from '../server/proposals/founder-entitlement-review-http.mjs';
{
 const origin='https://fixture.invalid',path='/business-admin/entitlement-review-history';
 mode='normal';checks=0;rows=[current];
 async function exercise({enabled=true,allowHistory=true,method='POST',url=origin+path,headers={},body=scope,actorId=founder,allowed=true}={}){
  const before=connections;
  const handler=createFounderEntitlementReviewHandler({...config,enabled,allowHistory,origin,authorizeRequest:async credential=>{assert.equal(credential,token);return {actorId,allowed};}});
  const res=await handler(new Request(url,{method,headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},...(method==='GET'?{}:{body:JSON.stringify(body)})}));
  return {status:res.status,data:await res.json(),connections:connections-before,headers:res.headers};
 }
 const ok=await exercise({body:{...scope,eventId:current.event_id}});
 assert.equal(ok.status,200);assert.equal(ok.connections,1);assert.equal(ok.data.page.records[0].eventId,current.event_id);
 assert.equal(ok.data.page.nextCursor,null);assert.equal(ok.headers.get('cache-control'),'no-store');
 for(const k of ['entitlementGranted','promotionActivated','paymentCollected','autoRenewalEnabled'])assert.equal(ok.data.page[k],false);
 for(const [options,expected] of [
  [{enabled:false},503],[{allowHistory:false},503],[{method:'GET'},405],
  [{url:origin+path+'?event=x'},400],[{headers:{origin:'https://foreign.invalid'}},403],
  [{headers:{authorization:'Bearer invalid'}},401],[{actorId:id(99)},403],[{allowed:false},429],
  [{body:{...scope,limit:51}},400],[{body:{...scope,eventId:id(10),cursor:{event_id:id(9),created_at:ts}}},400],
  [{body:{...scope,entitlementGranted:true}},400],[{body:{...scope,targetKind:'other'}},400]
 ]){
  const r=await exercise(options);assert.equal(r.status,expected);assert.equal(r.connections,0);
 }
 rows=[row(9,8)];const wrong=await exercise({body:{...scope,eventId:id(10)}});
 assert.equal(wrong.status,503);assert.equal(wrong.connections,1);
}
console.log('PASS founder entitlement history HTTP: independent gate, founder authorization, exact event binding and inactive rights');
