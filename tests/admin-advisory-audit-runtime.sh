#!/usr/bin/env bash
# Isolated PostgreSQL fixture only. No Supabase connection or production credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
package=database/review/admin-advisory-audit.sql
[[ "$(tail -n 1 "$package")" == "rollback;" ]]
# Fixed disposable CI endpoint. Never consume DATABASE_URL or PGHOST.
export PGSSLMODE=disable
psql_test=(psql -X -h 127.0.0.1 -p 55432 -U postgres -d advisory_audit_test -v ON_ERROR_STOP=1)
{
cat <<'SQL'
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema private;
grant usage on schema auth,private to authenticated,anon,service_role;
-- Synthetic helper contracts, not a simulation of JWT verification.
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('test.actor',true),'')::uuid
$$;
create function private.is_admin() returns boolean language sql stable as $$
 select auth.uid() in ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002')
$$;
create function private.account_access_allowed() returns boolean language sql stable as $$
 select auth.uid() <> '00000000-0000-0000-0000-000000000002'
$$;
SQL
# Execute the exact committed review package, deferring only its final rollback.
sed '$d' "$package"
cat <<'SQL'
set role anon;
do $$ begin
 begin
  perform public.record_admin_advisory_acknowledgment('overview');
  raise exception 'anon public RPC unexpectedly accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform private.record_admin_advisory_acknowledgment('overview');
  raise exception 'anon private RPC unexpectedly accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.admin_advisory_acknowledgment_summary();
  raise exception 'anon report accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set role service_role;
do $$ begin
 begin
  perform public.record_admin_advisory_acknowledgment('overview');
  raise exception 'service_role RPC unexpectedly accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.admin_advisory_acknowledgment_summary();
  raise exception 'service_role report accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform count(*) from private.admin_advisory_acknowledgments;
  raise exception 'service_role table read unexpectedly accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
do $$
declare identity text;
begin
 foreach identity in array array['','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002'] loop
  perform set_config('test.actor',identity,true);
  begin
   perform public.record_admin_advisory_acknowledgment('overview');
   raise exception 'unauthorized RPC accepted';
  exception when insufficient_privilege then null; end;
  begin
   perform private.record_admin_advisory_acknowledgment('overview');
   raise exception 'unauthorized private helper accepted';
  exception when insufficient_privilege then null; end;
  begin
   perform public.admin_advisory_acknowledgment_summary();
   raise exception 'unauthorized report accepted';
  exception when insufficient_privilege then null; end;
  begin
   perform private.admin_advisory_acknowledgment_summary();
   raise exception 'unauthorized private report accepted';
  exception when insufficient_privilege then null; end;
 end loop;
end $$;
select set_config('test.actor','00000000-0000-0000-0000-000000000001',true);
do $$
declare scope_value text;
declare statement text;
begin
 if public.admin_advisory_acknowledgment_summary()->'counts' is distinct from '{"overview":0,"company":0,"vacancy":0,"security":0}'::jsonb then
  raise exception 'empty report invalid';
 end if;
 foreach scope_value in array array[null::text,'','private@example.invalid','approved'] loop
  begin
   perform public.record_admin_advisory_acknowledgment(scope_value);
   raise exception 'invalid scope accepted';
  exception when invalid_parameter_value then null; end;
 end loop;
 foreach scope_value in array array['overview','company','vacancy','security'] loop
  if public.record_admin_advisory_acknowledgment(scope_value) is distinct from true then
   raise exception 'first acknowledgment not recorded';
  end if;
  if public.record_admin_advisory_acknowledgment(scope_value) is distinct from false then
   raise exception 'duplicate acknowledgment accepted';
  end if;
 end loop;
 foreach statement in array array[
 'select * from private.admin_advisory_acknowledgments',
 'insert into private.admin_advisory_acknowledgments values (gen_random_uuid(),''overview'',current_date,now())',
 'update private.admin_advisory_acknowledgments set scope=''security''',
 'delete from private.admin_advisory_acknowledgments'
 ] loop
  begin
   execute statement;
   raise exception 'direct table operation accepted';
  exception when insufficient_privilege then null; end;
 end loop;
end $$;
reset role;
do $$
begin
 if (select count(*) from private.admin_advisory_acknowledgments) <> 4 then
  raise exception 'unexpected event count';
 end if;
 if exists(select 1 from private.admin_advisory_acknowledgments
  where actor_id <> '00000000-0000-0000-0000-000000000001'::uuid
  or event_day <> (recorded_at at time zone 'UTC')::date
  or recorded_at > statement_timestamp()
  or recorded_at < transaction_timestamp()) then
  raise exception 'actor or timestamp provenance invalid';
 end if;
 if (select array_agg(column_name::text order by ordinal_position)
 from information_schema.columns where table_schema='private' and table_name='admin_advisory_acknowledgments')
 is distinct from array['actor_id','scope','event_day','recorded_at'] then
  raise exception 'unexpected persisted fields';
 end if;
 if not (select relrowsecurity from pg_class where oid='private.admin_advisory_acknowledgments'::regclass) then
  raise exception 'RLS disabled';
 end if;
