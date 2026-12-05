// Local-only Auth adapter; pinned SDK and local database adapter injected.
// No provider key is embedded, and nothing in this module runs on import.
import assert from 'node:assert/strict';
import {acceptanceOrigin,assertPublishableKey,acceptanceURL} from './acceptance-origin.mjs';
const emailPattern=/^pkaajobs-(?:admin-test-(?:admin|candidate|employer)|storage-test-storage-(?:owner|other))-[0-9a-f-]{36}@example\.invalid$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function data(result,label){
 if(result?.error||!result?.data)throw Error(label+' failed');
 return result.data;
}
export function createLocalSupabaseAuthAdapter({env,createClient,database,transport=fetch}){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321','Local Auth adapter only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.equal(typeof createClient,'function');
 for(const method of ['assertIsolated','assignRole'])assert.equal(typeof database?.[method],'function');
 const publicKey=env.PK_TEST_PUBLISHABLE_KEY||'',secret=env.PK_LOCAL_SERVICE_ROLE_KEY||'';
 assertPublishableKey(publicKey);
 // Only support the legacy local service-role JWT format here.
 let role;try{role=JSON.parse(Buffer.from(secret.split('.')[1],'base64url')).role;}catch{}
 assert.ok(secret.split('.').length===3&&role==='service_role'&&secret!==publicKey,'Local service-role JWT required');
 const guardedFetch=async(input,init={})=>{
  if(typeof input!=='string'&&!(input instanceof URL))throw Error('Unsupported SDK request type');
  const u=new URL(input);
  if(u.origin!==origin.origin||u.username||u.password||u.hash)throw Error('Nonlocal SDK request refused');
  const safe=acceptanceURL(origin,u.pathname+u.search);
  return transport(safe,{...init,redirect:'error',signal:AbortSignal.timeout(20000)});
 };
 const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:guardedFetch}};
 const admin=createClient(origin.origin,secret,options).auth.admin;
 const publicClient=()=>createClient(origin.origin,publicKey,options);
 const created=new Map(),sessions=new Map();
 let isolated=false;
 function forgetSessions(email){
  for(const [token,record] of sessions){
   if(record.email===email)sessions.delete(token);
  }
 }
 function ready(){assert.ok(isolated,'Local isolation not verified');}
 function owned(id,email){
  ready();assert.ok(uuid.test(id)&&emailPattern.test(email)&&created.get(id)===email,'Unrecognized fixture identity');
 }
 async function currentIdentity(id,email){
  owned(id,email);
  const u=data(await admin.getUserById(id),'Fixture identity read').user;
  assert.ok(u?.id===id&&u.email===email&&u.is_anonymous===false,'Fixture identity changed');
 }
 return {
  async assertIsolated(url){
   assert.equal(url,origin.origin);assert.equal(await database.assertIsolated(origin.origin),true,'Local database isolation unconfirmed');isolated=true;
  },
  async createUser({email,password,email_confirm}){
   ready();assert.ok(emailPattern.test(email)&&typeof password==='string'&&password.length>=32&&Buffer.byteLength(password,'utf8')<=72&&email_confirm===true,'Synthetic identity required');
   const result=await admin.createUser({email,password,email_confirm:true});
   // Preserve only a bounded HTTP status for failed synthetic provisioning.
   // Never print provider messages, response bodies, identities or passwords.
   if(result?.error||!result?.data){
    const status=result?.error?.status;
    console.error('Local synthetic Auth creation rejected status='+(Number.isInteger(status)&&status>=400&&status<=599?status:'unknown'));
   }
   const u=data(result,'Fixture creation').user;
   assert.ok(uuid.test(u?.id||'')&&u.email===email&&!created.has(u.id)&&u.is_anonymous===false,'Unexpected fixture identity');
   created.set(u.id,email);return u;
  },
  async assignRole(id,role,email){
   await currentIdentity(id,email);
   const expected=email.includes('admin-test-admin-')?'admin':email.includes('admin-test-employer-')?'employer':'candidate';
   assert.equal(role,expected,'Fixture role mismatch');
   await database.assignRole({id,email,role});
  },
  async signIn({email,password}){
   ready();assert.ok([...created.values()].includes(email),'Unknown synthetic email');
   const client=publicClient();
   const session=data(await client.auth.signInWithPassword({email,password}),'Fixture sign-in').session;
   assert.ok(typeof session?.access_token==='string'&&session.access_token&&!sessions.has(session.access_token),'Invalid fixture session');
   sessions.set(session.access_token,{client,email});return {access_token:session.access_token};
  },
  async getUser(token){
   ready();const record=sessions.get(token);assert.ok(record,'Unknown fixture session');
   const u=data(await record.client.auth.getUser(token),'Fixture session verification').user;
   assert.ok(created.get(u?.id)===record.email&&u.email===record.email&&u.is_anonymous===false,'Fixture session mismatch');return u;
  },
  async readRoles(id,token){
   const u=await this.getUser(token);assert.equal(u.id,id);
   const response=await guardedFetch(origin.origin+'/rest/v1/user_roles?select=role&user_id=eq.'+id+'&limit=5',{headers:{apikey:publicKey,Authorization:'Bearer '+token}});
   assert.equal(response.status,200,'Fixture role read failed');
   const rows=await response.json();assert.ok(Array.isArray(rows));return rows.map(row=>row.role);
  },
  async signOut(token){
   ready();const record=sessions.get(token);assert.ok(record,'Unknown fixture session');
   const result=await record.client.auth.signOut({scope:'global'});
   if(result?.error)throw Error('Fixture sign-out failed');
   forgetSessions(record.email);
  },
  async deleteUser(id,email){
   await currentIdentity(id,email);
   const result=await admin.deleteUser(id);
   if(result?.error)throw Error('Fixture deletion failed');
   const after=await admin.getUserById(id);
   // Only explicit not-found is acceptable evidence; other failures are uncertain.
   assert.ok(after?.error&&(after.error.status===404||after.error.code==='user_not_found'),'Fixture deletion unconfirmed');
   forgetSessions(email);
   created.delete(id);
  }
 };
}
