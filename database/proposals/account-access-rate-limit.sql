/*
-- Proposal only. Not a migration. Execute only in an isolated fixture.
-- Per-administrator fixed-window limit: 10 accepted requests per minute.
-- One row per administrator, no request bodies, tokens or IP addresses.
create table private.account_access_rate_limits(
 actor_id uuid primary key references auth.users(id) on delete cascade,
 window_start timestamptz not null,
 request_count integer not null check(request_count between 1 and 10)
);
alter table private.account_access_rate_limits enable row level security;
revoke all on private.account_access_rate_limits from public,anon,authenticated,service_role;

create function private.consume_account_access_rate_limit()
returns boolean
language plpgsql security definer set search_path='' as $rate$
declare
 actor uuid:=auth.uid();
 bucket timestamptz:=pg_catalog.date_trunc('minute',pg_catalog.clock_timestamp(),'UTC');
 accepted boolean;
begin
 if actor is null or not private.account_access_allowed() or not private.is_admin()
 then raise exception 'Administrator authorization required' using errcode='42501';end if;
 insert into private.account_access_rate_limits as existing(actor_id,window_start,request_count)
 values(actor,bucket,1)
 on conflict(actor_id) do update
 set window_start=excluded.window_start,
 request_count=case when existing.window_start<excluded.window_start then 1 else existing.request_count+1 end
 where existing.window_start<excluded.window_start
 or (existing.window_start=excluded.window_start and existing.request_count<10)
 returning true into accepted;
 return coalesce(accepted,false);
end $rate$;
revoke all on function private.consume_account_access_rate_limit() from public,anon,authenticated,service_role;
-- No public wrapper. A dedicated server role and narrow grants require review.
*/
