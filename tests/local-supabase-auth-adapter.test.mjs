import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createLocalSupabaseAuthAdapter} from './local-supabase-auth-adapter.mjs';
import {withLocalFixtures} from './local-fixture-provisioning.mjs';
const jwt=role=>'x.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.x';
const env={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_LOCAL_PROVISION_OPT_IN:'fresh-synthetic-accounts-only',PK_TEST_PUBLISHABLE_KEY:'sb_publishable_fixture',PK_LOCAL_SERVICE_ROLE_KEY:jwt('service_role')};
function fixture(){
 const users=new Map(),roles=new Map(),sessions=new Map(),calls=[];
 let fetchGuard,isolated=true,wrongIdentity=false,wrongRole=false,deleteUnconfirmed=false;
 const success=data=>({data,error:null});
 const database={assertIsolated:async()=>isolated,assignRole:async({id,email,role})=>{assert.equal(users.get(id).email,email);roles.set(id,role);}};
 const createClient=(origin,key,options)=>{
  assert.equal(origin,env.PK_TEST_SUPABASE_URL);
  assert.deepEqual(options.auth,{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false});
  fetchGuard=options.global.fetch;
  if(key===env.PK_LOCAL_SERVICE_ROLE_KEY)return {auth:{admin:{
   createUser:async({email,password,email_confirm})=>{calls.push('create');assert.ok(password.length>=32&&email_confirm);const user={id:randomUUID(),email,is_anonymous:false};users.set(user.id,user);return success({user});},
   getUserById:async id=>users.has(id)?success({user:users.get(id)}):{error:{status:deleteUnconfirmed?503:404}},
   deleteUser:async id=>{calls.push('delete');users.delete(id);roles.delete(id);return success({});}
  }}};
  assert.equal(key,env.PK_TEST_PUBLISHABLE_KEY);
  let current;
  return {auth:{
   signInWithPassword:async({email})=>{const user=[...users.values()].find(u=>u.email===email);current=randomUUID();sessions.set(current,user.id);return success({user,session:{access_token:current}});},
   getUser:async token=>success({user:wrongIdentity?{id:randomUUID(),email:'other@example.invalid',is_anonymous:false}:users.get(sessions.get(token))}),
   signOut:async({scope})=>{assert.equal(scope,'global');sessions.delete(current);return {error:null};}
  }};
 };
 const transport=async(url,init)=>{
  calls.push('http');assert.equal(init.redirect,'error');assert.equal(new URL(url).origin,env.PK_TEST_SUPABASE_URL);
  assert.equal(init.headers.apikey,env.PK_TEST_PUBLISHABLE_KEY);
  const token=init.headers.Authorization.slice(7);const id=sessions.get(token);
  assert.ok(url.includes('user_id=eq.'+id+'&'));
  return Response.json([{role:wrongRole?'moderator':roles.get(id)}]);
 };
 const args={env,createClient,database,transport};
 return {args,users,roles,sessions,calls,guard:()=>fetchGuard,
  setIsolation:v=>isolated=v,setWrongIdentity:v=>wrongIdentity=v,setWrongRole:v=>wrongRole=v,setDeleteUnconfirmed:v=>deleteUnconfirmed=v};
}
const f=fixture(),a=createLocalSupabaseAuthAdapter(f.args);
const email='pkaajobs-admin-test-admin-'+randomUUID()+'@example.invalid';
const password='SyntheticPasswordOnly'.repeat(3);
await assert.rejects(a.createUser({email,password,email_confirm:true}),/isolation not verified/);
f.setIsolation(false);await assert.rejects(a.assertIsolated(env.PK_TEST_SUPABASE_URL),/isolation unconfirmed/);
assert.equal(f.calls.length,0);
f.setIsolation(true);await a.assertIsolated(env.PK_TEST_SUPABASE_URL);
await assert.rejects(a.createUser({email:'real@example.com',password,email_confirm:true}),/Synthetic identity required/);
await assert.rejects(a.deleteUser(randomUUID(),email),/Unrecognized fixture identity/);
assert.equal(f.calls.length,0);
const guard=f.guard();
await assert.rejects(guard('https://fixture.supabase.co/auth/v1/user'),/Nonlocal SDK request refused/);
await assert.rejects(guard(env.PK_TEST_SUPABASE_URL+'/outside'),/scoped acceptance/);
assert.equal(f.calls.length,0);
const user=await a.createUser({email,password,email_confirm:true});
await assert.rejects(a.assignRole(user.id,'moderator',email),/role mismatch/);
await a.assignRole(user.id,'admin',email);
const session=await a.signIn({email,password});
f.setWrongIdentity(true);await assert.rejects(a.getUser(session.access_token),/session mismatch/);f.setWrongIdentity(false);
assert.deepEqual(await a.readRoles(user.id,session.access_token),['admin']);
await a.signOut(session.access_token);
await assert.rejects(a.getUser(session.access_token),/Unknown fixture session/);
await a.deleteUser(user.id,email);
assert.equal(f.users.size,0);
assert.throws(()=>createLocalSupabaseAuthAdapter({...f.args,env:{...env,PK_TEST_TARGET_MODE:'hosted',PK_TEST_SUPABASE_URL:'https://fixture.supabase.co'}}),/Local Auth adapter only/);
assert.throws(()=>createLocalSupabaseAuthAdapter({...f.args,env:{...env,PK_LOCAL_SERVICE_ROLE_KEY:jwt('anon')}}),/service-role JWT required/);
const g=fixture();
await withLocalFixtures({env,adapter:createLocalSupabaseAuthAdapter(g.args),work:async fixtures=>assert.equal(Object.keys(fixtures).length,5)});
assert.equal(g.users.size,0);assert.equal(g.sessions.size,0);assert.equal(g.roles.size,0);
g.setWrongRole(true);
await assert.rejects(withLocalFixtures({env,adapter:createLocalSupabaseAuthAdapter(g.args),work:async()=>assert.fail('Wrong role reached work')}),/acceptance failed/);
assert.equal(g.users.size,0);assert.equal(g.sessions.size,0);
g.setWrongRole(false);g.setDeleteUnconfirmed(true);
await assert.rejects(withLocalFixtures({env,adapter:createLocalSupabaseAuthAdapter(g.args),work:async()=>{}}),/cleanup unconfirmed/);
console.log('PASS local Auth adapter guards, five-identity integration, role verification and cleanup uncertainty (mock SDK only)');

