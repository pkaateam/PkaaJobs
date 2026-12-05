/*
-- Inactive proposal: durable ban provenance, not an Auth mutation.
-- Store the exact observed expiration, not only a boolean. Pending/ambiguous
-- provider writes require reconciliation, never automatic ownership adoption.
create table private.account_access_ban_provenance(
 target_user_id uuid primary key references auth.users(id) on delete cascade,
 suspend_request_id uuid not null unique references private.account_access_operations(request_id),
 state text not null check(state in ('pending','confirmed','release_pending','released')),
 observed_banned_until timestamptz,
 restore_request_id uuid unique references private.account_access_operations(request_id),
 updated_at timestamptz not null default clock_timestamp(),
 check((state='pending' and observed_banned_until is null and restore_request_id is null)
 or (state='confirmed' and observed_banned_until is not null and restore_request_id is null)
 or (state in ('release_pending','released') and observed_banned_until is not null and restore_request_id is not null))
);
alter table private.account_access_ban_provenance enable row level security;
revoke all on private.account_access_ban_provenance from public,anon,authenticated,service_role;

-- Internal read-only guard. A server must first record independently verified
-- provenance through a separately reviewed transition implementation.
-- No public grant and no adoption of existing bans.
create function private.account_access_owns_ban(p_request uuid,p_target uuid)
returns boolean language plpgsql stable security definer set search_path='' as $ownership$
begin
 if auth.uid() is null or not private.account_access_allowed() or not private.is_admin()
 then return false;end if;
 return exists(
 select 1 from private.account_access_ban_provenance p
 join private.account_access_operations o on o.request_id=p_request and o.target_user_id=p.target_user_id
 join private.account_access_state s on s.user_id=p.target_user_id
 join auth.users u on u.id=p.target_user_id
 where p.target_user_id=p_target and o.actor_id=auth.uid()
 and p.state='confirmed' and s.suspended
 and u.banned_until is not distinct from p.observed_banned_until
 and u.banned_until>statement_timestamp()
 and ((o.action='suspend' and o.request_id=p.suspend_request_id and o.phase in ('gate_closed','auth_banned','sessions_revoked') and s.revision=o.expected_revision+1)
 or (o.action='restore' and o.phase='sessions_revoked' and s.revision=o.expected_revision))
 and not exists(select 1 from public.user_roles r where r.user_id=p_target and r.role in ('admin','moderator'))
 and exists(select 1 from public.user_roles r where r.user_id=p_target and r.role in ('candidate','employer'))
 );
end $ownership$;
revoke all on function private.account_access_owns_ban(uuid,uuid) from public,anon,authenticated,service_role;
-- Internal transition contract. A pending write is intentionally NOT retryable
-- automatically: a lost provider response requires independent reconciliation.
-- Caller must hold the target advisory lock and validate exclusive provider
-- authority. No direct modification of auth.users occurs here.
create function private.advance_account_ban_provenance(p_request uuid,p_target uuid,p_step text,p_observed_until timestamptz default null)
returns boolean language plpgsql security definer set search_path='' as $transition$
declare
 op private.account_access_operations%rowtype;
 provenance private.account_access_ban_provenance%rowtype;
 actual_until timestamptz;
 gate_revision bigint;
begin
 perform private.assert_account_operation_target(p_target);
 select * into op from private.account_access_operations
 where request_id=p_request and target_user_id=p_target and actor_id=auth.uid() for update;
 if not found then raise exception 'Operation unavailable' using errcode='42501';end if;
 select revision into gate_revision from private.account_access_state where user_id=p_target and suspended for update;
 if not found or gate_revision<>op.expected_revision+(case when op.action='suspend' then 1 else 0 end)
 then raise exception 'Gate state unconfirmed' using errcode='55000';end if;
 select banned_until into actual_until from auth.users where id=p_target;
 select * into provenance from private.account_access_ban_provenance where target_user_id=p_target for update;
 if p_step='prepare_ban' and op.action='suspend' and op.phase='gate_closed' then
  if p_observed_until is not null or actual_until>clock_timestamp() or (provenance.state is not null and provenance.state<>'released')
  then raise exception 'Existing or ambiguous ban' using errcode='55000';end if;
  insert into private.account_access_ban_provenance(target_user_id,suspend_request_id,state)
  values(p_target,p_request,'pending')
  on conflict(target_user_id) do update set suspend_request_id=excluded.suspend_request_id,state='pending',
    observed_banned_until=null,restore_request_id=null,updated_at=clock_timestamp()
  where private.account_access_ban_provenance.state='released';
  if not found then raise exception 'Ban preparation unavailable' using errcode='55000';end if;
 elsif p_step='confirm_ban' and op.action='suspend' and op.phase='gate_closed' then
  if provenance.state is distinct from 'pending' or provenance.suspend_request_id is distinct from p_request
    or p_observed_until is null or not pg_catalog.isfinite(p_observed_until)
    or p_observed_until<=clock_timestamp() or actual_until is distinct from p_observed_until
  then raise exception 'Ban confirmation unavailable' using errcode='55000';end if;
  update private.account_access_ban_provenance set state='confirmed',observed_banned_until=p_observed_until,updated_at=clock_timestamp() where target_user_id=p_target;
 elsif p_step='prepare_release' and op.action='restore' and op.phase='sessions_revoked' then
  if p_observed_until is null or provenance.observed_banned_until is distinct from p_observed_until or not private.account_access_owns_ban(p_request,p_target)
  then raise exception 'Ban ownership unconfirmed' using errcode='55000';end if;
  update private.account_access_ban_provenance set state='release_pending',restore_request_id=p_request,updated_at=clock_timestamp() where target_user_id=p_target;
 elsif p_step='confirm_release' and op.action='restore' and op.phase='sessions_revoked' then
  if provenance.state is distinct from 'release_pending' or provenance.restore_request_id is distinct from p_request
    or p_observed_until is not null or actual_until>clock_timestamp()
  then raise exception 'Ban release unconfirmed' using errcode='55000';end if;
  update private.account_access_ban_provenance set state='released',updated_at=clock_timestamp() where target_user_id=p_target;
 else raise exception 'Invalid ban provenance transition' using errcode='22023';
 end if;
 return true;
end $transition$;
revoke all on function private.advance_account_ban_provenance(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
-- Exact timestamp match is necessary but not proof of sole authority.
-- External dashboard/API mutations and provider race windows remain blockers.
*/
