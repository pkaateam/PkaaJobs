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
revoke all on private.account_access_state from public, anon, authenticated, service_role;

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
      and prior.action=(case when p_suspend then 'suspended' else 'restored' end)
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
 -- Verify observed provider state independently of the caller's phase claim.
 -- Read-only checks against Auth's managed tables; no direct Auth mutation.
 -- External calls still require a trusted adapter and race reconciliation.
 if op.action='suspend' and next_allowed in ('auth_banned','sessions_revoked','complete')
    and not exists(select 1 from auth.users where id=target and banned_until>clock_timestamp())
 then raise exception 'Auth ban not confirmed' using errcode='55000';end if;
 if next_allowed in ('sessions_revoked','auth_unbanned','complete') then
   if exists(select 1 from auth.sessions where user_id=target)
   then raise exception 'Auth session revocation not confirmed' using errcode='55000';end if;
 end if;
 if op.action='restore' and next_allowed in ('auth_unbanned','complete')
    and exists(select 1 from auth.users where id=target and banned_until>clock_timestamp())
 then raise exception 'Auth unban not confirmed' using errcode='55000';end if;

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


-- Privileged entrypoint coverage. Exact live-definition fingerprint checks prevent
-- accidentally overwriting a newer implementation. Review these definitions in an
-- isolated clone; this entire proposal rolls back and is not a migration.

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='change_ordinary_account_role' and pg_get_function_identity_arguments(p.oid)='p_target uuid, p_role text, p_expected_present boolean, p_grant boolean, p_reason text' and md5(pg_get_functiondef(p.oid))='08b5ea10bd4bc93c051307d5936aa218') then raise exception 'Existing definition changed: change_ordinary_account_role';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.change_ordinary_account_role(p_target uuid, p_role text, p_expected_present boolean, p_grant boolean, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); existing boolean; event_id uuid; reason_text text:=pg_catalog.btrim(p_reason);
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if actor is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if p_target is null or p_target=actor or p_role is null or p_role not in ('candidate','employer') or p_grant is null or p_expected_present is null or reason_text is null or char_length(reason_text) not between 1 and 2000 then raise exception 'Invalid role change' using errcode='22023';end if;
 perform 1 from auth.users where id=p_target for update;
 if not found then raise exception 'Target account unavailable' using errcode='22023';end if;
 if exists(select 1 from public.user_roles where user_id=p_target and role in ('admin','moderator')) then raise exception 'Privileged account protected' using errcode='42501';end if;
 if not exists(select 1 from public.user_roles where user_id=p_target and role in ('candidate','employer')) then raise exception 'Target ordinary account required' using errcode='22023';end if;
 select exists(select 1 from public.user_roles where user_id=p_target and role=p_role) into existing;
 if existing is distinct from p_expected_present or existing=p_grant then raise exception 'Role state changed; refresh before retry' using errcode='40001';end if;
 if p_grant then
   insert into public.user_roles(user_id,role) values(p_target,p_role);
 else
   if not exists(select 1 from public.user_roles where user_id=p_target and role in ('candidate','employer') and role<>p_role) then raise exception 'Cannot remove last ordinary role' using errcode='22023';end if;
   if p_role='employer' and exists(select 1 from public.companies where owner_id=p_target) then raise exception 'Employer has company records; lifecycle review required' using errcode='22023';end if;
   if p_role='candidate' and exists(select 1 from public.applications where applicant_id=p_target) then raise exception 'Candidate has application records; lifecycle review required' using errcode='22023';end if;
   delete from public.user_roles where user_id=p_target and role=p_role;
 end if;
 insert into public.account_role_events(target_user_id,actor_id,role,action,reason) values(p_target,actor,p_role,case when p_grant then 'granted' else 'revoked' end,reason_text) returning id into event_id;
 return event_id;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='create_security_incident_once' and pg_get_function_identity_arguments(p.oid)='p_request_id uuid, p_category text, p_severity text, p_title text, p_reason text' and md5(pg_get_functiondef(p.oid))='465e40ef43b8e8ef344a822c841e2ce0') then raise exception 'Existing definition changed: create_security_incident_once';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.create_security_incident_once(p_request_id uuid, p_category text, p_severity text, p_title text, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); memo text:=btrim(p_reason); normalized_title text:=btrim(p_title); existing public.security_incidents%rowtype;
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if actor is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if p_request_id is null or p_category is null or p_category not in ('authentication','authorization','audit_integrity','data_protection','availability','other') or p_severity is null or p_severity not in ('low','medium','high','critical') or normalized_title is null or char_length(normalized_title) not between 1 and 180 or memo is null or char_length(memo) not between 1 and 2000 then raise exception 'Invalid incident' using errcode='22023';end if;
 insert into public.security_incidents(id,category,severity,title,created_by) values(p_request_id,p_category,p_severity,normalized_title,actor) on conflict(id) do nothing;
 if found then
   insert into public.security_incident_events(incident_id,actor_id,action,reason) values(p_request_id,actor,'created',memo);
 else
   select * into existing from public.security_incidents where id=p_request_id;
   if not found or existing.created_by is distinct from actor or existing.category is distinct from p_category or existing.severity is distinct from p_severity or existing.title is distinct from normalized_title or not exists(select 1 from public.security_incident_events e where e.incident_id=p_request_id and e.actor_id=actor and e.action='created' and e.reason=memo) then raise exception 'Incident request conflict' using errcode='22023';end if;
 end if;
 return p_request_id;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='has_own_application_for_job' and pg_get_function_identity_arguments(p.oid)='p_job_id uuid' and md5(pg_get_functiondef(p.oid))='e1452168aee9b761dc0d8999cb2d3462') then raise exception 'Existing definition changed: has_own_application_for_job';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.has_own_application_for_job(p_job_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select (select private.account_access_allowed()) and auth.uid() is not null and exists(select 1 from public.applications a where a.job_id=p_job_id and a.applicant_id=auth.uid())
$function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='is_admin' and pg_get_function_identity_arguments(p.oid)='' and md5(pg_get_functiondef(p.oid))='c8318d440878a2e56250d570fed0313e') then raise exception 'Existing definition changed: is_admin';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (select private.account_access_allowed()) and exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role = 'admin'
  );
