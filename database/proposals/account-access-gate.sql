-- PkaaJobs V1.0 — account access enforcement proposal (NOT a deployable migration).
-- Review in an isolated Supabase environment first. Intentionally rolls back.
-- This is only the RLS/session gate. It does not suspend Auth accounts, protect
-- private SECURITY DEFINER entrypoints or expose administrator mutations.
begin;
create table private.account_access_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  suspended boolean not null default false,
  revision bigint not null default 0 check (revision >= 0),
  sessions_valid_after timestamptz not null default '-infinity'::timestamptz,
  updated_at timestamptz not null default now()
);
alter table private.account_access_state enable row level security;
revoke all on private.account_access_state from public, anon, authenticated;

-- No caller-supplied user ID, no user-editable metadata, no access to raw tokens.
-- Existing Auth session must belong to the current authenticated nonanonymous
-- user. A restoration cutoff prevents pre-restoration sessions from reviving.
create function private.account_access_allowed() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  session_text text := auth.jwt()->>'session_id';
  session_uuid uuid;
begin
  if actor is null or session_text is null or
     session_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then return false; end if;
  session_uuid:=session_text::uuid;
  return exists (
    select 1
    from auth.users u
    join auth.sessions s on s.user_id=u.id and s.id=session_uuid
    left join private.account_access_state a on a.user_id=u.id
    where u.id=actor and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (s.not_after is null or s.not_after>statement_timestamp())
      and not coalesce(a.suspended,false)
      and s.created_at is not null
      and s.created_at>coalesce(a.sessions_valid_after,'-infinity'::timestamptz)
  );
end;
$$;
revoke all on function private.account_access_allowed() from public, anon, authenticated;
grant execute on function private.account_access_allowed() to authenticated;

-- Restrictive policies intersect with existing ownership and role policies;
-- they do not grant any permissions. Explicit inventory prevents accidental
-- changes to unrelated managed schemas. Public anonymous access is unchanged.
do $$
declare target text; schema_name text; relation_name text;
begin
 foreach target in array array[
 'public.account_role_events','public.advertisements','public.application_documents',
 'public.application_status_history','public.applications','public.audit_evidence_register',
 'public.candidate_career_preferences','public.companies','public.company_verification_events',
 'public.devices','public.employer_verifications','public.enquiries','public.job_duplicates',
 'public.job_imports','public.job_review_events','public.jobs','public.notification_preferences',
 'public.notifications','public.pk_drafts','public.profiles','public.saved_jobs',
 'public.security_incident_events','public.security_incidents','public.sponsor_payments',
 'public.user_roles','storage.objects'
 ] loop
   schema_name:=split_part(target,'.',1);
   relation_name:=split_part(target,'.',2);
   execute format('create policy account_active_gate on %I.%I as restrictive for all to authenticated using ((select private.account_access_allowed())) with check ((select private.account_access_allowed()))',schema_name,relation_name);
 end loop;
end $$;

-- Mandatory next steps before integration:
-- * Validate the 11 authenticated-callable private definer functions and
--   all additional service, storage/signed URL and realtime entrypoints.
-- * Add trusted server-only suspension/restoration operations with expected
--   state, protected administrator targets, reason and atomic audit evidence.
-- * Coordinate Auth ban/unban and session revocation; retain app suspension
--   on partial failure; set cutoff on restoration and require fresh login.
-- * Test synthetic identities, stale JWTs, RPC bypass, concurrent changes,
--   cached/signed URLs, normal role workflows and advisor findings.
-- * Do not change RLS or activate this fragment on Foundation yet.

-- Private transition evidence: no direct browser read or write.
create table private.account_access_events (
  request_id uuid primary key,
  target_user_id uuid not null,
  actor_id uuid not null,
  old_revision bigint not null check (old_revision >= 0),
  new_revision bigint not null check (new_revision = old_revision + 1),
  action text not null check (action in ('suspended','restored')),
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  occurred_at timestamptz not null default clock_timestamp(),
  unique(target_user_id,new_revision),
  check (actor_id <> target_user_id)
);
alter table private.account_access_events enable row level security;
revoke all on private.account_access_events from public, anon, authenticated, service_role;