end $$;
-- Owner-only synthetic history verifies boundary and aggregate-only output.
insert into private.admin_advisory_acknowledgments(actor_id,scope,event_day,recorded_at)
select '00000000-0000-0000-0000-000000000004'::uuid,'overview',d,(d::timestamp at time zone 'UTC')
from (select (statement_timestamp() at time zone 'UTC')::date + n as d from unnest(array[-7,-6,1]) as offsets(n)) dates;
set role authenticated;
select set_config('test.actor','00000000-0000-0000-0000-000000000001',true);
do $$
declare result jsonb;
declare today date := (statement_timestamp() at time zone 'UTC')::date;
begin
 result:=public.admin_advisory_acknowledgment_summary();
 if result is distinct from jsonb_build_object('window_start',today-6,'window_end',today,'counts','{"overview":2,"company":1,"vacancy":1,"security":1}'::jsonb) then
  raise exception 'unexpected aggregate report or window';
 end if;
end $$;
reset role;
-- Retention boundary and batch fixture: 501 expired rows, one retained boundary.
insert into private.admin_advisory_acknowledgments(actor_id,scope,event_day,recorded_at)
select gen_random_uuid(),'company',d,(d::timestamp at time zone 'UTC')
from (select (statement_timestamp() at time zone 'UTC')::date-30 as d from generate_series(1,501)) dates;
insert into private.admin_advisory_acknowledgments(actor_id,scope,event_day,recorded_at)
select gen_random_uuid(),'company',d,(d::timestamp at time zone 'UTC')
from (select (statement_timestamp() at time zone 'UTC')::date-29 as d) dates;
set role anon;
do $retention$ begin
 begin
  perform private.purge_expired_admin_advisory_acknowledgments();
  raise exception 'anon purge accepted';
 exception when insufficient_privilege then null; end;
end $retention$;
reset role;
set role service_role;
do $retention$ begin
 begin
  perform private.purge_expired_admin_advisory_acknowledgments();
  raise exception 'service role purge accepted';
 exception when insufficient_privilege then null; end;
end $retention$;
reset role;
set role authenticated;
select set_config('test.actor','00000000-0000-0000-0000-000000000001',true);
do $retention$ begin
 begin
  perform private.purge_expired_admin_advisory_acknowledgments();
  raise exception 'administrator purge accepted';
 exception when insufficient_privilege then null; end;
end $retention$;
reset role;
do $retention$
declare cutoff date := (statement_timestamp() at time zone 'UTC')::date-29;
declare before_summary jsonb;
begin
 before_summary:=private.admin_advisory_acknowledgment_summary();
 if private.purge_expired_admin_advisory_acknowledgments() is distinct from 500 then
  raise exception 'first purge exceeded or missed batch';
 end if;
 if (select count(*) from private.admin_advisory_acknowledgments where event_day<cutoff)<>1 then
  raise exception 'unexpected expired remainder';
 end if;
 if private.purge_expired_admin_advisory_acknowledgments() is distinct from 1 then
  raise exception 'second purge did not remove remainder';
 end if;
 if private.purge_expired_admin_advisory_acknowledgments() is distinct from 0 then
  raise exception 'empty purge not idempotent';
 end if;
 if (select count(*) from private.admin_advisory_acknowledgments where event_day=cutoff)<>1
 or (select count(*) from private.admin_advisory_acknowledgments)<>8 then
  raise exception 'retained rows changed';
 end if;
 if private.admin_advisory_acknowledgment_summary() is distinct from before_summary then
  raise exception 'purge altered seven-day report';
 end if;
end $retention$;
-- Effective privileges and function execution context, not only source patterns.
do $catalog$
declare role_name text;
declare fn text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'private.admin_advisory_acknowledgments','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   or has_any_column_privilege(role_name,'private.admin_advisory_acknowledgments','SELECT,INSERT,UPDATE,REFERENCES') then
   raise exception 'effective table privilege exposed';
  end if;
  foreach fn in array array['private.record_admin_advisory_acknowledgment(text)','public.record_admin_advisory_acknowledgment(text)','private.admin_advisory_acknowledgment_summary()','public.admin_advisory_acknowledgment_summary()'] loop
   if has_function_privilege(role_name,fn,'EXECUTE') is distinct from (role_name='authenticated') then
    raise exception 'unexpected effective RPC grant';
   end if;
   if not exists(select 1 from pg_catalog.pg_proc p where p.oid=to_regprocedure(fn)
    and p.prosecdef=(fn like 'private.%') and p.proconfig @> array['search_path=""']) then
    raise exception 'unexpected routine execution context';
   end if;
  end loop;
  if has_function_privilege(role_name,'private.purge_expired_admin_advisory_acknowledgments()','EXECUTE') then
   raise exception 'effective purge grant exposed';
  end if;
 end loop;
 if not exists(select 1 from pg_catalog.pg_proc p where p.oid=to_regprocedure('private.purge_expired_admin_advisory_acknowledgments()')
  and not p.prosecdef and p.proconfig @> array['search_path=""']) then
  raise exception 'purge execution context changed';
 end if;
end $catalog$;
rollback;
do $$ begin
 if to_regclass('private.admin_advisory_acknowledgments') is not null
 or to_regprocedure('public.record_admin_advisory_acknowledgment(text)') is not null
 or to_regprocedure('private.record_admin_advisory_acknowledgment(text)') is not null
 or to_regprocedure('public.admin_advisory_acknowledgment_summary()') is not null
 or to_regprocedure('private.admin_advisory_acknowledgment_summary()') is not null
 or to_regprocedure('private.purge_expired_admin_advisory_acknowledgments()') is not null then
  raise exception 'review rollback failed';
 end if;
end $$;
SQL
} | "${psql_test[@]}"
echo "Advisory audit PostgreSQL runtime assertions passed"
