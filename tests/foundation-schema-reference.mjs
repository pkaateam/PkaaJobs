// Offline reference consistency and local review SQL generation only.
// No database connection, migration deployment, provider credentials or data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>JSON.parse(readFileSync(new URL('../database/reference/foundation-current-'+name+'.json',import.meta.url),'utf8'));
const tables=read('tables').tables, inventory=read('functions-inventory').functions;
const functions=[...read('functions-private').functions,...read('functions-public').functions];
const triggers=read('triggers').triggers, policies=read('policies').policies, acl=read('privileges').objects, env=read('environment');
const md5=s=>createHash('md5').update(s,'utf8').digest('hex');
const ident=s=>{assert.match(s,/^[a-z_][a-z_0-9]*$/);return '"'+s+'"';};
const name=(s,n)=>ident(s)+'.'+ident(n);
const functionKey=x=>[x.schema_name,x.function_name,x.arguments].join('|');
const tableKey=x=>x.schema_name+'.'+x.table_name;
const policyKey=x=>x.schemaname+'.'+x.tablename+'.'+x.policyname;
const aclKey=x=>[x.kind,x.schema_name,x.object_name,x.signature].join('|');
const tableKeys=new Set(tables.map(tableKey));
const roles=new Set(['PUBLIC','postgres','anon','authenticated','service_role','pg_database_owner']);
const role=s=>{assert.ok(roles.has(s),'Unexpected role');return s==='PUBLIC'?'PUBLIC':ident(s);};
const literal=s=>"'"+String(s).replaceAll("'","''")+"'";
const sum=(a,k)=>a.reduce((n,x)=>n+x[k].length,0);
function unique(xs,key){assert.equal(new Set(xs.map(key)).size,xs.length,'Duplicate reference identity');}
export function verify(){
 assert.equal(tables.length,25);assert.equal(sum(tables,'columns'),211);assert.equal(sum(tables,'constraints'),125);assert.equal(sum(tables,'indexes'),75);
 unique(tables,tableKey);assert.ok(tables.every(t=>t.rls&&t.owner==='postgres'&&t.columns.every(c=>!c.identity&&!c.generated)&&t.constraints.every(c=>c.validated)&&t.indexes.every(i=>i.valid)));
 assert.equal(inventory.length,52);assert.equal(functions.length,52);unique(inventory,functionKey);unique(functions,functionKey);
 const byKey=new Map(inventory.map(x=>[functionKey(x),x]));
 for(const f of functions){assert.equal(md5(f.definition),f.fingerprint,'Function body changed');assert.equal(byKey.get(functionKey(f))?.fingerprint,f.fingerprint,'Inventory fingerprint mismatch');}
 const fnNames=new Set(functions.map(f=>f.schema_name+'.'+f.function_name));
 assert.equal(triggers.length,22);unique(triggers,x=>[x.schema_name,x.table_name,x.trigger_name].join('|'));
 for(const t of triggers){assert.ok(tableKeys.has(tableKey(t))||tableKey(t)==='auth.users');assert.ok(fnNames.has(t.function_schema+'.'+t.function_name));assert.equal(t.enabled,'O');}
 assert.equal(policies.length,77);unique(policies,policyKey);assert.equal(new Set(policies.map(p=>p.schemaname+'.'+p.tablename)).size,26);
 for(const p of policies){assert.ok(tableKeys.has(p.schemaname+'.'+p.tablename)||(p.schemaname==='storage'&&p.tablename==='objects'));assert.ok(['ALL','SELECT','INSERT','UPDATE','DELETE'].includes(p.cmd));assert.ok(['PERMISSIVE','RESTRICTIVE'].includes(p.permissive));assert.match(p.roles,/^\{[a-z_,]+\}$/);}
 assert.equal(acl.length,79);unique(acl,aclKey);assert.equal(sum(acl,'grants'),588);
 for(const x of acl){assert.ok(['function','relation','schema'].includes(x.kind));assert.ok(roles.has(x.owner));assert.ok(x.grants.every(g=>roles.has(g.grantee)&&roles.has(g.grantor)&&!g.grantable));}
 for(const t of tables)assert.ok(acl.some(a=>a.kind==='relation'&&a.schema_name===t.schema_name&&a.object_name===t.table_name));
 for(const f of functions)assert.ok(acl.some(a=>a.kind==='function'&&a.schema_name===f.schema_name&&a.object_name===f.function_name&&a.signature===f.arguments));
 assert.equal(env.columnGrants.length,54);assert.equal(env.defaultGrants.length,96);assert.equal(env.buckets.length,4);
 for(const c of env.columnGrants){assert.ok(tables.some(t=>tableKey(t)===tableKey(c)&&t.columns.some(x=>x.name===c.column_name)));assert.ok(roles.has(c.grantee)&&!c.grantable);}
 assert.ok(env.buckets.every(b=>b.public===(b.id==='company-logos')));assert.ok(env.buckets.some(b=>b.id==='candidate-cvs'));
 assert.ok(env.eventTriggers.some(t=>t.name==='ensure_rls'&&t.function_name==='rls_auto_enable'));
 console.error('PASS Foundation reference consistency: 25 tables, 52 exact function fingerprints, 22 triggers, 77 policies, 79 ACL objects, 4 buckets');
}
const privileges=new Set(['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN','EXECUTE','USAGE','CREATE']);
const privilege=s=>{assert.ok(privileges.has(s),'Unexpected privilege');return s;};
function generate(){
 const out=['-- REVIEW CANDIDATE ONLY. Never apply to Foundation or any hosted database.',
 '-- Fresh, isolated local Supabase only; verify platform ownership, role membership, default ACLs, event triggers, storage grants and extension compatibility independently.',
 '-- No historical migrations, scheduled jobs, provider event trigger, managed Auth table definitions or user data included.',
 '-- Do not run until reviewed. Transaction fails if prerequisites or existing application tables conflict.',
 'BEGIN;','SET LOCAL statement_timeout = 60000;','SET LOCAL lock_timeout = 5000;',
// Fail before any schema changes unless the local fixture prerequisites hold.
// This is a secondary guard, not proof of locality; CI still verifies the
// disposable container and never supplies hosted credentials.
"DO $review_guard$ BEGIN IF current_user <> 'postgres' OR current_database() NOT IN ('postgres','pkaa_foundation_fixture') OR to_regclass('auth.users') IS NULL OR to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL OR to_regclass('public.profiles') IS NOT NULL OR to_regclass('public.jobs') IS NOT NULL OR to_regclass('private.account_access_state') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected Foundation review environment'; END IF; END $review_guard$;",
 'SET LOCAL search_path = public, extensions, pg_catalog;','SET LOCAL check_function_bodies = off;',
 'CREATE SCHEMA IF NOT EXISTS private;','REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated, service_role;','GRANT USAGE ON SCHEMA private TO authenticated;'];
 const add=s=>out.push(s+';');
 for(const t of tables){
  const q=name(t.schema_name,t.table_name);
  add('CREATE TABLE '+q+' (\n'+t.columns.map(c=>'  '+ident(c.name)+' '+c.type+(c.default!==null?' DEFAULT '+c.default:'')+(c.not_null?' NOT NULL':'')).join(',\n')+'\n)');
  add('ALTER TABLE '+q+' ENABLE ROW LEVEL SECURITY');
  if(t.force_rls)add('ALTER TABLE '+q+' FORCE ROW LEVEL SECURITY');
 }
 for(const t of tables)for(const c of t.constraints.filter(c=>c.type!=='f'))add('ALTER TABLE '+name(t.schema_name,t.table_name)+' ADD CONSTRAINT '+ident(c.name)+' '+c.definition);
 for(const t of tables)for(const c of t.constraints.filter(c=>c.type==='f'))add('ALTER TABLE '+name(t.schema_name,t.table_name)+' ADD CONSTRAINT '+ident(c.name)+' '+c.definition);
 for(const t of tables)for(const i of t.indexes.filter(i=>!t.constraints.some(c=>['p','u','x'].includes(c.type)&&c.name===i.name)))add(i.definition);
 for(const f of functions){
  if(f.function_name==='rls_auto_enable')continue; // local provider owns its own event trigger
  let sql=f.definition;
  if(f.function_name==='guard_company_logo_reference'){
   const old=/https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/company-logos\//g;
   assert.equal([...sql.matchAll(old)].length,1);sql=sql.replace(old,'http://127.0.0.1:54321/storage/v1/object/public/company-logos/');
  }
  assert.ok(!/https?:\/\/(?!127\.0\.0\.1:54321\/)/i.test(sql),'Unexpected nonlocal reference');
  add(sql.trim().replace(/;$/,''));
 }
 for(const a of acl){
  if(a.kind==='schema'||a.object_name==='rls_auto_enable')continue;
  const target=(a.kind==='relation'?'TABLE ':'FUNCTION ')+name(a.schema_name,a.object_name)+(a.kind==='function'?'('+a.signature+')':'');
  add('REVOKE ALL PRIVILEGES ON '+target+' FROM PUBLIC, anon, authenticated, service_role');
  for(const g of a.grants.filter(g=>g.grantee!==a.owner))add('GRANT '+privilege(g.privilege)+' ON '+target+' TO '+role(g.grantee));
 }
 for(const c of env.columnGrants.filter(c=>c.grantee!=='postgres'))add('GRANT '+privilege(c.privilege)+' ('+ident(c.column_name)+') ON TABLE '+name(c.schema_name,c.table_name)+' TO '+role(c.grantee));
 for(const b of env.buckets){
  add('INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES ('+[literal(b.id),literal(b.name),String(b.public),String(b.file_size_limit),'ARRAY['+b.allowed_mime_types.map(literal).join(',')+']::text[]'].join(',')+')');
 }
 for(const p of policies){
  const grantees=p.roles.slice(1,-1).split(',').map(role).join(', ');
  add('CREATE POLICY '+ident(p.policyname)+' ON '+name(p.schemaname,p.tablename)+' AS '+p.permissive+' FOR '+p.cmd+' TO '+grantees+(p.qual?' USING ('+p.qual+')':'')+(p.with_check?' WITH CHECK ('+p.with_check+')':''));
 }
 for(const t of triggers)add(t.definition);
 out.push('COMMIT;','-- End review candidate. Local acceptance marker intentionally not created.');
 return out.join('\n\n')+'\n';
}
verify();
const candidate=generate();
assert.ok(candidate.indexOf('DO $review_guard
assert.equal((candidate.match(/^CREATE POLICY /gm)||[]).length,77);
assert.equal((candidate.match(/^CREATE TRIGGER /gm)||[]).length,22);
assert.equal((candidate.match(/^INSERT INTO storage\.buckets/gm)||[]).length,4);
assert.ok(!/cron\.schedule|CREATE EVENT TRIGGER|https:\/\/[a-z0-9]+\.supabase\.co/i.test(candidate));
if(process.argv.includes('--emit-review-sql'))process.stdout.write(candidate);
else console.log('PASS offline review candidate generation (not executed or approved)');
)>candidate.indexOf('BEGIN;')&&candidate.indexOf('DO $review_guard
assert.equal((candidate.match(/^CREATE POLICY /gm)||[]).length,77);
assert.equal((candidate.match(/^CREATE TRIGGER /gm)||[]).length,22);
assert.equal((candidate.match(/^INSERT INTO storage\.buckets/gm)||[]).length,4);
assert.ok(!/cron\.schedule|CREATE EVENT TRIGGER|https:\/\/[a-z0-9]+\.supabase\.co/i.test(candidate));
if(process.argv.includes('--emit-review-sql'))process.stdout.write(candidate);
else console.log('PASS offline review candidate generation (not executed or approved)');
)<candidate.indexOf('CREATE SCHEMA IF NOT EXISTS private;'),'Review environment guard must precede schema changes');
assert.ok(candidate.includes('SET LOCAL statement_timeout = 60000;')&&candidate.includes('SET LOCAL lock_timeout = 5000;'));
assert.equal((candidate.match(/^CREATE TABLE /gm)||[]).length,25);
assert.equal((candidate.match(/^CREATE POLICY /gm)||[]).length,77);
assert.equal((candidate.match(/^CREATE TRIGGER /gm)||[]).length,22);
assert.equal((candidate.match(/^INSERT INTO storage\.buckets/gm)||[]).length,4);
assert.ok(!/cron\.schedule|CREATE EVENT TRIGGER|https:\/\/[a-z0-9]+\.supabase\.co/i.test(candidate));
if(process.argv.includes('--emit-review-sql'))process.stdout.write(candidate);
else console.log('PASS offline review candidate generation (not executed or approved)');
