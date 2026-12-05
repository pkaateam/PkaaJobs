// Read-only preflight for a reviewed local Supabase schema. Never applies
// migrations, creates markers, connects to hosted services, or reads user rows.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {acceptanceOrigin} from './acceptance-origin.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
export function expectedFingerprints(){
 const files=['database/proposals/account-access-gate.sql','database/proposals/account-access-audit.sql'];
 const rows=files.flatMap(p=>[...read(p).matchAll(/n\.nspname='([^']+)'\s+and p\.proname='([^']+)'\s+and pg_get_function_identity_arguments\(p\.oid\)='([^']*)'\s+and md5\(pg_get_functiondef\(p\.oid\)\)='([a-f0-9]{32})'/g)].map(m=>m.slice(1)));
 assert.equal(rows.length,16,'Expected 16 proposal fingerprints');
 assert.equal(new Set(rows.map(r=>r.slice(0,3).join('|'))).size,16);
 return rows;
}
export async function verifyLocalSchema(client){
 const expected=expectedFingerprints();
 const result=await client.query(
 "select n.nspname as schema_name,p.proname as function_name,pg_get_function_identity_arguments(p.oid) as arguments,md5(pg_get_functiondef(p.oid)) as fingerprint from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind='f' and n.nspname in ('private','public') and p.proname=any($1::text[])",
 [expected.map(r=>r[1])]);
 const matches=new Set(result.rows.map(r=>[r.schema_name,r.function_name,r.arguments,r.fingerprint].join('|')));
 assert.ok(expected.every(r=>matches.has(r.join('|'))),'Local schema fingerprint mismatch');
 const relations=await client.query("select n.nspname||'.'||c.relname as name,c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname in ('public','storage')");
 const names=new Set(relations.rows.filter(r=>r.rls===true).map(r=>r.name));
 const gate=read('database/proposals/account-access-gate.sql');
 const inventory=[...gate.slice(0,gate.indexOf('-- Mandatory next steps')).matchAll(/'(public|storage)\.([a-z_]+)'/g)].map(m=>m[1]+'.'+m[2]);
 assert.equal(new Set(inventory).size,26);
 assert.ok(inventory.every(name=>names.has(name)),'Local relation inventory or RLS mismatch');
 const bucket=await client.query("select public from storage.buckets where id=$1",['candidate-cvs']);
 assert.ok(bucket.rows.length===1&&bucket.rows[0].public===false,'Private candidate CV bucket required');
 const inactive=await client.query("select to_regclass('private.account_access_state') is null and to_regclass('private.account_access_operations') is null as inactive");
 assert.equal(inactive.rows[0]?.inactive,true,'Inactive account access proposals required');
 return {fingerprints:16,rlsRelations:26,privateCVBucket:true};
}
export async function preflightLocalSchema({env,Client}){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321','Local schema preflight only');
 assert.equal(env.PK_LOCAL_DB_OPT_IN,'reviewed-local-schema-only');
 assert.equal(typeof Client,'function');
 assert.ok(typeof env.PK_LOCAL_DB_PASSWORD==='string'&&env.PK_LOCAL_DB_PASSWORD.length>0,'Local database password required');
 assert.match(env.PK_LOCAL_DB_MARKER||'',/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
 const c=new Client({host:'127.0.0.1',port:54322,user:'postgres',database:'postgres',password:env.PK_LOCAL_DB_PASSWORD,ssl:false,connectionTimeoutMillis:5000,statement_timeout:10000});
 try{
  await c.connect();
  await c.query('BEGIN READ ONLY');
  const m=await c.query("select current_database() as db,current_user as actor,marker::text as marker from private.pkaajobs_local_acceptance_marker where singleton=true");
  assert.ok(m.rows.length===1&&m.rows[0].db==='postgres'&&m.rows[0].actor==='postgres'&&m.rows[0].marker===env.PK_LOCAL_DB_MARKER,'Local isolation marker mismatch');
  const result=await verifyLocalSchema(c);
  await c.query('ROLLBACK');
  return result;
 }finally{await c.end();}
}
async function selfTest(){
 const fingerprints=expectedFingerprints().map(([schema_name,function_name,arguments_,fingerprint])=>({schema_name,function_name,arguments:arguments_,fingerprint}));
 const gate=read('database/proposals/account-access-gate.sql');
 const relations=[...gate.slice(0,gate.indexOf('-- Mandatory next steps')).matchAll(/'(public|storage)\.([a-z_]+)'/g)].map(m=>({name:m[1]+'.'+m[2],rls:true}));
 let fault='';
 const c={query:async q=>{
  if(q.includes('pg_get_functiondef'))return {rows:fault==='fingerprint'?fingerprints.slice(1):fault==='changed-definition'?fingerprints.map((r,i)=>i===0?{...r,fingerprint:'00000000000000000000000000000000'}:r):fingerprints};
  if(q.includes('pg_class'))return {rows:fault==='rls'?relations.slice(1):fault==='disabled-rls'?relations.map((r,i)=>i===0?{...r,rls:false}:r):relations};
  if(q.includes('storage.buckets'))return {rows:fault==='missing-bucket'?[]:[{public:fault==='bucket'}]};
  if(q.includes('to_regclass'))return {rows:[{inactive:fault!=='proposal'}]};
  throw Error('Unexpected catalog query');
 }};
 assert.deepEqual(await verifyLocalSchema(c),{fingerprints:16,rlsRelations:26,privateCVBucket:true});
 for(const [f,pattern] of [['fingerprint',/fingerprint mismatch/],['changed-definition',/fingerprint mismatch/],['rls',/RLS mismatch/],['disabled-rls',/RLS mismatch/],['bucket',/Private candidate/],['missing-bucket',/Private candidate/],['proposal',/Inactive account/]]){fault=f;await assert.rejects(verifyLocalSchema(c),pattern);}
 console.log('PASS local schema preflight catalog checks and failure detection (mock only)');
}
if(process.argv.includes('--self-test'))await selfTest();
