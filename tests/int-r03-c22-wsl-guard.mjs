// C22 is explicitly local only; never supplies or simulates a GitHub Actions identity.
import assert from 'node:assert/strict';
import {uuid,validateStatus} from './int-r03-c20-runtime-guard.mjs';
export {uuid,validateStatus};
export const network='pkaa-c22-runtime';
export const optIn='dedicated-wsl2-synthetic-only';
export function authorizeLocal(env,revision,kernel){
 assert.match(kernel,/microsoft.*wsl2|wsl2.*microsoft/i,'Dedicated WSL2 kernel required');
 assert.equal(env.PK_C22_LOCAL_OPT_IN,optIn,'Explicit isolated local opt-in required');
 assert.match(revision,/^[a-f0-9]{40}$/);
 assert.equal(env.PK_C22_EXPECTED_SHA,revision,'Exact committed revision required');
 for(const key of Object.keys(env))if(/^(GITHUB_|SUPABASE_|PG|DOCKER_(HOST|CONTEXT|TLS|CERT)|HTTPS?_PROXY$|ALL_PROXY$)/i.test(key)){
  assert.ok(!env[key],'External or CI connection configuration forbidden: '+key);
 }
}
export function authorizeRuntime(env,revision,kernel,container){
 authorizeLocal(env,revision,kernel);
 assert.match(env.PK_LOCAL_DB_MARKER||'',uuid,'Owned database marker required');
 assert.match(env.PK_C22_NETWORK_ID||'',/^[a-f0-9]{64}$/,'Owned network ID required');
 assert.match(container,/^[a-f0-9]{12}$/,'Exactly one owned database container required');
}
export function validateTopology(net,containers,networkId,dbId){
 assert.equal(net.Id,networkId);
 assert.equal(net.Name,network);
 assert.equal(net.Driver,'bridge');
 assert.equal(net.Options?.['com.docker.network.bridge.host_binding_ipv4'],'127.0.0.1');
 const members=Object.keys(net.Containers||{}).sort();
 assert.ok(members.length>1);
 assert.deepEqual(containers.map(c=>c.Id).sort(),members,'Only owned stack topology permitted');
 let api=0,db=0;
 for(const c of containers){
  assert.equal(c.State?.Running,true);
  assert.deepEqual(Object.keys(c.NetworkSettings.Networks),[network]);
  for(const [port,bindings] of Object.entries(c.NetworkSettings.Ports||{})){
   for(const binding of bindings||[]){
    assert.equal(binding.HostIp,'127.0.0.1','Only IPv4 loopback published ports allowed');
    if(binding.HostPort==='54321'){assert.match(c.Name,/^\/supabase_kong_/);assert.equal(port,'8000/tcp');api++;}
    if(binding.HostPort==='54322'){assert.ok(c.Id.startsWith(dbId));assert.equal(port,'5432/tcp');db++;}
   }
  }
 }
 assert.equal(api,1,'Exactly one owned gateway must publish API');
 assert.equal(db,1,'Exactly one owned database must publish DB');
}
