// Pure validation; no credentials, network, or database access.
import assert from 'node:assert/strict';
export const branch='refs/heads/develop/int-r03-c20-runtime-acceptance';
export const network='pkaa-c20-runtime';
export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function authorizeC20(env,revision,container){
 assert.equal(env.GITHUB_ACTIONS,'true','Disposable CI only');
 assert.equal(env.GITHUB_REF,branch,'Unapproved disposable branch');
 assert.equal(env.PK_C20_RUNTIME_OPT_IN,'isolated-recruitment-recovery-only','Explicit runtime opt-in required');
 assert.equal(env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only','Accepted native Auth opt-in required');
 assert.match(revision,/^[a-f0-9]{40}$/);assert.equal(env.GITHUB_SHA,revision,'Exact revision required');
 assert.match(env.PK_LOCAL_DB_MARKER||'',uuid,'Disposable database marker required');
 for(const k of ['SUPABASE_ACCESS_TOKEN','SUPABASE_DB_PASSWORD','DOCKER_HOST','DOCKER_CONTEXT'])assert.ok(!env[k],'External connection configuration forbidden');
 assert.match(container,/^[a-f0-9]{12}$/,'Exactly one owned container required');
}
export function validateStatus(s){
 const a=new URL(s.API_URL),d=new URL(s.DB_URL);
 assert.ok(a.origin==='http://127.0.0.1:54321'&&a.pathname==='/'&&!a.username&&!a.password&&!a.search&&!a.hash);
 assert.ok(d.protocol==='postgresql:'&&d.hostname==='127.0.0.1'&&d.port==='54322'&&d.pathname==='/postgres'&&d.username==='postgres'&&!d.search&&!d.hash);
 const role=k=>JSON.parse(Buffer.from(k.split('.')[1],'base64url')).role;
 assert.equal(role(s.ANON_KEY),'anon');assert.equal(role(s.SERVICE_ROLE_KEY),'service_role');assert.notEqual(s.ANON_KEY,s.SERVICE_ROLE_KEY);
}
