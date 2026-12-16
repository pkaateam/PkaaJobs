-- CAN-R07-C08-C03-B03-A REVIEW ONLY: durable admission, not delivery.
-- No public RPC, new grants, scheduler, notification write or provider call.
begin;
do $reservation_guard$ begin
 if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then
  raise exception 'Candidate reservation requires disposable fixture';
 end if;
 if to_regprocedure('private.review_candidate_alert_eligibility(uuid,uuid)') is null
 or to_regclass('private.candidate_alert_consent_revision') is null then
  raise exception 'Candidate reservation prerequisites unavailable';
 end if;
end $reservation_guard$;
-- One admission per candidate/vacancy across all alerts and consent renewals.
-- No payload, contact, session, credential, revision or alert filter stored.
create table private.candidate_alert_review_reservations (
 user_id uuid not null references auth.users(id) on delete cascade,
 job_id uuid not null references public.jobs(id) on delete cascade,
 reserved_at timestamptz not null default clock_timestamp(),
 primary key(user_id,job_id)
);
-- B03-C: bound the work of vacancy deletion by the referencing key.
-- The existing primary key covers candidate deletion. Do not purge on opt-out,
-- alert removal, expiry or a reversible vacancy state: that would reopen
-- admission. No time-based retention period has been approved.
create index candidate_alert_review_reservations_job_idx
 on private.candidate_alert_review_reservations(job_id);
comment on table private.candidate_alert_review_reservations is
 'Review-only deduplication: parent deletion cascades; no scheduled or age-based purge authorized; retention governance pending.';
alter table private.candidate_alert_review_reservations enable row level security;
alter table private.candidate_alert_review_reservations force row level security;
revoke all on private.candidate_alert_review_reservations from public,anon,authenticated,service_role;
-- Trusted credential-bound server context only. Lock order: lifecycle,
-- preference, revision, existing eligibility locks, unique reservation.
create function private.review_reserve_candidate_alert(p_alert uuid,p_job uuid,p_expected_revision uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $reserve$
declare actor uuid:=auth.uid(); revision uuid; admitted integer;
 denied constant jsonb:='{"status":"not_reserved","deliveryAuthorized":false}'::jsonb;
begin
 if p_alert is null or p_job is null or p_expected_revision is null
 or pg_catalog.current_setting('transaction_read_only')='on'
 or not coalesce(private.candidate_alert_lock_active_session(),false) then return denied; end if;
 perform 1 from public.user_roles r where r.user_id=actor for share;
 if (select count(*) from public.user_roles r where r.user_id=actor)<>1 then return denied; end if;
 perform 1 from public.notification_preferences n where n.user_id=actor and n.in_app_enabled for share;
 if not found then return denied; end if;
 select r.revision into revision from private.candidate_alert_consent_revision r where r.user_id=actor for share;
 if not found or revision is distinct from p_expected_revision then return denied; end if;
 if (private.review_candidate_alert_eligibility(p_alert,p_job)->>'status') is distinct from 'eligible_for_review' then return denied; end if;
 insert into private.candidate_alert_review_reservations(user_id,job_id) values(actor,p_job)
 on conflict(user_id,job_id) do nothing;
 get diagnostics admitted = row_count;
 if admitted<>1 then return denied; end if;
 -- Unique-key waits may cross wall-clock expiry; recheck and undo only
 -- the newly inserted row, never a prior admission.
 if not coalesce(private.candidate_alert_lock_active_session(),false)
 or (private.review_candidate_alert_eligibility(p_alert,p_job)->>'status') is distinct from 'eligible_for_review' then
  delete from private.candidate_alert_review_reservations r where r.user_id=actor and r.job_id=p_job;
  return denied;
 end if;
 return '{"status":"reserved_for_review","deliveryAuthorized":false}'::jsonb;
end $reserve$;
revoke all on function private.review_reserve_candidate_alert(uuid,uuid,uuid) from public,anon,authenticated,service_role;
-- B03-G: inactive candidate-specific admission, separate from reservation.
-- Provisional review policy: ten admitted requests per 60-second window,
-- shared across sessions and alerts. One minimal counter per actor; no history.
create table private.candidate_alert_review_rate_limits (
 user_id uuid primary key references auth.users(id) on delete cascade,
 window_start timestamptz not null,
 request_count integer not null check(request_count between 1 and 10)
);
alter table private.candidate_alert_review_rate_limits enable row level security;
alter table private.candidate_alert_review_rate_limits force row level security;
revoke all on private.candidate_alert_review_rate_limits from public,anon,authenticated,service_role;
create function private.review_admit_candidate_alert() returns boolean
language plpgsql volatile security invoker set search_path='' as $admit$
declare actor uuid:=auth.uid(); stamp timestamptz; accepted boolean;
begin
 if actor is null or pg_catalog.current_setting('transaction_read_only')='on'
 or not coalesce(private.candidate_alert_lock_active_session(),false) then
  raise exception 'Candidate admission unavailable' using errcode='42501';
 end if;
 perform 1 from public.user_roles r where r.user_id=actor for share;
 if (select count(*) from public.user_roles r where r.user_id=actor)<>1 then
  raise exception 'Candidate admission unavailable' using errcode='42501';
 end if;
 stamp:=pg_catalog.clock_timestamp();
 insert into private.candidate_alert_review_rate_limits as old(user_id,window_start,request_count)
 values(actor,stamp,1)
 on conflict(user_id) do update set
 window_start=case when old.window_start+interval '60 seconds'<=excluded.window_start then excluded.window_start else old.window_start end,
 request_count=case when old.window_start+interval '60 seconds'<=excluded.window_start then 1 else old.request_count+1 end
 -- A concurrent insert or renewal can win with a later timestamp. Check
 -- for a future window against the clock after locking the conflicting row.
 where old.window_start<=pg_catalog.clock_timestamp() and
 (old.window_start+interval '60 seconds'<=excluded.window_start or old.request_count<10)
 returning true into accepted;
 if not coalesce(private.candidate_alert_lock_active_session(),false) then
  raise exception 'Candidate admission unavailable' using errcode='42501';
 end if;
 return coalesce(accepted,false);
end $admit$;
revoke all on function private.review_admit_candidate_alert() from public,anon,authenticated,service_role;
commit;
