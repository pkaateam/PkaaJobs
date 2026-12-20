-- CAN-R07-C08-C03-B02-A01 REVIEW ONLY. No hosted migration or delivery.
begin;
do $$ begin
 if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then
  raise exception 'Notification eligibility requires disposable fixture';
 end if;
 if to_regprocedure('private.candidate_alert_lock_active_session()') is null then
  raise exception 'Strict candidate gate required';
 end if;
end $$;
-- Separate explicit consent from legacy default-enabled inbox preference.
-- No backfill, no client grants, no public RPC. Absence is denial.
create table private.candidate_alert_notification_consent (
 user_id uuid primary key references auth.users(id) on delete cascade,
 granted boolean not null,
 locale text not null check (locale in ('en','km','zh'))
);
alter table private.candidate_alert_notification_consent enable row level security;
alter table private.candidate_alert_notification_consent force row level security;
revoke all on private.candidate_alert_notification_consent from public,anon,authenticated,service_role;
-- B01-B: opaque, single-use revision. Private storage, no public grant.
-- Missing preference or revision is denial. A fresh UUID prevents ABA after
-- opt-out, re-enable, deletion/recreation or a competing confirmation.
create table private.candidate_alert_consent_revision (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null
);
alter table private.candidate_alert_consent_revision enable row level security;
alter table private.candidate_alert_consent_revision force row level security;
revoke all on private.candidate_alert_consent_revision from public,anon,authenticated,service_role;

-- Trusted server only: get current confirmation revision before explicit
-- human confirmation. Lock order: active session, preference, revision, consent.
create function private.review_candidate_alert_consent_revision() returns uuid
language plpgsql volatile security invoker set search_path='' as $revision$
declare actor uuid:=auth.uid(); current_revision uuid;
begin
 if pg_catalog.current_setting('transaction_read_only')='on'
 or not coalesce(private.candidate_alert_lock_active_session(),false) then return null; end if;
 perform 1 from public.notification_preferences n where n.user_id=actor and n.in_app_enabled for update;
 if not found then return null; end if;
 if not coalesce(private.candidate_alert_lock_active_session(),false) then return null; end if;
 insert into private.candidate_alert_consent_revision(user_id,revision)
 values(actor,pg_catalog.gen_random_uuid()) on conflict(user_id) do nothing;
 select r.revision into current_revision from private.candidate_alert_consent_revision r where r.user_id=actor for update;
 return current_revision;
end $revision$;
revoke all on function private.review_candidate_alert_consent_revision() from public,anon,authenticated,service_role;

-- No client-supplied owner and no public RPC. Caller must independently
-- verify provider credential and bind the revision to explicit confirmation.
create function private.review_set_candidate_alert_consent(p_granted boolean,p_locale text,p_confirmed boolean,p_expected_revision uuid) returns boolean
language plpgsql volatile security invoker set search_path='' as $consent$
declare actor uuid:=auth.uid(); current_revision uuid;
begin
 if p_confirmed is distinct from true or p_granted is null or p_locale is null
 or p_locale not in ('en','km','zh') or p_expected_revision is null
 or pg_catalog.current_setting('transaction_read_only')='on'
 or not coalesce(private.candidate_alert_lock_active_session(),false) then return false; end if;
 perform 1 from public.notification_preferences n where n.user_id=actor and n.in_app_enabled for update;
 if not found then return false; end if;
 select r.revision into current_revision from private.candidate_alert_consent_revision r where r.user_id=actor for update;
 if not found or current_revision is distinct from p_expected_revision
 or not coalesce(private.candidate_alert_lock_active_session(),false) then return false; end if;
 insert into private.candidate_alert_notification_consent(user_id,granted,locale)
 values(actor,p_granted,p_locale)
 on conflict(user_id) do update set granted=excluded.granted,locale=excluded.locale;
 update private.candidate_alert_consent_revision set revision=pg_catalog.gen_random_uuid() where user_id=actor;
 return true;
end $consent$;
revoke all on function private.review_set_candidate_alert_consent(boolean,text,boolean,uuid) from public,anon,authenticated,service_role;

-- The preference mutation already holds its row lock. Invalidate revision
-- before clearing consent; never acquire account locks from this trigger.
create function private.review_clear_candidate_alert_consent() returns trigger
language plpgsql security definer set search_path='' as $clear$
begin
 if tg_op='DELETE' then
  delete from private.candidate_alert_consent_revision where user_id=old.user_id;
  delete from private.candidate_alert_notification_consent where user_id=old.user_id;
  return old;
 end if;
 delete from private.candidate_alert_consent_revision where user_id=new.user_id;
 if not new.in_app_enabled then
  delete from private.candidate_alert_notification_consent where user_id=new.user_id;
 end if;
 return new;
end $clear$;
revoke all on function private.review_clear_candidate_alert_consent() from public,anon,authenticated,service_role;
create trigger review_clear_candidate_alert_consent after update of in_app_enabled or delete on public.notification_preferences
for each row execute function private.review_clear_candidate_alert_consent();
-- Advisory only: no dispatch permission, no notification insertion, no data
-- returned except bounded locale/frequency. Exact matching uses literal
-- substring keyword/location and case-insensitive exact industry/experience.
-- Read-write transaction required to preserve the existing lifecycle locks.
create function private.review_candidate_alert_eligibility(p_alert uuid,p_job uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $eligibility$
declare actor uuid:=auth.uid(); result jsonb;
 denied constant jsonb:='{"status":"ineligible","deliveryAuthorized":false}'::jsonb;
begin
 if p_alert is null or p_job is null or pg_catalog.current_setting('transaction_read_only')='on'
 or not coalesce(private.candidate_alert_lock_active_session(),false) then return denied; end if;
 -- Explicit preference lock precedes consent row locks, including opt-out.
 perform 1 from public.notification_preferences n where n.user_id=actor and n.in_app_enabled for share;
 if not found then return denied; end if;
 select jsonb_build_object('status','eligible_for_review','kind','candidate_job_alert','locale',c.locale,'frequency',a.frequency,'deliveryAuthorized',false)
 into result
 from public.candidate_job_alerts a
 join public.notification_preferences n on n.user_id=a.user_id and n.in_app_enabled
 join private.candidate_alert_notification_consent c on c.user_id=a.user_id and c.granted
 join public.jobs j on j.id=p_job
 join public.companies co on co.id=j.company_id and co.owner_id=j.created_by and co.verification_status='verified'
 where a.user_id=actor and a.id=p_alert and not a.paused
 and j.status='approved' and j.published_at is not null and j.published_at<=clock_timestamp()
 and (j.expires_at is null or j.expires_at>clock_timestamp())
 and (a.keyword='' or strpos(lower(j.title),lower(a.keyword))>0)
 and (a.location='' or strpos(lower(j.location),lower(a.location))>0)
 and (a.industry='' or lower(j.industry)=lower(a.industry))
 and (a.experience='' or lower(j.experience)=lower(a.experience))
 for share of a,n,c,j,co;
 if result is null or not coalesce(private.candidate_alert_lock_active_session(),false) then return denied; end if;
 return result;
end $eligibility$;
revoke all on function private.review_candidate_alert_eligibility(uuid,uuid) from public,anon,authenticated,service_role;
commit;
