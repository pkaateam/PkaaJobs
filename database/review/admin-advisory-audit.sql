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
-- One request per actor/scope/UTC day; no decision, target, advice text or CV data.
-- No automatic capture, read/export API, or integration with decision audit.
-- Retention and deletion policy must be approved before any production migration.
rollback;
