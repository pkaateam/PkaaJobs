// Shared explicit acceptance origin guard. No implicit local/hosted fallback.
import assert from 'node:assert/strict';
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
 // Reject raw controls and dot segments before URL normalization can hide
 // them, including traversal that remains inside an otherwise allowed prefix.
 const pathname=path.split(/[?#]/,1)[0];
 assert.ok(!/[\x00-\x20\x7f]/.test(pathname),'Raw path controls or spaces refused');
 assert.ok(!pathname.split('/').some(segment=>/^(?:\.|%2e){1,2}$/i.test(segment)),'Dot path segments refused');
 const target=new URL(path,origin);
 assert.equal(target.origin,origin.origin,'Cross-origin request refused');
 assert.equal(target.hash,'','URL fragments refused');
 assert.ok(!/%(?:2f|5c|00|0a|0d|25)/i.test(target.pathname),'Ambiguous encoded path refused');
 assert.ok(/^\/(?:auth|rest|storage)\/v1\//.test(target.pathname),'Path traversal refused');
 return target.href;
}
export function originSelfTest(){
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
 for(const path of ['/auth/v1/a/../user','/auth/v1/./user','/rest/v1/a/%2e%2e/profiles','/storage/v1/a/.%2E/object','/auth/v1/a/\tuser','/auth/v1/a/ user','/auth/v1/a/\x00user'])assert.throws(()=>acceptanceURL(origin,path),/Dot path segments|Raw path controls/);
 assert.equal(acceptanceURL(origin,'/rest/v1/profiles?select=id&name=eq.a%20b'),origin.origin+'/rest/v1/profiles?select=id&name=eq.a%20b');
 assert.equal(acceptanceURL(origin,'/storage/v1/object/example.invalid/file.pdf'),origin.origin+'/storage/v1/object/example.invalid/file.pdf');
 assertPublishableKey('sb_publishable_fixture');
 assert.throws(()=>assertPublishableKey('sb_secret_fixture'));
 const jwt=role=>'x.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.x';
 assertPublishableKey(jwt('anon'));
 assert.throws(()=>assertPublishableKey(jwt('service_role')));
 console.log('PASS explicit hosted/loopback mode, URL confinement and key-type guards (no network)');
}