// Foundation integration must reject malformed and foreign identities before
// registering a usable adapter session. Only synthetic SDK responses are used.
const invalidResponses = [
 [() => ({session:{access_token:'unaccepted-synthetic'}}), /did not return an authenticated session/],
 [u => ({user:u}), /did not return an authenticated session/],
 [u => ({user:{...u,id:randomUUID()},session:{access_token:'unaccepted-synthetic'}}), /Foundation fixture identity mismatch/],
 [u => ({user:{...u,email:'other@example.invalid'},session:{access_token:'unaccepted-synthetic'}}), /Foundation fixture identity mismatch/],
 [u => ({user:{...u,is_anonymous:true},session:{access_token:'unaccepted-synthetic'}}), /Foundation fixture identity mismatch/]
];
for (const [response, expected] of invalidResponses) {
 const h=fixture(),makeClient=h.args.createClient;
 let identity;
 h.args.createClient=(origin,key,options)=>{
  const client=makeClient(origin,key,options);
  if(key===env.PK_TEST_PUBLISHABLE_KEY)client.auth.signInWithPassword=async()=>({data:response(identity),error:null});
  return client;
 };
 const adapter=createLocalSupabaseAuthAdapter(h.args);
 await adapter.assertIsolated(env.PK_TEST_SUPABASE_URL);
 identity=await adapter.createUser({email,password,email_confirm:true});
 await assert.rejects(adapter.signIn({email,password}),expected);
 await assert.rejects(adapter.getUser('unaccepted-synthetic'),/Unknown fixture session/);
 await adapter.deleteUser(identity.id,email);
 assert.equal(h.users.size,0);assert.equal(h.sessions.size,0);assert.equal(h.roles.size,0);
}
console.log('PASS five malformed/foreign Foundation sign-in response denials without accepted sessions (mock SDK only)');
