import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createLocalDatabaseRoleAdapter} from './local-database-role-adapter.mjs';
const marker=randomUUID(),id=randomUUID(),email='pkaajobs-admin-test-admin-'+randomUUID()+'@example.invalid';
const env={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_LOCAL_PROVISION_OPT_IN:'fresh-synthetic-accounts-only',PK_LOCAL_DB_OPT_IN:'reviewed-local-schema-only',PK_LOCAL_DB_PASSWORD:'fixture-only',PK_LOCAL_DB_MARKER:marker};
let rows=['candidate'],actualMarker=marker,identity=true,failInsert=false,failRollback=false,connections=0,closed=0;
const calls=[];
class Client{
 constructor(config){assert.equal(config.host,'127.0.0.1');assert.equal(config.port,54322);assert.equal(config.database,'postgres');assert.equal(config.ssl,false);assert.equal(config.connectionString,undefined);}
 async connect(){connections++;}
 async end(){closed++;}
 async query(q,args){
  calls.push(q);
  if(q==='BEGIN'){this.snapshot=[...rows];return {command:'BEGIN',rows:[]};}
  if(q==='COMMIT'){this.snapshot=null;return {command:'COMMIT',rows:[]};}
  if(q==='ROLLBACK'){if(failRollback)throw Error('rollback');rows=this.snapshot;return {command:'ROLLBACK',rows:[]};}
  if(q.includes('pkaajobs_local_acceptance_marker'))return {rows:[{db:'postgres',actor:'postgres',marker:actualMarker}]};
  if(q.startsWith('select id,email')){assert.deepEqual(args,[id,email]);return {rows:identity?[{id,email,is_anonymous:false}]:[]};}
  if(q.startsWith('select role')){assert.deepEqual(args,[id]);return {rows:rows.map(role=>({role}))};}
  if(q.startsWith('delete from public.user_roles')){assert.deepEqual(args,[id,'candidate','employer','admin']);rows=rows.filter(x=>x!=='candidate'&&x!=='employer');return {rows:[]};}
  if(q.startsWith('insert into public.user_roles')){assert.deepEqual(args,[id,'admin']);if(failInsert)throw Error('insert');rows.push('admin');return {rows:[]};}
  throw Error('Unexpected SQL');
 }
}
const a=createLocalDatabaseRoleAdapter({env,Client});
await assert.rejects(a.assignRole({id,email,role:'admin'}),/isolation not verified/);
assert.equal(connections,0);
await a.assertIsolated(env.PK_TEST_SUPABASE_URL);
await assert.rejects(a.assignRole({id,email,role:'moderator'}),/role mismatch/);
await assert.rejects(a.assignRole({id,email:'real@example.com',role:'admin'}),/Invalid synthetic identity/);
assert.equal(connections,1);
actualMarker=randomUUID();await assert.rejects(a.assignRole({id,email,role:'admin'}),/assignment failed/);assert.deepEqual(rows,['candidate']);actualMarker=marker;
identity=false;await assert.rejects(a.assignRole({id,email,role:'admin'}),/assignment failed/);assert.deepEqual(rows,['candidate']);identity=true;
rows=['moderator'];await assert.rejects(a.assignRole({id,email,role:'admin'}),/assignment failed/);assert.deepEqual(rows,['moderator']);
rows=['candidate'];failInsert=true;await assert.rejects(a.assignRole({id,email,role:'admin'}),/assignment failed/);assert.deepEqual(rows,['candidate']);
failRollback=true;await assert.rejects(a.assignRole({id,email,role:'admin'}),/rollback unconfirmed/);
failRollback=false;failInsert=false;rows=['candidate'];
await a.assignRole({id,email,role:'admin'});assert.deepEqual(rows,['admin']);
assert.equal(connections,closed);
assert.throws(()=>createLocalDatabaseRoleAdapter({env:{...env,PK_TEST_TARGET_MODE:'hosted',PK_TEST_SUPABASE_URL:'https://fixture.supabase.co'},Client}),/Local database adapter only/);
assert.throws(()=>createLocalDatabaseRoleAdapter({env:{...env,PK_LOCAL_DB_MARKER:''},Client}),/marker required/);
console.log('PASS local database role adapter isolation, privileged role protection, rollback and exact role verification (mock client)');
