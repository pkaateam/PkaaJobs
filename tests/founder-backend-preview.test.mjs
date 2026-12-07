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
 else if(url.endsWith('/admin_control_overview'))data={pending_verifications:2,vacancy_health:{pending:4}};
 else if(url.endsWith('/admin_security_incident_summary'))data=incident;
 else assert.fail('unexpected endpoint');
 return {ok:true,json:async()=>data};};
 return {calls,args:{env,sessionToken:'synthetic',fetchImpl}};
}
test('disabled preview never accesses backend',async()=>assert.deepEqual(await previewFromBackend({env:{},fetchImpl:()=>assert.fail()}),{status:'disabled'}));
test('authenticated founder aggregate preview',async()=>{const {args,calls}=fixture();assert.deepEqual(await previewFromBackend(args),{status:'preview',metrics:{pending_companies:2,pending_vacancies:4,security_incidents:1}});assert.equal(calls.length,6);});
test('other user cannot query metrics',async()=>{const {args,calls}=fixture({user:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'});await assert.rejects(previewFromBackend(args),/authorization required/);assert.equal(calls.length,1);});
test('nonadmin cannot query metrics',async()=>{const {args,calls}=fixture({role:'candidate'});await assert.rejects(previewFromBackend(args),/authorization required/);assert.equal(calls.length,2);});
test('invalid incident totals rejected',async()=>assert.rejects(previewFromBackend(fixture({incident:{total:0,open:1,investigating:0,resolved:0}}).args),/summary unavailable/));
test('role revoked before returning preview',async()=>assert.rejects(previewFromBackend(fixture({revoke:true}).args),/authorization required/));
test('untrusted origin and secret key rejected',async()=>{for(const patch of [{PKAA_SUPABASE_URL:'https://example.com'},{PKAA_SUPABASE_PUBLISHABLE_KEY:'sb_secret_test'}])await assert.rejects(previewFromBackend({env:{...env,...patch},fetchImpl:()=>assert.fail()}),/Invalid backend configuration/);});
