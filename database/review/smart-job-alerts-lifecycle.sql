-- CAN-R07-C05 REVIEW ONLY: strict lifecycle overlay, never a hosted migration.
-- Apply after the Smart Job Alerts review table and the reviewed account gate.
-- No hosted migration, credential, new role, session mutation or bypass.
begin;
do $alert_lifecycle$ begin
 if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then
  raise exception 'Smart Job Alerts lifecycle requires disposable fixture';
 end if;
 if to_regclass('public.candidate_job_alerts') is null
 or to_regclass('private.account_access_state') is null
 or to_regclass('auth.sessions') is null
 or to_regprocedure('private.account_access_allowed()') is null then
  raise exception 'Alert account lifecycle prerequisite unavailable';
 end if;
end $alert_lifecycle$;
-- Narrow private self-only predicate. The reviewed account transition and
-- role-change routines lock auth.users before changing authority. Hold a
-- shared actor lock, then role, session and any existing access-state row
-- until transaction end. Re-evaluate authority after waiting; the VOLATILE
-- wrapper obtains fresh READ COMMITTED snapshots, unlike a STABLE predicate.
-- Reject stronger snapshot isolation rather than authorize stale claims.
create function private.candidate_alert_lock_active_session() returns boolean
language plpgsql volatile security definer set search_path='' as $alert_lock$
declare actor uuid:=auth.uid(); session_text text:=auth.jwt()->>'session_id';
begin
 if pg_catalog.current_setting('transaction_isolation') <> 'read committed'
 or actor is null or session_text is null
 or session_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 or (auth.jwt()->>'role') is distinct from 'authenticated'
 or (auth.jwt()->>'is_anonymous') is distinct from 'false'
 then return false; end if;
 -- Do not acquire locks for a session already known to be unauthorized.
 if not coalesce(private.account_access_allowed(),false) then return false; end if;
 -- PostgREST GET/HEAD run in database-enforced read-only transactions.
 -- PostgreSQL prohibits row locks there. Preserve the strict C05 snapshot
 -- gate plus candidate role; no mutation is possible in this access mode.
 -- All read-write requests retain the locks and post-wait revalidation.
 if pg_catalog.current_setting('transaction_read_only') = 'on' then
  return exists(select 1 from public.user_roles r where r.user_id=actor and r.role='candidate')
    and coalesce(private.account_access_allowed(),false);
 end if;
 perform 1 from auth.users u where u.id=actor and not u.is_anonymous for share;
 if not found then return false; end if;
 perform 1 from public.user_roles r where r.user_id=actor and r.role='candidate' for share;
 if not found then return false; end if;
 perform 1 from auth.sessions s where s.id=session_text::uuid and s.user_id=actor for share;
 if not found then return false; end if;
 perform 1 from private.account_access_state a where a.user_id=actor for share;
 return coalesce(private.account_access_allowed(),false);
end $alert_lock$;
revoke all on function private.candidate_alert_lock_active_session() from public,anon,authenticated,service_role;
grant execute on function private.candidate_alert_lock_active_session() to authenticated;
-- Restrictive: cannot widen the existing owner + candidate-role policies.
-- The reviewed predicate validates the live session owner, provider ban,
-- explicit session expiry, suspension and restoration cutoff on each request.
create policy candidate_alert_active_session on public.candidate_job_alerts
as restrictive for all to authenticated
using (
 (select auth.jwt()->>'role') = 'authenticated'
 and (select auth.jwt()->>'is_anonymous') = 'false'
 and (select private.candidate_alert_lock_active_session())
)
with check (
 (select auth.jwt()->>'role') = 'authenticated'
 and (select auth.jwt()->>'is_anonymous') = 'false'
 and (select private.candidate_alert_lock_active_session())
);
commit;
