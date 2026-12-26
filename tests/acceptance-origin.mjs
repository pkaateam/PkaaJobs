// Shared explicit acceptance origin guard. No implicit local/hosted fallback.
import assert from 'node:assert/strict';
export function assertDisposableRuntimeCI(env){
 assert.equal(env.GITHUB_ACTIONS,'true','Disposable runtime requires GitHub Actions');
 const ref=env.GITHUB_REF||'';
 if(env.GITHUB_EVENT_NAME==='pull_request'){
  assert.equal(env.GITHUB_BASE_REF,'develop/integration','Unapproved disposable acceptance base');
  assert.match(ref,/^refs\/pull\/[1-9]\d*\/merge$/,'Unapproved disposable acceptance ref');
  return;
 }
 assert.ok(['push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME),'Unapproved disposable acceptance event');
 assert.ok(['refs/heads/develop/build-006-authentication','refs/heads/develop/integration','refs/heads/develop/consolidation-validation','refs/heads/develop/build-007-r03-foundation-contract'].includes(ref),'Unapproved disposable acceptance branch');
}
export function acceptanceOrigin(env){
 const raw=env.PK_TEST_SUPABASE_URL||'';
 const mode=env.PK_TEST_TARGET_MODE||'hosted';
 if(mode==='local'){
  assert.equal(env.PK_LOCAL_TEST_OPT_IN,'isolated-loopback-synthetic-only','Explicit local synthetic opt-in required');
  assert.ok(raw==='http://127.0.0.1:54321'||raw==='http://127.0.0.1:54321/','Local acceptance requires exact loopback API origin');
 }else{
  assert.equal(mode,'hosted','Unknown acceptance target mode');
  assert.ok(/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(raw),'Use HTTPS hosted project origin only');
 }
 return new URL(raw);
}
export function assertPublishableKey(key){
 assert.ok(typeof key==='string'&&(key.startsWith('sb_publishable_')||(()=>{try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon';}catch{return false;}})()),'Publishable key required; never use privileged key');
}
export function acceptanceURL(origin,path){
 assert.ok(typeof path==='string'&&/^\/(?:auth|rest|storage)\/v1\//.test(path)&&!path.includes('\\')&&!/[\r\n]/.test(path),'Only scoped acceptance API paths permitted');
 const target=new URL(path,origin);
 assert.equal(target.origin,origin.origin,'Cross-origin request refused');
 assert.equal(target.hash,'','URL fragments refused');
 assert.ok(!/%(?:2f|5c|00|0a|0d|25)/i.test(target.pathname),'Ambiguous encoded path refused');
 assert.ok(/^\/(?:auth|rest|storage)\/v1\//.test(target.pathname),'Path traversal refused');
 return target.href;
}
export function originSelfTest(){
 const ci={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'pull_request',GITHUB_BASE_REF:'develop/integration',GITHUB_REF:'refs/pull/21/merge'};
 assertDisposableRuntimeCI(ci);
 assertDisposableRuntimeCI({...ci,GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/develop/integration'});
 assert.throws(()=>assertDisposableRuntimeCI({...ci,GITHUB_ACTIONS:'false'}),/requires GitHub Actions/);
 assert.throws(()=>assertDisposableRuntimeCI({...ci,GITHUB_BASE_REF:'main'}),/Unapproved disposable acceptance base/);
 assert.throws(()=>assertDisposableRuntimeCI({...ci,GITHUB_REF:'refs/heads/main'}),/Unapproved disposable acceptance ref/);
 assert.throws(()=>assertDisposableRuntimeCI({...ci,GITHUB_EVENT_NAME:'pull_request_target'}),/Unapproved disposable acceptance event/);
 const local={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321'};
 assert.equal(acceptanceOrigin(local).origin,local.PK_TEST_SUPABASE_URL);
 assert.equal(acceptanceOrigin({PK_TEST_SUPABASE_URL:'https://fixture.supabase.co'}).origin,'https://fixture.supabase.co');
 for(const url of ['http://localhost:54321','http://127.0.0.1:54322','http://127.1:54321','http://2130706433:54321','http://127.0.0.1:54321@evil.test','http://127.0.0.1:54321/path','http://127.0.0.1:54321?x=1','https://fixture.supabase.co','http://[::1]:54321']){
  assert.throws(()=>acceptanceOrigin({...local,PK_TEST_SUPABASE_URL:url}),/exact loopback/);
 }
 assert.throws(()=>acceptanceOrigin({...local,PK_LOCAL_TEST_OPT_IN:''}),/Explicit local/);
 assert.throws(()=>acceptanceOrigin({PK_TEST_SUPABASE_URL:local.PK_TEST_SUPABASE_URL}),/HTTPS hosted/);
 assert.throws(()=>acceptanceOrigin({...local,PK_TEST_TARGET_MODE:'unknown'}),/Unknown/);
 const origin=acceptanceOrigin(local);
 assert.equal(acceptanceURL(origin,'/auth/v1/user'),origin.origin+'/auth/v1/user');
 for(const path of ['//evil.test','/auth/v1/../../outside','/auth/v1/%2e%2e/%2e%2e/outside','https://evil.test/auth/v1/user','/auth/v1/\\evil','/auth/v1/\nuser'])assert.throws(()=>acceptanceURL(origin,path));
 for(const path of ['/auth/v1/user#fragment','/rest/v1/%2fadmin','/storage/v1/%5cadmin','/auth/v1/%00user','/auth/v1/%0auser','/auth/v1/%252e%252e/outside'])assert.throws(()=>acceptanceURL(origin,path));
 assert.equal(acceptanceURL(origin,'/rest/v1/profiles?select=id'),origin.origin+'/rest/v1/profiles?select=id');
 assertPublishableKey('sb_publishable_fixture');
 assert.throws(()=>assertPublishableKey('sb_secret_fixture'));
 const jwt=role=>'x.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.x';
 assertPublishableKey(jwt('anon'));
 assert.throws(()=>assertPublishableKey(jwt('service_role')));
 console.log('PASS explicit hosted/loopback mode, URL confinement and key-type guards (no network)');
}
