import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../database/review/admin-advisory-audit.sql',import.meta.url),'utf8');
test('review package cannot persist on standalone execution',()=>{
 assert.match(sql,/\nbegin;\n/);
 assert.match(sql,/\nrollback;\s*$/);
 assert.doesNotMatch(sql,/^commit;/mi);
});
test('private storage has no direct API grants and records only minimal metadata',()=>{
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/revoke all on private\.admin_advisory_acknowledgments from public,anon,authenticated,service_role/i);
 const table=sql.match(/create table private\.admin_advisory_acknowledgments \(([\s\S]*?)\n\);/)[1];
 assert.deepEqual(table.split('\n').filter(x=>/^ (actor_id|scope|event_day|recorded_at) /.test(x)).map(x=>x.trim().split(' ')[0]),['actor_id','scope','event_day','recorded_at']);
 assert.doesNotMatch(table,/email|cv|target_id|notes|decision|payload|review_confirmed/i);
 assert.match(sql,/primary key \(actor_id,scope,event_day\)/);
});
test('RPC checks real identity and both authorization helpers before insert',()=>{
 assert.match(sql,/actor uuid := auth\.uid\(\)/);
 assert.match(sql,/actor is null or not coalesce\(private\.is_admin\(\),false\)\s+or not coalesce\(private\.account_access_allowed\(\),false\)/);
 assert.match(sql,/p_scope is null or p_scope not in \('overview','company','vacancy','security'\)/);
 assert.match(sql,/security definer set search_path=''/);
 assert.match(sql,/language sql security invoker set search_path=''/);
 assert.equal((sql.match(/revoke all on function .* from public,anon,authenticated,service_role;/g)||[]).length,2);
 assert.match(sql,/on conflict \(actor_id,scope,event_day\) do nothing/);
 assert.match(sql,/statement_timestamp\(\)/);
});
