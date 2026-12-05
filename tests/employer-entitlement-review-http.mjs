import assert from 'node:assert/strict';
import {createEmployerEntitlementReviewHandler} from '../server/proposals/employer-entitlement-review-http.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),owner=id(1),companyId=id(2),requestId=id(3),targetId=id(4),session=id(5),eventId=id(6),origin='https://fixture.invalid',now=()=>Date.parse('2026-12-05T02:00:00Z');
const scope={companyId,requestId,targetId,targetKind:'job'},path='/business/employer/entitlement-review-status';
let admission={actorId:owner,allowed:true},mode='normal',connections=0;
const config={origin,now,authorizeRequest:async()=>admission,verifyCredential:async()=>({sub:owner,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+60}),connect:async()=>{connections++;return {query:async(sql,p=[])=>{
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:[{id:owner}]};
 if(sql.startsWith('select id from auth.sessions'))return {rows:[{id:session}]};
 if(sql.startsWith('select user_id from public.user_roles'))return {rows:[{user_id:owner}]};
 if(sql.startsWith('select id from public.companies'))return {rows:mode==='foreign'?[]:[{id:companyId}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor:owner,active:true,employer:true,session:true,company:true}]};
 if(sql.includes('from private.business_service_requests r'))return {rows:[{id:requestId,company_id:companyId,requested_by:owner,plan_id:'featured-weekly',price_revision:'v1',status:mode==='cancelled'?'cancelled':'quote_review',amount:'12.50',currency:'USD'}]};
 if(sql.includes('from public.jobs'))return {rows:[{id:targetId,company_id:companyId}]};
 if(sql.includes('from private.business_entitlement_review_events e'))return {rows:mode==='empty'?[]:[{event_id:eventId,request_id:requestId,company_id:companyId,plan_id:'featured-weekly',price_revision:'v1',target_kind:'job',target_id:targetId,decision:'eligible_for_further_review',created_at:'2026-12-05T01:00:00.000001Z',reason:'PRIVATE',actor_id:id(99)}]};
 throw Error('Unexpected query');
 },release:async()=>{}};}};
const req=(body=scope,opts={})=>new Request((opts.urlOrigin??origin)+(opts.path??path),{method:opts.method??'POST',headers:{origin:opts.origin??origin,authorization:opts.token??'Bearer synthetic.fixture.token','content-type':opts.contentType??'application/json'},...((opts.method??'POST')==='POST'?{body:JSON.stringify(body)}:{})});
const handler=createEmployerEntitlementReviewHandler({...config,enabled:true});
assert.equal((await createEmployerEntitlementReviewHandler(config)(req())).status,503);
assert.equal((await handler(req(scope,{method:'GET'}))).status,405);
assert.equal((await handler(req(scope,{path:path+'?x=1'}))).status,400);
assert.equal((await handler(req(scope,{origin:'https://other.invalid'}))).status,403);
assert.equal((await handler(req(scope,{urlOrigin:'https://other.invalid'}))).status,403);
assert.equal((await handler(req(scope,{token:'invalid'}))).status,401);
assert.equal((await handler(req({...scope,actorId:owner}))).status,400);
assert.equal((await handler(req({...scope,targetKind:'invalid'}))).status,400);
assert.equal((await handler(req({...scope,targetId:'a'.repeat(1500)}))).status,400);
assert.equal((await handler(req(scope,{contentType:'text/plain'}))).status,400);
admission={actorId:owner,allowed:false};assert.equal((await handler(req())).status,429);assert.equal(connections,0);
admission={actorId:id(99),allowed:true};assert.equal((await handler(req())).status,503);assert.equal(connections,0);
admission={actorId:owner,allowed:true};mode='foreign';assert.equal((await handler(req())).status,503);
for(const [m,expected] of [['normal','further_review_required'],['empty','not_reviewed'],['cancelled','quotation_cancelled']]){
 mode=m;const response=await handler(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store, private');const data=await response.json();assert.equal(data.review.reviewStatus,expected);assert.equal(data.review.currentEligibilityVerified,false);assert.equal(data.review.entitlementGranted,false);assert.equal(data.review.promotionActivated,false);assert.equal(data.review.paymentCollected,false);assert.ok(!JSON.stringify(data).includes('PRIVATE'));assert.ok(!Object.hasOwn(data.review,'eventId'));
}
console.log('PASS employer entitlement HTTP release gate, origin, credentials, rate limits, owner isolation and private historical status');
