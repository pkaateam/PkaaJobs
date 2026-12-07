import test from 'node:test';
import assert from 'node:assert/strict';
import {previewFromBackend} from '../server/founder-backend-preview.mjs';
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const env={PKAA_FOUNDER_PREVIEW:'true',PKAA_FOUNDER_USER_ID:id,PKAA_SUPABASE_URL:'https://synthetic.supabase.co',PKAA_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'};
function fixture({role='admin',user=id,incident={total:3,open:1,investigating:1,resolved:1},revoke=false}={}){
 let checks=0;const calls=[];
 const fetchImpl=async(url,opts)=>{calls.push(url);assert.equal(opts.headers.Authorization,'Bearer synthetic');assert.equal(opts.redirect,'error');let data;
 if(url.endsWith('/auth/v1/user'))data={id:user};
 else if(url.includes('/user_roles?'))data=[{role:revoke&&++checks>1?'candidate':role}];
 else if(url.endsWith('/founder_active_session'))data=true;
 else if(url.endsWith('/admin_control_overview'))data={pending_verifications:2,vacancy_health:{pending:4}};
 else if(url.endsWith('/admin_security_incident_summary'))data=incident;
 else assert.fail('unexpected endpoint');
 return {ok:true,json:async()=>data};};
 return {calls,args:{env,sessionToken:'synthetic',fetchImpl}};
}
test('disabled preview never accesses backend',async()=>assert.deepEqual(await previewFromBackend({env:{},fetchImpl:()=>assert.fail()}),{status:'disabled'}));
test('authenticated founder aggregate preview',async()=>{const {args,calls}=fixture();assert.deepEqual(await previewFromBackend(args),{status:'preview',metrics:{pending_companies:2,pending_vacancies:4,security_incidents:1}});assert.equal(calls.length,8);});
test('other user cannot query metrics',async()=>{const {args,calls}=fixture({user:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'});await assert.rejects(previewFromBackend(args),/authorization required/);assert.equal(calls.length,1);});
test('nonadmin cannot query metrics',async()=>{const {args,calls}=fixture({role:'candidate'});await assert.rejects(previewFromBackend(args),/authorization required/);assert.equal(calls.length,2);});
test('invalid incident totals rejected',async()=>assert.rejects(previewFromBackend(fixture({incident:{total:0,open:1,investigating:0,resolved:0}}).args),/summary unavailable/));
test('role revoked before returning preview',async()=>assert.rejects(previewFromBackend(fixture({revoke:true}).args),/authorization required/));
test('untrusted origin and secret key rejected',async()=>{for(const patch of [{PKAA_SUPABASE_URL:'https://example.com'},{PKAA_SUPABASE_PUBLISHABLE_KEY:'sb_secret_test'}])await assert.rejects(previewFromBackend({env:{...env,...patch},fetchImpl:()=>assert.fail()}),/Invalid backend configuration/);});

test('different administrator identity denied before role or aggregate reads',async()=>{const {args,calls}=fixture({role:'admin',user:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'});await assert.rejects(previewFromBackend(args),/authorization required/);assert.equal(calls.length,1);});
test('provider session rejection before preview fails closed',async()=>{const {args}=fixture();let calls=0;args.fetchImpl=async()=>{calls++;return {ok:false};};await assert.rejects(previewFromBackend(args),/authorization required/);assert.equal(calls,1);});
test('provider session rejection during final recheck discards preview',async()=>{const {args}=fixture();const original=args.fetchImpl;let checks=0;args.fetchImpl=async(url,opts)=>url.endsWith('/auth/v1/user')&&++checks===2?{ok:false}:original(url,opts);await assert.rejects(previewFromBackend(args),/authorization required/);});
test('aggregate preview excludes unexpected personal fields',async()=>{const {args}=fixture();const original=args.fetchImpl;args.fetchImpl=async(url,opts)=>{const r=await original(url,opts);if(!url.includes('/rpc/')||url.endsWith('/founder_active_session'))return r;return {...r,json:async()=>({...await r.json(),email:'private@example.invalid',token:'private',notes:'private'})};};assert.deepEqual(await previewFromBackend(args),{status:'preview',metrics:{pending_companies:2,pending_vacancies:4,security_incidents:1}});});

test('missing or revoked active session denies metrics',async()=>{for(const value of [false,null,{},'true']){const {args,calls}=fixture();const original=args.fetchImpl;args.fetchImpl=async(url,opts)=>url.endsWith('/founder_active_session')?{ok:true,json:async()=>value}:original(url,opts);await assert.rejects(previewFromBackend(args),/authorization required/);assert.ok(!calls.some(x=>x.endsWith('/admin_control_overview')));}});
test('active session revoked during preview denies response',async()=>{const {args}=fixture();const original=args.fetchImpl;let checks=0;args.fetchImpl=async(url,opts)=>url.endsWith('/founder_active_session')?{ok:true,json:async()=>++checks===1}:original(url,opts);await assert.rejects(previewFromBackend(args),/authorization required/);assert.equal(checks,2);});
test('missing session endpoint fails closed',async()=>{const {args}=fixture();const original=args.fetchImpl;args.fetchImpl=async(url,opts)=>url.endsWith('/founder_active_session')?{ok:false}:original(url,opts);await assert.rejects(previewFromBackend(args),/authorization required/);});