$function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='manage_security_incident' and pg_get_function_identity_arguments(p.oid)='p_id uuid, p_expected_status text, p_action text, p_category text, p_severity text, p_title text, p_reason text' and md5(pg_get_functiondef(p.oid))='c13abb7dce8288f88c956b73f82ac176') then raise exception 'Existing definition changed: manage_security_incident';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.manage_security_incident(p_id uuid, p_expected_status text, p_action text, p_category text, p_severity text, p_title text, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); incident public.security_incidents%rowtype; target_status text; memo text:=btrim(p_reason); iid uuid;
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if actor is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if memo is null or char_length(memo) not between 1 and 2000 or p_action is null then raise exception 'Invalid incident reason or action' using errcode='22023';end if;
 if p_action='created' then
   if p_id is not null or p_expected_status is not null or p_category is null or p_category not in ('authentication','authorization','audit_integrity','data_protection','availability','other') or p_severity is null or p_severity not in ('low','medium','high','critical') or p_title is null or char_length(btrim(p_title)) not between 1 and 180 then raise exception 'Invalid incident' using errcode='22023';end if;
   insert into public.security_incidents(category,severity,title,created_by) values(p_category,p_severity,btrim(p_title),actor) returning id into iid;
 else
   if p_id is null or p_expected_status is null or p_category is not null or p_severity is not null or p_title is not null then raise exception 'Invalid incident transition' using errcode='22023';end if;
   select * into incident from public.security_incidents where id=p_id for update;
   if not found or incident.status is distinct from p_expected_status then raise exception 'Incident state changed; refresh' using errcode='40001';end if;
   target_status:=case when p_action='investigating' and incident.status='open' then 'investigating' when p_action='resolved' and incident.status in ('open','investigating') then 'resolved' when p_action='reopened' and incident.status='resolved' then 'open' else null end;
   if target_status is null then raise exception 'Invalid incident transition' using errcode='22023';end if;
   update public.security_incidents set status=target_status,updated_at=statement_timestamp() where id=p_id; iid:=p_id;
 end if;
 insert into public.security_incident_events(incident_id,actor_id,action,reason) values(iid,actor,p_action,memo);
 return iid;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='owns_company' and pg_get_function_identity_arguments(p.oid)='company_uuid uuid' and md5(pg_get_functiondef(p.oid))='e08408c72a9ad6fa08c2ea8a1e671d15') then raise exception 'Existing definition changed: owns_company';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.owns_company(company_uuid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select (select private.account_access_allowed()) and exists(select 1 from public.companies c where c.id=company_uuid and c.owner_id=(select auth.uid())); $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='renew_expired_vacancy_atomic' and pg_get_function_identity_arguments(p.oid)='p_job_id uuid, p_expected_updated_at timestamp with time zone, p_new_expires_at timestamp with time zone' and md5(pg_get_functiondef(p.oid))='cc775adafb4b45f2ac724ff36ff38982') then raise exception 'Existing definition changed: renew_expired_vacancy_atomic';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.renew_expired_vacancy_atomic(p_job_id uuid, p_expected_updated_at timestamp with time zone, p_new_expires_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_job public.jobs%rowtype; v_company uuid;
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if auth.uid() is null or not exists(select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='employer') then raise exception 'Employer required' using errcode='42501';end if;
 if p_new_expires_at is null or not pg_catalog.isfinite(p_new_expires_at) or p_new_expires_at<=now() or p_new_expires_at>now()+interval '366 days' then raise exception 'New closing date must be within the next 366 days';end if;
 select company_id into v_company from public.jobs where id=p_job_id and created_by=auth.uid() and status in ('closed','expired','approved') and expires_at<=now();
 if not found then raise exception 'Expired vacancy unavailable';end if;
 perform 1 from public.companies where id=v_company and owner_id=auth.uid() and verification_status='verified' for share;
 if not found then raise exception 'Verified company required';end if;
 select * into v_job from public.jobs where id=p_job_id and created_by=auth.uid() and company_id=v_company and status in ('closed','expired','approved') and expires_at<=now() and updated_at=p_expected_updated_at for update;
 if not found then raise exception 'Expired vacancy changed or unavailable';end if;
 if length(trim(v_job.title)) not between 1 and 180 or length(trim(v_job.description)) not between 1 and 16000 then raise exception 'Invalid vacancy content';end if;
 update public.jobs set status='pending',expires_at=p_new_expires_at where id=p_job_id;
 insert into public.job_review_events(job_id,reviewer_id,action,notes) values(p_job_id,auth.uid(),'reopened','Employer renewed expired vacancy for fresh administrator review; previous closing date: '||v_job.expires_at::text||'; new closing date: '||p_new_expires_at::text);
 return p_job_id;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='resubmit_closed_vacancy_atomic' and pg_get_function_identity_arguments(p.oid)='p_job_id uuid, p_expected_updated_at timestamp with time zone' and md5(pg_get_functiondef(p.oid))='7a8d5219882663a1d99c8128844b88a9') then raise exception 'Existing definition changed: resubmit_closed_vacancy_atomic';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.resubmit_closed_vacancy_atomic(p_job_id uuid, p_expected_updated_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_job public.jobs%rowtype; v_company uuid;
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if auth.uid() is null or not exists(select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='employer') then raise exception 'Employer required' using errcode='42501';end if;
 select company_id into v_company from public.jobs where id=p_job_id and created_by=auth.uid() and status='closed';
 if not found then raise exception 'Closed vacancy unavailable';end if;
 perform 1 from public.companies where id=v_company and owner_id=auth.uid() and verification_status='verified' for share;
 if not found then raise exception 'Verified company required';end if;
 select * into v_job from public.jobs where id=p_job_id and created_by=auth.uid() and company_id=v_company and status='closed' and updated_at=p_expected_updated_at for update;
 if not found then raise exception 'Closed vacancy changed or unavailable';end if;
 if v_job.expires_at is not null and v_job.expires_at<=now() then raise exception 'Vacancy has expired';end if;
 if length(trim(v_job.title)) not between 1 and 180 or length(trim(v_job.description)) not between 1 and 16000 then raise exception 'Invalid vacancy content';end if;
 update public.jobs set status='pending' where id=p_job_id and status='closed';
 if not found then raise exception 'Resubmission failed';end if;
 insert into public.job_review_events(job_id,reviewer_id,action,notes) values(p_job_id,auth.uid(),'reopened','Employer resubmitted closed vacancy for fresh administrator review');
 return p_job_id;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='review_employer_verification_atomic' and pg_get_function_identity_arguments(p.oid)='p_request_id uuid, p_decision text, p_notes text' and md5(pg_get_functiondef(p.oid))='4a949951385e1582b43ddc831dd0050a') then raise exception 'Existing definition changed: review_employer_verification_atomic';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.review_employer_verification_atomic(p_request_id uuid, p_decision text, p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_request public.employer_verifications%rowtype; v_previous_status text; v_count integer;
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if p_request_id is null or p_decision is null or p_decision not in ('approved','rejected') or length(coalesce(p_notes,''))>2000 then raise exception 'Invalid review';end if;
 if p_decision='rejected' and length(trim(coalesce(p_notes,'')))=0 then raise exception 'Rejection reason required';end if;
 select * into v_request from public.employer_verifications where id=p_request_id and status='pending' for update;
 if not found then raise exception 'Pending request not found';end if;
 if v_request.employer_id=auth.uid() then raise exception 'Self-review not allowed' using errcode='42501';end if;
 select c.verification_status into v_previous_status from public.companies c where c.id=v_request.company_id and c.owner_id=v_request.employer_id for update;
 if not found then raise exception 'Company ownership changed';end if;
 if p_decision='approved' then
   if v_request.document_path is distinct from (v_request.employer_id::text||'/'||v_request.company_id::text||'/'||p_request_id::text||'.pdf') then raise exception 'Verification document missing';end if;
   perform 1 from storage.objects o where o.bucket_id='employer-verification' and o.name=v_request.document_path and lower(o.metadata->>'mimetype')='application/pdf' for share;
   if not found then raise exception 'Verification document missing or invalid MIME';end if;
 end if;
 update public.employer_verifications set status=p_decision,reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now(),notes=nullif(trim(p_notes),'') where id=p_request_id and status='pending';
 if not found then raise exception 'Request already reviewed';end if;
 update public.companies set verification_status=case p_decision when 'approved' then 'verified' else 'rejected' end,updated_at=now() where id=v_request.company_id and owner_id=v_request.employer_id;
 if not found then raise exception 'Company update failed';end if;
 if p_decision='rejected' then
   with closed as (update public.jobs set status='closed' where company_id=v_request.company_id and status='approved' returning id)
   insert into public.job_review_events(job_id,reviewer_id,action,notes) select id,auth.uid(),'closed','Company re-verification rejected: '||trim(p_notes) from closed;
   get diagnostics v_count=row_count;
   if v_previous_status='verified' then
     insert into public.company_verification_events(company_id,reviewer_id,action,reason,closed_vacancies) values(v_request.company_id,auth.uid(),'revoked',trim(p_notes),v_count);
   end if;
 end if;
 return p_request_id;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='review_pending_vacancy_atomic' and pg_get_function_identity_arguments(p.oid)='p_job_id uuid, p_expected_updated_at timestamp with time zone, p_decision text, p_notes text' and md5(pg_get_functiondef(p.oid))='c2965f5922ef65ebbab5b2d8a7a0504d') then raise exception 'Existing definition changed: review_pending_vacancy_atomic';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.review_pending_vacancy_atomic(p_job_id uuid, p_expected_updated_at timestamp with time zone, p_decision text, p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_job public.jobs%rowtype;
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if p_job_id is null or p_expected_updated_at is null or p_decision is null or p_decision not in ('approved','rejected') or length(coalesce(p_notes,''))>2000 then raise exception 'Invalid vacancy review';end if;
 if p_decision='rejected' and length(trim(coalesce(p_notes,'')))=0 then raise exception 'Rejection reason required';end if;
 select * into v_job from public.jobs where id=p_job_id and status='pending' and updated_at=p_expected_updated_at for update;
 if not found then raise exception 'Pending vacancy changed or unavailable';end if;
 if v_job.created_by=auth.uid() then raise exception 'Self-review not allowed' using errcode='42501';end if;
 if p_decision='approved' then
  if v_job.expires_at is not null and v_job.expires_at<=now() then raise exception 'Vacancy has expired';end if;
  perform 1 from public.companies c where c.id=v_job.company_id and c.owner_id=v_job.created_by and c.verification_status='verified' for share;
  if not found then raise exception 'Verified company required';end if;
  if length(trim(v_job.title)) not between 1 and 180 or length(trim(v_job.description)) not between 1 and 16000 then raise exception 'Invalid vacancy content';end if;
 end if;
 update public.jobs set status=p_decision where id=p_job_id and status='pending';
 if not found then raise exception 'Vacancy review failed';end if;
 insert into public.job_review_events(job_id,reviewer_id,action,notes) values(p_job_id,auth.uid(),p_decision,nullif(trim(p_notes),''));
 return p_job_id;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='revoke_company_verification_atomic' and pg_get_function_identity_arguments(p.oid)='p_company_id uuid, p_expected_name text, p_reason text' and md5(pg_get_functiondef(p.oid))='3b96b2ae5b3da1d416c35b27f3f60941') then raise exception 'Existing definition changed: revoke_company_verification_atomic';end if;
