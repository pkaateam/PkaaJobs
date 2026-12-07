-- REVIEW ONLY: ADM-R06-H02-B02-F01. Never apply to a hosted database.
-- Run only in an isolated database with existing authorization helpers.
-- An acknowledgment request is NOT evidence of reading, understanding or approval.
-- Rollback is intentional. Promotion and retention approval are separate gates.
begin;
create table private.admin_advisory_acknowledgments (
 actor_id uuid not null,
 scope text not null check (scope in ('overview','company','vacancy','security')),
 event_day date not null,
 recorded_at timestamptz not null check (pg_catalog.isfinite(recorded_at)),
 primary key (actor_id,scope,event_day),
 check (event_day=(recorded_at at time zone 'UTC')::date)
);
alter table private.admin_advisory_acknowledgments enable row level security;
revoke all on private.admin_advisory_acknowledgments from public,anon,authenticated,service_role;

create function private.record_admin_advisory_acknowledgment(p_scope text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid := auth.uid();
 recorded timestamptz := statement_timestamp();
begin
 if actor is null or not coalesce(private.is_admin(),false)
 or not coalesce(private.account_access_allowed(),false) then
   raise exception 'Active administrator required' using errcode='42501';
 end if;
 if p_scope is null or p_scope not in ('overview','company','vacancy','security') then
   raise exception 'Invalid advisory scope' using errcode='22023';
 end if;
 insert into private.admin_advisory_acknowledgments(actor_id,scope,event_day,recorded_at)
 values(actor,p_scope,(recorded at time zone 'UTC')::date,recorded)
 on conflict (actor_id,scope,event_day) do nothing;
 return found;
end;
$fn$;
revoke all on function private.record_admin_advisory_acknowledgment(text) from public,anon,authenticated,service_role;
grant execute on function private.record_admin_advisory_acknowledgment(text) to authenticated;

create function public.record_admin_advisory_acknowledgment(p_scope text)
returns boolean language sql security invoker set search_path='' as $fn$
 select private.record_admin_advisory_acknowledgment(p_scope);
$fn$;
revoke all on function public.record_admin_advisory_acknowledgment(text) from public,anon,authenticated,service_role;
grant execute on function public.record_admin_advisory_acknowledgment(text) to authenticated;
-- Fixed seven UTC calendar days, including today. No actor-level drilldown.
create index admin_advisory_acknowledgments_day_idx on private.admin_advisory_acknowledgments(event_day,scope);
create function private.admin_advisory_acknowledgment_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare
 snapshot timestamptz := statement_timestamp();
 today date := (snapshot at time zone 'UTC')::date;
 result jsonb;
begin
 if auth.uid() is null or not coalesce(private.is_admin(),false)
 or not coalesce(private.account_access_allowed(),false) then
   raise exception 'Active administrator required' using errcode='42501';
 end if;
 select jsonb_build_object(
  'window_start',(today-6),'window_end',today,
  'counts',jsonb_build_object(
   'overview',count(*) filter(where scope='overview'),
   'company',count(*) filter(where scope='company'),
   'vacancy',count(*) filter(where scope='vacancy'),
   'security',count(*) filter(where scope='security')
  )
 ) into result
 from private.admin_advisory_acknowledgments
 where event_day between today-6 and today and recorded_at<=snapshot;
 return result;
end;
$fn$;
revoke all on function private.admin_advisory_acknowledgment_summary() from public,anon,authenticated,service_role;
grant execute on function private.admin_advisory_acknowledgment_summary() to authenticated;

create function public.admin_advisory_acknowledgment_summary()
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select private.admin_advisory_acknowledgment_summary();
$fn$;
revoke all on function public.admin_advisory_acknowledgment_summary() from public,anon,authenticated,service_role;
grant execute on function public.admin_advisory_acknowledgment_summary() to authenticated;

-- One request per actor/scope/UTC day; no decision, target, advice text or CV data.
-- No automatic capture, actor-level read/export API, or integration with decision audit.
-- ADM-R06-H02-B05: proposed retention, pending Founder approval.
-- Thirty UTC calendar days including today. Owner-only manual bounded purge.
-- No schedule, browser endpoint, service-role grant or cross-module deletion.
create function private.purge_expired_admin_advisory_acknowledgments()
returns integer language plpgsql volatile security invoker set search_path='' as $purge$
declare
 cutoff date := (statement_timestamp() at time zone 'UTC')::date-29;
 removed integer;
begin
 with expired as (
  select a.actor_id,a.scope,a.event_day
  from private.admin_advisory_acknowledgments a
  where a.event_day<cutoff
  order by a.event_day,a.scope,a.actor_id
  limit 500
  for update skip locked
 )
 delete from private.admin_advisory_acknowledgments a
 using expired e
 where (a.actor_id,a.scope,a.event_day)=(e.actor_id,e.scope,e.event_day);
 get diagnostics removed = row_count;
 return removed;
end;
$purge$;
revoke all on function private.purge_expired_admin_advisory_acknowledgments() from public,anon,authenticated,service_role;

-- Retention and deletion policy must be approved before any production migration.
rollback;
