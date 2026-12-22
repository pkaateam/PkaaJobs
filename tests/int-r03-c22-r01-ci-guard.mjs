// Genuine, public-repository GitHub-hosted CI only. Never substitutes a WSL identity.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {uuid,validateStatus} from './int-r03-c20-runtime-guard.mjs';
import {network,validateTopology} from './int-r03-c22-wsl-guard.mjs';
export {uuid,validateStatus,network,validateTopology};
export const branch='refs/heads/develop/int-r03-c22-r01-hosted-acceptance';
export const optIn='public-standard-hosted-synthetic-only';
export const identityKeys=['GITHUB_ACTIONS','GITHUB_REPOSITORY','GITHUB_REF','GITHUB_SHA','GITHUB_EVENT_NAME','GITHUB_EVENT_PATH','GITHUB_WORKFLOW','RUNNER_ENVIRONMENT','RUNNER_OS','PK_C22_CI_OPT_IN'];
export function authorizeCI(env,revision,event){
 assert.equal(env.GITHUB_ACTIONS,'true');
 assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(env.RUNNER_OS,'Linux');
 assert.equal(env.GITHUB_REPOSITORY?.toLowerCase(),'pkaateam/pkaajobs');
 assert.equal(env.GITHUB_REF,branch);
 assert.equal(env.GITHUB_EVENT_NAME,'push');
 assert.equal(env.GITHUB_WORKFLOW,'INT-R03-C22-R01 public isolated acceptance');
 assert.equal(env.PK_C22_CI_OPT_IN,optIn);
 assert.match(revision,/^[a-f0-9]{40}$/);
 assert.equal(env.GITHUB_SHA,revision);
 for(const key of Object.keys(env))if(/^(SUPABASE_|PG|DOCKER_(HOST|CONTEXT|TLS|CERT)|HTTPS?_PROXY$|ALL_PROXY$|PK_C22_LOCAL_OPT_IN$)/i.test(key)){
  assert.ok(!env[key],'External connection or local identity forbidden: '+key);
 }
 assert.equal(event.repository?.full_name?.toLowerCase(),'pkaateam/pkaajobs');
 assert.equal(event.repository?.private,false);
 assert.equal(event.ref,branch);
 assert.equal(event.after,revision);
 assert.equal(event.deleted,false);
}
export function authorizeHosted(env,revision){
 assert.ok(env.GITHUB_EVENT_PATH);
 authorizeCI(env,revision,JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')));
}
export function authorizeRuntime(env,revision,container){
 authorizeHosted(env,revision);
 assert.match(env.PK_LOCAL_DB_MARKER||'',uuid);
 assert.match(env.PK_C22_NETWORK_ID||'',/^[a-f0-9]{64}$/);
 assert.match(container,/^[a-f0-9]{12}$/);
}