end $guard$;
CREATE OR REPLACE FUNCTION private.revoke_company_verification_atomic(p_company_id uuid, p_expected_name text, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_company public.companies%rowtype; v_count integer;
begin
 if not private.account_access_allowed() then raise exception 'Active account session required' using errcode='42501';end if;
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if p_company_id is null or p_expected_name is null or length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'Revocation reason required';end if;
 select * into v_company from public.companies where id=p_company_id and verification_status='verified' and name=p_expected_name for update;
 if not found then raise exception 'Verified company changed or unavailable';end if;
 if v_company.owner_id=auth.uid() then raise exception 'Self-review not allowed' using errcode='42501';end if;
 if exists(select 1 from public.employer_verifications where company_id=p_company_id and status='pending') then raise exception 'Resolve pending verification request first';end if;
 update public.companies set verification_status='unverified',updated_at=now() where id=p_company_id;
 with closed as (
   update public.jobs set status='closed' where company_id=p_company_id and status='approved' returning id
 ) insert into public.job_review_events(job_id,reviewer_id,action,notes)
 select id,auth.uid(),'closed','Company verification revoked: '||trim(p_reason) from closed;
 get diagnostics v_count=row_count;
 insert into public.company_verification_events(company_id,reviewer_id,action,reason,closed_vacancies)
 values(p_company_id,auth.uid(),'revoked',trim(p_reason),v_count);
 return p_company_id;
end $function$;

rollback;
