// Local fixture database role assignment. Inject an explicitly configured
// node-postgres Client constructor; do not accept arbitrary connection strings.
import assert from 'node:assert/strict';
import {acceptanceOrigin} from './acceptance-origin.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailPattern=/^pkaajobs-(?:admin-test-(?:admin|candidate|employer)|storage-test-storage-(?:owner|other))-[0-9a-f-]{36}@example\.invalid$/;
export function createLocalDatabaseRoleAdapter({env,Client}){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321','Local database adapter only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only','Explicit reviewed-schema opt-in required');
 assert.equal(typeof Client,'function');
 const password=env.PK_LOCAL_DB_PASSWORD;
 assert.ok(typeof password==='string'&&password.length>0,'Local database password required');
 const marker=env.PK_LOCAL_DB_MARKER;
 assert.ok(typeof marker==='string'&&uuid.test(marker),'Local isolation marker required');
 const config={host:'127.0.0.1',port:54322,database:'postgres',user:'postgres',password,ssl:false,connectionTimeoutMillis:5000,statement_timeout:10000,application_name:'pkaajobs_local_acceptance'};
 let verified=false;
 async function use(work){
  const client=new Client(config);
  try{await client.connect();return await work(client);}
  finally{await client.end();}
 }
 async function verify(client){
  const r=await client.query("select current_database() as db, current_user as actor, marker::text as marker from private.pkaajobs_local_acceptance_marker where singleton=true");
  assert.ok(r.rows.length===1&&r.rows[0].db==='postgres'&&r.rows[0].actor==='postgres'&&r.rows[0].marker===marker,'Local database isolation unconfirmed');
 }
 return {
  async assertIsolated(url){
   verified=false;assert.equal(url,origin.origin);
   await use(verify);verified=true;return true;
  },
  async assignRole({id,email,role}){
   assert.ok(verified,'Local database isolation not verified');
   assert.ok(typeof id==='string'&&uuid.test(id)&&typeof email==='string'&&emailPattern.test(email),'Invalid synthetic identity');
   const expected=email.includes('admin-test-admin-')?'admin':email.includes('admin-test-employer-')?'employer':'candidate';
   assert.equal(role,expected,'Synthetic role mismatch');
   await use(async client=>{
    await client.query('BEGIN');
    try{
     await verify(client);
     const u=await client.query('select id,email,is_anonymous from auth.users where id=$1 and email=$2 for update',[id,email]);
     assert.ok(u.rows.length===1&&u.rows[0].id===id&&u.rows[0].email===email&&u.rows[0].is_anonymous===false,'Synthetic Auth identity missing');
     const before=await client.query('select role from public.user_roles where user_id=$1 for update',[id]);
     assert.ok(before.rows.every(x=>x.role==='candidate'||x.role==='employer'),'Existing privileged or unknown role protected');
     await client.query('delete from public.user_roles where user_id=$1 and role in ($2,$3) and role<>$4',[id,'candidate','employer',role]);
     await client.query('insert into public.user_roles(user_id,role) values($1,$2) on conflict(user_id,role) do nothing',[id,role]);
     const after=await client.query('select role from public.user_roles where user_id=$1',[id]);
     assert.ok(after.rows.length===1&&after.rows[0].role===role,'Exact role assignment unconfirmed');
     await client.query('COMMIT');
    }catch{
     try{await client.query('ROLLBACK');}catch{throw Error('Local role rollback unconfirmed');}
     throw Error('Local synthetic role assignment failed');
    }
   });
  }
 };
}
