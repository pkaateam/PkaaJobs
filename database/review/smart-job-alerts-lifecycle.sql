-- CAN-R07-C05 REVIEW ONLY: strict lifecycle overlay, never a hosted migration.
-- Apply after the Smart Job Alerts review table and the reviewed account gate.
-- No new function, credential, role grant, session mutation or bypass.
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
-- Restrictive: cannot widen the existing owner + candidate-role policies.
-- The reviewed predicate validates the live session owner, provider ban,
-- explicit session expiry, suspension and restoration cutoff on each request.
create policy candidate_alert_active_session on public.candidate_job_alerts
as restrictive for all to authenticated
using (
 (select auth.jwt()->>'role') = 'authenticated'
 and (select auth.jwt()->>'is_anonymous') = 'false'
 and (select private.account_access_allowed())
)
with check (
 (select auth.jwt()->>'role') = 'authenticated'
 and (select auth.jwt()->>'is_anonymous') = 'false'
 and (select private.account_access_allowed())
);
commit;