-- Internal database operation only. No browser/REST grant. A trusted future
-- server must provide the independently verified administrator JWT context.
-- Suspension must precede Auth ban/revocation; restoration must follow
-- confirmed Auth cleanup. This function does not perform those Auth steps.
create function private.change_account_access_state(
  p_request_id uuid, p_target uuid, p_expected_revision bigint,
  p_suspend boolean, p_reason text
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  reason_text text := pg_catalog.btrim(p_reason);
  prior private.account_access_events%rowtype;
  current_state private.account_access_state%rowtype;
  next_revision bigint;
begin
  if actor is null or not private.account_access_allowed() or not private.is_admin()
  then raise exception 'Active administrator required' using errcode='42501';end if;
  if p_request_id is null or p_target is null or p_target=actor
    or p_expected_revision is null or p_expected_revision<0
    or p_suspend is null or reason_text is null or char_length(reason_text) not between 1 and 2000
  then raise exception 'Invalid access state request' using errcode='22023';end if;

  -- Same target-account lock as existing ordinary-role change operation.
  perform 1 from auth.users where id=p_target for update;
  if not found then raise exception 'Target account unavailable' using errcode='22023';end if;
  if exists(select 1 from public.user_roles where user_id=p_target and role in ('admin','moderator'))
  then raise exception 'Privileged account protected' using errcode='42501';end if;
  if not exists(select 1 from public.user_roles where user_id=p_target and role in ('candidate','employer'))
  then raise exception 'Ordinary account required' using errcode='22023';end if;

  select * into prior from private.account_access_events where request_id=p_request_id;
  if found then
    if prior.target_user_id=p_target and prior.actor_id=actor
      and prior.old_revision=p_expected_revision
      and prior.action=case when p_suspend then 'suspended' else 'restored' end
      and prior.reason=reason_text
    then return prior.new_revision;end if;
    raise exception 'Request identifier already used' using errcode='22023';
  end if;

  insert into private.account_access_state(user_id) values(p_target)
    on conflict(user_id) do nothing;
  select * into strict current_state from private.account_access_state where user_id=p_target for update;
  if current_state.revision<>p_expected_revision or current_state.suspended=p_suspend
  then raise exception 'Access state changed; refresh before retry' using errcode='40001';end if;
  -- Auth must be unbanned before restoration. A later orchestration layer
  -- must also confirm revocation; do not expose this function until then.
  if not p_suspend and exists(select 1 from auth.users where id=p_target and banned_until>statement_timestamp())
  then raise exception 'Auth account remains banned' using errcode='22023';end if;

  next_revision:=current_state.revision+1;
  update private.account_access_state
    set suspended=p_suspend, revision=next_revision,
        sessions_valid_after=clock_timestamp(), updated_at=clock_timestamp()
    where user_id=p_target;
  insert into private.account_access_events(request_id,target_user_id,actor_id,old_revision,new_revision,action,reason)
    values(p_request_id,p_target,actor,current_state.revision,next_revision,
      case when p_suspend then 'suspended' else 'restored' end,reason_text);
  return next_revision;
end;
$$;
revoke all on function private.change_account_access_state(uuid,uuid,bigint,boolean,text)
  from public, anon, authenticated, service_role;
-- No execution grant or exposed wrapper until server orchestration and
-- populated acceptance tests are implemented. Audit integration is outstanding.


-- Durable journal proposal. All functions remain internal and ungranted.
-- A per-target partial unique index prevents concurrent opposite operations.
-- External Auth calls still require a separately verified distributed lock
-- and idempotent provider adapter; the journal alone does not provide either.
create table private.account_access_operations (
  request_id uuid primary key,
  target_user_id uuid not null,
  actor_id uuid not null,
  action text not null check (action in ('suspend','restore')),
  expected_revision bigint not null check (expected_revision>=0),
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  phase text not null default 'begin',
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (actor_id<>target_user_id),
  check ((action='suspend' and phase in ('begin','gate_closed','auth_banned','sessions_revoked','complete'))
      or (action='restore' and phase in ('begin','sessions_revoked','auth_unbanned','complete')))
);
create unique index account_access_one_pending on private.account_access_operations(target_user_id) where phase<>'complete';
alter table private.account_access_operations enable row level security;
revoke all on private.account_access_operations from public, anon, authenticated, service_role;

create function private.assert_account_operation_target(p_target uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.account_access_allowed() or not private.is_admin()
 then raise exception 'Active administrator required' using errcode='42501';end if;
 if p_target is null or p_target=auth.uid() then raise exception 'Protected target' using errcode='42501';end if;
 perform 1 from auth.users where id=p_target for update;
 if not found then raise exception 'Account unavailable' using errcode='22023';end if;
 if exists(select 1 from public.user_roles where user_id=p_target and role in ('admin','moderator'))
 or not exists(select 1 from public.user_roles where user_id=p_target and role in ('candidate','employer'))
 then raise exception 'Protected or nonordinary target' using errcode='42501';end if;
end $$;
revoke all on function private.assert_account_operation_target(uuid) from public, anon, authenticated, service_role;

create function private.begin_account_access_operation(p_request uuid,p_target uuid,p_action text,p_revision bigint,p_reason text)
returns private.account_access_operations
language plpgsql security definer set search_path='' as $$
declare op private.account_access_operations%rowtype; current_state private.account_access_state%rowtype;
begin
 perform private.assert_account_operation_target(p_target);
 if p_request is null or p_action is null or p_action not in ('suspend','restore') or p_revision is null or p_revision<0
 or p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000
 then raise exception 'Invalid operation' using errcode='22023';end if;
 select * into op from private.account_access_operations where request_id=p_request;
 if found then
  if op.actor_id=auth.uid() and op.target_user_id=p_target and op.action=p_action and op.expected_revision=p_revision and op.reason=btrim(p_reason) then return op;end if;
  raise exception 'Request identifier already used' using errcode='22023';
 end if;
 insert into private.account_access_state(user_id) values(p_target) on conflict(user_id) do nothing;
 select * into strict current_state from private.account_access_state where user_id=p_target for update;
 if current_state.revision<>p_revision or current_state.suspended=(p_action='suspend') then raise exception 'Account state changed' using errcode='40001';end if;
 insert into private.account_access_operations(request_id,target_user_id,actor_id,action,expected_revision,reason)
 values(p_request,p_target,auth.uid(),p_action,p_revision,btrim(p_reason)) returning * into op;
 return op;
end $$;
revoke all on function private.begin_account_access_operation(uuid,uuid,text,bigint,text) from public, anon, authenticated, service_role;

-- Advance only the exact expected phase. Gate mutations and journal updates
-- share a transaction. Provider-dependent phases are NOT proof of provider
-- success: the future trusted adapter must verify provider state before calling.
create function private.advance_account_access_operation(p_request uuid,p_expected_phase text,p_next_phase text)
returns private.account_access_operations
language plpgsql security definer set search_path='' as $$
declare op private.account_access_operations%rowtype; target uuid; next_allowed text;
begin
 if auth.uid() is null or not private.account_access_allowed() or not private.is_admin()
 then raise exception 'Active administrator required' using errcode='42501';end if;
 select target_user_id into target from private.account_access_operations where request_id=p_request and actor_id=auth.uid();
 if not found then raise exception 'Operation unavailable' using errcode='42501';end if;
 perform private.assert_account_operation_target(target);
 select * into strict op from private.account_access_operations where request_id=p_request for update;
 if op.actor_id<>auth.uid() or op.phase is distinct from p_expected_phase then raise exception 'Operation changed' using errcode='40001';end if;
 next_allowed:=case
 when op.action='suspend' and op.phase='begin' then 'gate_closed'
 when op.action='suspend' and op.phase='gate_closed' then 'auth_banned'
 when op.action='suspend' and op.phase='auth_banned' then 'sessions_revoked'
 when op.action='suspend' and op.phase='sessions_revoked' then 'complete'
 when op.action='restore' and op.phase='begin' then 'sessions_revoked'
 when op.action='restore' and op.phase='sessions_revoked' then 'auth_unbanned'
 when op.action='restore' and op.phase='auth_unbanned' then 'complete'
 end;
 if next_allowed is null or p_next_phase is distinct from next_allowed then raise exception 'Invalid operation transition' using errcode='22023';end if;
 if op.action='suspend' and next_allowed='gate_closed' then
  perform private.change_account_access_state(op.request_id,target,op.expected_revision,true,op.reason);
 elsif op.action='restore' and next_allowed='complete' then
  perform private.change_account_access_state(op.request_id,target,op.expected_revision,false,op.reason);
 else
  if not exists(select 1 from private.account_access_state where user_id=target and suspended and revision=op.expected_revision+case when op.action='suspend' then 1 else 0 end)
  then raise exception 'Application gate changed' using errcode='40001';end if;
 end if;
 update private.account_access_operations set phase=next_allowed,updated_at=clock_timestamp()
 where request_id=p_request returning * into op;
 return op;
end $$;
revoke all on function private.advance_account_access_operation(uuid,text,text) from public, anon, authenticated, service_role;
-- No public wrapper, deployment, or provider mutation authorized by this proposal.

rollback;
