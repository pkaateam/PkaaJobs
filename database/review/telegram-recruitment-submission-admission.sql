-- REVIEW ONLY. Requires telegram-persistence, notification consent timing and Foundation application documents.
-- No trigger, runtime grant, backfill or hosted activation.
-- Admit employer-facing submission notices from validated document association only.
-- Candidate acknowledgment is independently admitted below.
create table private.telegram_submission_admissions (
 application_id uuid primary key,
 event_id uuid not null unique,
 delivery_authorized boolean not null default false,
 admitted_at timestamptz not null default statement_timestamp()
);
alter table private.telegram_submission_admissions enable row level security;
alter table private.telegram_submission_admissions force row level security;
revoke all on private.telegram_submission_admissions from public,anon,authenticated,service_role;
create function private.telegram_admit_recruitment_submission(p_document_id uuid)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare recipient uuid; source_application uuid; source_time timestamptz; accepted boolean;
begin
 if p_document_id is null then return false;end if;
 select c.owner_id,a.id,d.created_at into recipient,source_application,source_time
 from public.application_documents d
 join public.applications a on a.id=d.application_id and a.applicant_id=d.owner_id
 join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
 join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
 join auth.users applicant on applicant.id=a.applicant_id
 where d.id=p_document_id and a.status='submitted'
 and d.storage_path=a.applicant_id::text||'/'||a.id::text||'/cv.pdf' and d.content_type='application/pdf'
 and j.status='approved' and (j.expires_at is null or j.expires_at>statement_timestamp())
 and c.verification_status='verified' and c.owner_id<>a.applicant_id
 and not applicant.is_anonymous and (applicant.banned_until is null or applicant.banned_until<=clock_timestamp())
 and not exists(select 1 from private.account_access_state gate where gate.user_id=a.applicant_id and gate.suspended)
 and (select count(*) from public.user_roles r where r.user_id=a.applicant_id)=1
 and exists(select 1 from public.user_roles r where r.user_id=a.applicant_id and r.role::text='candidate')
 and d.created_at between statement_timestamp()-interval '24 hours' and statement_timestamp();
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
 insert into private.telegram_submission_admissions(application_id,event_id) values(source_application,p_document_id)
 on conflict do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 -- A conflicting queue identity must abort the admission write as well.
 insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at)
 values(p_document_id,'user',recipient,'recruitment_submission',source_time);
 return true;
end;
$fn$;
revoke all on function private.telegram_admit_recruitment_submission(uuid) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai;
-- Retain only opaque source identifiers; privacy retention review required.
-- Validated storage association is not proof of actual file content.
-- Source writer provenance, current account-access gate, consent timing,
-- concurrent source transitions and dedicated executor RLS remain release gates.

-- Candidate acknowledgment is independently admitted, never inferred from an
-- employer's opt-in. Its queue ID is distinct from the employer's document ID.
create table private.telegram_candidate_submission_admissions (
 document_id uuid not null unique,
 delivery_authorized boolean not null default false,
 application_id uuid primary key,
 event_id uuid not null unique,
 admitted_at timestamptz not null default statement_timestamp()
);
alter table private.telegram_candidate_submission_admissions enable row level security;
alter table private.telegram_candidate_submission_admissions force row level security;
revoke all on private.telegram_candidate_submission_admissions from public,anon,authenticated,service_role;
create function private.telegram_admit_candidate_submission(p_document_id uuid)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare recipient uuid; source_application uuid; source_time timestamptz; queue_event uuid:=pg_catalog.gen_random_uuid(); accepted boolean;
begin
 if p_document_id is null then return false;end if;
 select a.applicant_id,a.id,d.created_at into recipient,source_application,source_time
 from public.application_documents d
 join public.applications a on a.id=d.application_id and a.applicant_id=d.owner_id
 join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
 join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
 where d.id=p_document_id and a.status='submitted'
 and d.storage_path=a.applicant_id::text||'/'||a.id::text||'/cv.pdf' and d.content_type='application/pdf'
 and j.status='approved' and (j.expires_at is null or j.expires_at>statement_timestamp())
 and c.verification_status='verified' and c.owner_id<>a.applicant_id
 and exists(select 1 from auth.users source_employer where source_employer.id=c.owner_id and not source_employer.is_anonymous and (source_employer.banned_until is null or source_employer.banned_until<=clock_timestamp()))
 and not exists(select 1 from private.account_access_state gate where gate.user_id=c.owner_id and gate.suspended)
 and (select count(*) from public.user_roles r where r.user_id=c.owner_id)=1
 and exists(select 1 from public.user_roles r where r.user_id=c.owner_id and r.role::text='employer')
 and d.created_at between statement_timestamp()-interval '24 hours' and statement_timestamp();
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
 insert into private.telegram_candidate_submission_admissions(application_id,document_id,event_id) values(source_application,p_document_id,queue_event)
 on conflict do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 -- A collision aborts both writes rather than recording a false admission.
 insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at)
 values(queue_event,'user',recipient,'candidate_submission',source_time);
 return true;
end;
$fn$;
revoke all on function private.telegram_admit_candidate_submission(uuid) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai;
-- Candidate and employer admissions retain independent application-level replay
-- evidence. Retention/erasure, authenticated source writer provenance, consent
-- timing, account access and restricted execution are still release gates.
