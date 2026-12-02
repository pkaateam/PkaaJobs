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
-- No public grant, no writer, and no adoption of existing bans.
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
-- Exact timestamp match is necessary but not proof of sole authority.
-- External dashboard/API mutations and provider race windows remain blockers.
*/
