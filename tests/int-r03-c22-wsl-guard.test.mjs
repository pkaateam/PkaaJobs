import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildC20Native} from './int-r03-c20-native-auth-tracker.mjs';
import {buildLocalNative} from './int-r03-c22-local-native.mjs';
import {authorizeLocal,authorizeRuntime,validateTopology,network,optIn} from './int-r03-c22-wsl-guard.mjs';
const revision='a'.repeat(40),netId='b'.repeat(64),dbId='c'.repeat(64),gatewayId='d'.repeat(64),kernel='6.6.87.2-microsoft-standard-WSL2';
const env={PK_C22_EXPECTED_SHA:revision,PK_C22_LOCAL_OPT_IN:optIn,PK_C22_NETWORK_ID:netId,PK_LOCAL_DB_MARKER:'00000000-0000-4000-8000-000000000001'};
test('C22 permits only explicit exact local WSL2 identity and rejects fabricated CI or remote connection configuration',()=>{
 authorizeRuntime(env,revision,kernel,dbId.slice(0,12));
 for(const patch of [{PK_C22_LOCAL_OPT_IN:''},{PK_C22_EXPECTED_SHA:'f'.repeat(40)},{PK_LOCAL_DB_MARKER:''},{PK_C22_NETWORK_ID:''},{GITHUB_ACTIONS:'true'},{GITHUB_SHA:revision},{DOCKER_HOST:'tcp://example.invalid'},{DOCKER_CONTEXT:'remote'},{SUPABASE_ACCESS_TOKEN:'x'},{PGHOST:'remote'},{HTTPS_PROXY:'https://example.invalid'}]){
  assert.throws(()=>authorizeRuntime({...env,...patch},revision,kernel,dbId.slice(0,12)));
 }
 assert.throws(()=>authorizeLocal(env,revision,'6.8-generic'));
 assert.throws(()=>authorizeRuntime(env,revision,kernel,'other'));
});
function fixture(){
 const net={Id:netId,Name:network,Driver:'bridge',Options:{'com.docker.network.bridge.host_binding_ipv4':'127.0.0.1'},Containers:{[dbId]:{},[gatewayId]:{}}};
 const c=(Id,Name,port,host)=>({Id,Name,State:{Running:true},NetworkSettings:{Networks:{[network]:{}},Ports:{[port]:[{HostIp:'127.0.0.1',HostPort:host}]}}});
 return [net,[c(dbId,'/supabase_db_fixture','5432/tcp','54322'),c(gatewayId,'/supabase_kong_fixture','8000/tcp','54321')]];
}
test('only the exact owned loopback gateway and database can be accepted',()=>{
 const run=(a)=>validateTopology(...a,netId,dbId.slice(0,12));
 run(fixture());
 for(const change of [
 ([n])=>n.Id='e'.repeat(64),
 ([n])=>n.Options['com.docker.network.bridge.host_binding_ipv4']='0.0.0.0',
 ([n])=>delete n.Containers[dbId],
 ([,cs])=>cs[0].NetworkSettings.Ports['5432/tcp'][0].HostIp='0.0.0.0',
 ([,cs])=>cs[1].Name='/some_other_service',
 ([,cs])=>cs[1].NetworkSettings.Networks.other={},
 ([,cs])=>cs[1].NetworkSettings.Ports['8000/tcp'][0].HostPort='54330',
 ([,cs])=>cs[0].State.Running=false,
 ]){const f=fixture();change(f);assert.throws(()=>run(f));}
});
test('local native derivative retains original scenario, CSP, and teardown; only local entry authorization differs',()=>{
 const source=readFileSync(new URL('./ai-candidate-native-browser.mjs',import.meta.url),'utf8');
 const ci=buildC20Native(source),local=buildLocalNative(source);
 const a=ci.indexOf("assert.equal(process.env.GITHUB_ACTIONS,'true');"),b=ci.indexOf("const read=p=>",a),c=local.indexOf("const read=p=>",a);
 assert.ok(a>=0&&b>a&&c>a);
 assert.equal(local.slice(0,a),ci.slice(0,a));
 assert.equal(local.slice(c),ci.slice(b));
 assert.match(local.slice(a,c),/authorizeRuntime\(process.env/);
 assert.doesNotMatch(local,/process.env.GITHUB_ACTIONS/);
});
test('real C22 runtime binds endpoint before account creation and archives exact preference data alongside applications',()=>{
 const source=readFileSync(new URL('./int-r03-c22-local-recruitment.mjs',import.meta.url),'utf8');
 assert.ok(source.indexOf("phase='owned loopback API marker binding'")<source.indexOf("const candidate=await account"));
 assert.match(source,/assert.equal\(result.data,marker\)/);
 assert.match(source,/'-t','public.notification_preferences'/);
 assert.match(source,/assert.equal\(snapshot\(\),before\);assert.equal\(structure\(\),schema\);await verify\(c2,e2,o2\);await verifyPreferences/);
 assert.match(source,/await verifyPreferences\(candidate,c2,o2\)/);
});
