-- PkaaJobs V1.0 — account access enforcement proposal (NOT a deployable migration).
-- Review in an isolated Supabase environment first. Intentionally rolls back.
-- This is only the RLS/session gate. It does not suspend Auth accounts, protect
-- private SECURITY DEFINER entrypoints or supply administrator mutations.
begin;
create table private.account_access_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  suspended boolean not null default false,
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
rollback;
