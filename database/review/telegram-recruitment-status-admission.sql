-- REVIEW ONLY. Requires telegram-persistence, notification consent timing and Foundation application audit schema.
-- No grants, trigger, scheduler, backfill or hosted activation.
-- Only a trusted internal producer may eventually call this path.
create table private.telegram_status_admissions (
 event_id uuid primary key,
 delivery_authorized boolean not null default false,
 admitted_at timestamptz not null default statement_timestamp()
);
alter table private.telegram_status_admissions enable row level security;
alter table private.telegram_status_admissions force row level security;
revoke all on private.telegram_status_admissions from public,anon,authenticated,service_role;
-- Independent replay evidence survives unlink; retention requires privacy review.
create function private.telegram_admit_recruitment_status(p_event_id uuid)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare recipient uuid; source_time timestamptz; accepted boolean;
begin
 if p_event_id is null then return false;end if;
 select a.applicant_id,h.created_at into recipient,source_time
 from public.application_status_history h
 join public.applications a on a.id=h.application_id
 join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
 join public.companies c on c.id=j.company_id and c.owner_id=h.changed_by and c.owner_id=j.created_by
 join auth.users source_actor on source_actor.id=h.changed_by
 where h.id=p_event_id and h.changed_by<>a.applicant_id
 and not source_actor.is_anonymous and (source_actor.banned_until is null or source_actor.banned_until<=clock_timestamp())
 and not exists(select 1 from private.account_access_state gate where gate.user_id=h.changed_by and gate.suspended)
 and h.old_status is distinct from h.new_status
 and h.new_status in ('reviewing','shortlisted','interview','hired','rejected')
 and a.status::text=h.new_status
 and h.created_at between statement_timestamp()-interval '24 hours' and statement_timestamp()
 and (select count(*) from public.user_roles r where r.user_id=h.changed_by)=1
 and exists(select 1 from public.user_roles r where r.user_id=h.changed_by and r.role::text='employer');
 if not found then return false;end if;
 perform 1 from auth.users u where u.id=recipient and not u.is_anonymous
 and (u.banned_until is null or u.banned_until<=clock_timestamp()) for update;
 if not found then return false;end if;
 -- Check the reviewed account gate under the same recipient row lock.
 if exists(select 1 from private.account_access_state a where a.user_id=recipient and a.suspended) then return false;end if;
 if (select count(*) from public.user_roles r where r.user_id=recipient)<>1
 or not exists(select 1 from public.user_roles r where r.user_id=recipient and r.role::text='candidate') then return false;end if;
 perform 1 from private.telegram_account_links l join private.telegram_notification_preferences p on p.user_id=l.user_id
 where l.user_id=recipient and l.linked_at<=source_time and p.enabled
 and p.consent_since<=source_time for update of l,p;
 if not found then return false;end if;
 insert into private.telegram_status_admissions(event_id) values(p_event_id)
 on conflict(event_id) do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 -- A conflicting queue identity must abort the admission write as well.
 insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at)
 values(p_event_id,'user',recipient,'recruitment_status',source_time);
 return true;
end;
$fn$;
revoke all on function private.telegram_admit_recruitment_status(uuid) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai;
-- Source audit writer provenance, current account-access gate,
-- dedicated executor RLS and concurrent source transitions remain release gates.
-- No polling or backfill. This proposal is not a production event producer.
