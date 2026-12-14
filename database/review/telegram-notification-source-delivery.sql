-- Review only. Install after source admissions and one-use delivery authorization.
-- No transport, caller grants, scheduler or backfill. Keep the one-use mark
-- with admission evidence so unlink or receipt removal cannot reset it.
create function private.telegram_check_notice_source()
returns trigger language plpgsql security definer set search_path=''
as $fn$
declare notice private.telegram_notification_queue%rowtype;
begin
 if tg_op='INSERT' and (new.authorized_at is not null or new.outcome<>'claimed') then return null; end if;
 select * into notice from private.telegram_notification_queue
 where bot_role='user' and event_id=new.event_id for share;
 if not found then return null; end if;
 -- Hold the source and ownership rows until the reservation or authorization
 -- commits. A missing source suppresses the write (no RETURNING row).
 if notice.kind='recruitment_submission' then
  perform 1 from private.telegram_submission_admissions m
  join public.application_documents d on d.id=m.event_id and d.application_id=m.application_id
  join public.applications a on a.id=m.application_id and a.applicant_id=d.owner_id
  join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
  join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
  where m.event_id=new.event_id and not m.delivery_authorized
   and d.created_at=notice.created_at and c.owner_id=notice.user_id
   and a.applicant_id<>c.owner_id and a.status='submitted'
   and c.verification_status='verified' and j.status='approved'
   and (j.expires_at is null or j.expires_at>pg_catalog.clock_timestamp())
   and d.storage_path=a.applicant_id::text||'/'||a.id::text||'/cv.pdf'
   and d.content_type='application/pdf'
  for share of d,a,j,c;
  if not found then return null; end if;
  if tg_op='UPDATE' then
   update private.telegram_submission_admissions set delivery_authorized=true
    where event_id=new.event_id and not delivery_authorized;
   if not found then return null; end if;
  end if;
 elsif notice.kind='candidate_submission' then
  perform 1 from private.telegram_candidate_submission_admissions m
  join public.application_documents d on d.id=m.document_id and d.application_id=m.application_id
  join public.applications a on a.id=m.application_id and a.applicant_id=d.owner_id
  join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
  join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
  where m.event_id=new.event_id and not m.delivery_authorized
   and d.created_at=notice.created_at and a.applicant_id=notice.user_id
   and exists(select 1 from auth.users u where u.id=c.owner_id and not u.is_anonymous
    and (u.banned_until is null or u.banned_until<=pg_catalog.clock_timestamp()))
   and not exists(select 1 from private.account_access_state gate where gate.user_id=c.owner_id and gate.suspended)
   and (select count(*) from public.user_roles r where r.user_id=c.owner_id)=1
   and exists(select 1 from public.user_roles r where r.user_id=c.owner_id and r.role::text='employer')
   and a.applicant_id<>c.owner_id and a.status='submitted'
   and c.verification_status='verified' and j.status='approved'
   and (j.expires_at is null or j.expires_at>pg_catalog.clock_timestamp())
   and d.storage_path=a.applicant_id::text||'/'||a.id::text||'/cv.pdf'
   and d.content_type='application/pdf'
  for share of d,a,j,c;
  if not found then return null; end if;
  if tg_op='UPDATE' then
   update private.telegram_candidate_submission_admissions set delivery_authorized=true
    where event_id=new.event_id and not delivery_authorized;
   if not found then return null; end if;
  end if;
 elsif notice.kind='recruitment_status' then
  perform 1 from private.telegram_status_admissions m
  join public.application_status_history h on h.id=m.event_id
  join public.applications a on a.id=h.application_id
  join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
  join public.companies c on c.id=j.company_id and c.owner_id=j.created_by and c.owner_id=h.changed_by
  where m.event_id=new.event_id and not m.delivery_authorized
   and h.created_at=notice.created_at and a.applicant_id=notice.user_id
   and h.changed_by<>a.applicant_id and h.old_status is distinct from h.new_status
   and h.new_status in ('reviewing','shortlisted','interview','hired','rejected')
   and a.status::text=h.new_status
  for share of h,a,j,c;
  if not found then return null; end if;
  if tg_op='UPDATE' then
   update private.telegram_status_admissions set delivery_authorized=true
    where event_id=new.event_id and not delivery_authorized;
   if not found then return null; end if;
  end if;
 elsif notice.kind in ('vacancy_review','vacancy_expiry') then
  perform 1 from private.telegram_vacancy_admissions m
  join public.job_review_events e on e.id=m.event_id
  join public.jobs j on j.id=e.job_id
  join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
  join public.audit_evidence_register ev on ev.source='vacancy' and ev.event_id=e.id
   and ev.action=e.action and ev.event_at=e.created_at
  where m.event_id=new.event_id and not m.delivery_authorized
   and e.created_at=notice.created_at and c.owner_id=notice.user_id
   and j.status::text=e.action and (
    (notice.kind='vacancy_review' and e.action in ('approved','rejected') and e.reviewer_id<>j.created_by)
    or (notice.kind='vacancy_expiry' and e.action='expired' and e.reviewer_id is null and j.expires_at<=e.created_at))
  for share of e,j,c,ev;
  if not found then return null; end if;
  if tg_op='UPDATE' then
   update private.telegram_vacancy_admissions set delivery_authorized=true
    where event_id=new.event_id and not delivery_authorized;
   if not found then return null; end if;
  end if;
 else
  return null;
 end if;
 return new;
end;
$fn$;
revoke all on function private.telegram_check_notice_source() from public,anon,authenticated,service_role;
create trigger telegram_source_claim before insert on private.telegram_delivery_receipts
 for each row when (new.bot_role='user') execute function private.telegram_check_notice_source();
create trigger telegram_source_authorization before update of authorized_at on private.telegram_delivery_receipts
 for each row when (new.bot_role='user' and old.authorized_at is null and new.authorized_at is not null)
 execute function private.telegram_check_notice_source();
