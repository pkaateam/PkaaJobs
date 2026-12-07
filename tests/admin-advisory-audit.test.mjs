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
 assert.equal((sql.match(/revoke all on function .* from public,anon,authenticated,service_role;/g)||[]).length,5);
 assert.match(sql,/on conflict \(actor_id,scope,event_day\) do nothing/);
 assert.match(sql,/statement_timestamp\(\)/);
});

test('aggregate report has a fixed window, no caller filters or identity output',()=>{
 const report=sql.slice(sql.indexOf('create function private.admin_advisory_acknowledgment_summary()'),sql.indexOf('-- ADM-R06-H02-B05:'));
 assert.match(report,/auth\.uid\(\) is null or not coalesce\(private\.is_admin\(\),false\)\s+or not coalesce\(private\.account_access_allowed\(\),false\)/);
 assert.match(report,/event_day between today-6 and today and recorded_at<=snapshot/);
 assert.match(report,/'window_start',\(today-6\),'window_end',today/);
 for(const scope of ['overview','company','vacancy','security'])assert.ok(report.includes("'"+scope+"',count(*) filter(where scope='"+scope+"')"));
 assert.doesNotMatch(report,/actor_id|jsonb_agg|row_to_json|execute format/i);
 assert.match(report,/revoke all on function public\.admin_advisory_acknowledgment_summary\(\) from public,anon,authenticated,service_role/);
});

test('retention is fixed, bounded, private and not granted to API roles',()=>{
 const purge=sql.slice(sql.indexOf('create function private.purge_expired_admin_advisory_acknowledgments()'));
 assert.match(purge,/security invoker set search_path=''/);
 assert.match(purge,/cutoff date := \(statement_timestamp\(\) at time zone 'UTC'\)::date-29;/);
 assert.match(purge,/where a\.event_day<cutoff[\s\S]*limit 500\s+for update skip locked/);
 assert.match(purge,/delete from private\.admin_advisory_acknowledgments a/);
 assert.match(purge,/revoke all on function private\.purge_expired_admin_advisory_acknowledgments\(\) from public,anon,authenticated,service_role;/);
 assert.doesNotMatch(sql,/create function public\.purge_|grant execute on function private\.purge_|cron\.schedule/i);
 assert.match(purge,/get diagnostics removed = row_count;\s+return removed;/);
});
