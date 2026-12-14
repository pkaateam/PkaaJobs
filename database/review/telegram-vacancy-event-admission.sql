-- REVIEW ONLY. Requires Telegram persistence, notification consent timing and Foundation vacancy review audit and audit evidence register.
-- No runtime grants, trigger, polling, backfill or hosted activation.
create table private.telegram_vacancy_admissions (
 event_id uuid primary key,
 delivery_authorized boolean not null default false,
 admitted_at timestamptz not null default statement_timestamp()
);
alter table private.telegram_vacancy_admissions enable row level security;
alter table private.telegram_vacancy_admissions force row level security;
revoke all on private.telegram_vacancy_admissions from public,anon,authenticated,service_role;
create function private.telegram_admit_vacancy_event(p_event_id uuid)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare recipient uuid; source_time timestamptz; notice_kind text; accepted boolean;
begin
 if p_event_id is null then return false;end if;
 select j.created_by,e.created_at,case when e.action='expired' then 'vacancy_expiry' else 'vacancy_review' end
 into recipient,source_time,notice_kind
 from public.job_review_events e
 join public.jobs j on j.id=e.job_id
 join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
 where e.id=p_event_id
 -- Require the exact existing Foundation audit evidence, not just a mutable job state.
 and exists(select 1 from public.audit_evidence_register ev where ev.source='vacancy'
  and ev.event_id=e.id and ev.action=e.action and ev.event_at=e.created_at)
 and e.created_at between statement_timestamp()-interval '24 hours' and statement_timestamp()
 and (
  (e.action in ('approved','rejected') and j.status::text=e.action and e.reviewer_id<>j.created_by
   and (select count(*) from public.user_roles r where r.user_id=e.reviewer_id)=1
   and exists(select 1 from public.user_roles r where r.user_id=e.reviewer_id and r.role::text='admin')
   and not exists(select 1 from private.account_access_state gate where gate.user_id=e.reviewer_id and gate.suspended)
   and exists(select 1 from auth.users u where u.id=e.reviewer_id and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=clock_timestamp())))
  or (e.action='expired' and e.reviewer_id is null and j.status='expired'
      and j.expires_at is not null and j.expires_at<=e.created_at)
 );
 if not found then return false;end if;
 perform 1 from auth.users u where u.id=recipient and not u.is_anonymous
 and (u.banned_until is null or u.banned_until<=clock_timestamp()) for update;
 if not found then return false;end if;
 -- Check the reviewed account gate under the same recipient row lock.
 if exists(select 1 from private.account_access_state a where a.user_id=recipient and a.suspended) then return false;end if;
 if (select count(*) from public.user_roles r where r.user_id=recipient)<>1
 or not exists(select 1 from public.user_roles r where r.user_id=recipient and r.role::text='employer') then return false;end if;
 perform 1 from private.telegram_account_links l join private.telegram_notification_preferences p on p.user_id=l.user_id
 where l.user_id=recipient and l.linked_at<=source_time and p.enabled
 and p.consent_since<=source_time for update of l,p;
 if not found then return false;end if;
 insert into private.telegram_vacancy_admissions(event_id) values(p_event_id)
 on conflict do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at)
 values(p_event_id,'user',recipient,notice_kind,source_time);
 return true;
end;
$fn$;
revoke all on function private.telegram_admit_vacancy_event(uuid) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai;
-- The existing register corroborates source/action/time only; it is not signed
-- worker evidence. Null reviewer is not authenticated worker identity.
-- Verified source writer provenance, account-access gate,
-- restricted executor and privacy retention review remain release gates.
