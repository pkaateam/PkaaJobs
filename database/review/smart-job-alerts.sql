-- CAN-R07-B04 REVIEW ONLY. Disposable fixture only; no hosted execution.
begin;
do $$ begin
 if current_database() <> 'pkaa_foundation_fixture' or current_user <> 'postgres' then
  raise exception 'Smart Job Alerts review requires disposable fixture';
 end if;
end $$;
create table public.candidate_job_alerts (
 user_id uuid not null references auth.users(id) on delete cascade,
 id uuid not null default gen_random_uuid(),
 keyword text not null default '',
 industry text not null default '',
 location text not null default '',
 experience text not null default '',
 frequency text not null default 'instant' check (frequency in ('instant','daily','weekly')),
 paused boolean not null default true,
 primary key(user_id,id),
 check (char_length(keyword)<=120 and keyword=btrim(keyword) and keyword !~ '[[:cntrl:]]'),
 check (char_length(industry)<=100 and industry=btrim(industry) and industry !~ '[[:cntrl:]]'),
 check (char_length(location)<=100 and location=btrim(location) and location !~ '[[:cntrl:]]'),
 check (char_length(experience)<=100 and experience=btrim(experience) and experience !~ '[[:cntrl:]]')
);
create unique index candidate_job_alerts_unique_filter on public.candidate_job_alerts
(user_id, lower(keyword), industry, lower(location), experience, frequency);
alter table public.candidate_job_alerts enable row level security;
alter table public.candidate_job_alerts force row level security;
revoke all on public.candidate_job_alerts from public,anon,authenticated,service_role;
grant select,insert,delete on public.candidate_job_alerts to authenticated;
grant update(keyword,industry,location,experience,frequency,paused) on public.candidate_job_alerts to authenticated;
create policy candidate_alert_select on public.candidate_job_alerts for select to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'candidate'));
create policy candidate_alert_insert on public.candidate_job_alerts for insert to authenticated with check (user_id = (select auth.uid()) and exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'candidate'));
create policy candidate_alert_update on public.candidate_job_alerts for update to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'candidate')) with check (user_id = (select auth.uid()) and exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'candidate'));
create policy candidate_alert_delete on public.candidate_job_alerts for delete to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'candidate'));
-- Preferences only; no dispatch, import, scheduler, triggers or external calls.
commit;
