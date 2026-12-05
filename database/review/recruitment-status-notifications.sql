-- REVIEW ONLY: do not apply to hosted Foundation before local provider acceptance,
-- security review, backup and release approval. Run inside an explicit transaction.
-- Existing application transition guards and audit triggers remain unchanged.
-- No backfill, email, push, new grants or external requests.
create function private.notify_candidate_recruitment_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
 actor uuid := auth.uid();
 vacancy_title text;
 status_label text;
begin
 if tg_op <> 'UPDATE' or tg_table_schema <> 'public' or tg_table_name <> 'applications' then
   raise exception 'Unexpected recruitment notification trigger context';
 end if;
 if old.status is not distinct from new.status or actor is null then return new; end if;
 status_label := case new.status
   when 'reviewing' then 'Under review'
   when 'shortlisted' then 'Shortlisted'
   when 'interview' then 'Interview'
   when 'hired' then 'Hired'
   when 'rejected' then 'Not selected'
   else null end;
 if status_label is null or new.applicant_id = actor then return new; end if;
 -- Only an authorized employer's actual status transition can create a notice.
 select j.title into vacancy_title
 from public.jobs j join public.companies c on c.id=j.company_id
 where j.id=new.job_id and j.company_id=new.company_id
 and c.owner_id=actor
 and exists(select 1 from public.user_roles r where r.user_id=actor and r.role='employer');
 if not found then return new; end if;
 if not exists(select 1 from public.notification_preferences p
               where p.user_id=new.applicant_id and p.in_app_enabled) then return new; end if;
 insert into public.notifications(user_id,title,message,type)
 values(new.applicant_id,'Application status updated',
        pg_catalog.left(vacancy_title,180)||': '||status_label||'. View your application history for details.',
        'recruitment_status');
 return new;
end;
$function$;
revoke all on function private.notify_candidate_recruitment_status() from public, anon, authenticated, service_role;
create trigger applications_candidate_status_notification
after update of status on public.applications
for each row execute function private.notify_candidate_recruitment_status();
-- Rollback after review (if needed): drop trigger applications_candidate_status_notification on public.applications;
-- drop function private.notify_candidate_recruitment_status();

-- Submission notices are emitted only after the validated CV association is inserted.
-- The containing transaction rolls both notices back if application submission fails.
-- No CV contents, cover letter, applicant name or contact information are included.
create function private.notify_application_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
 actor uuid := auth.uid();
 recipient uuid;
 vacancy_title text;
begin
 if tg_op <> 'INSERT' or tg_table_schema <> 'public' or tg_table_name <> 'application_documents' then
   raise exception 'Unexpected application submission notification context';
 end if;
 if actor is null or new.owner_id is distinct from actor then return new; end if;
 select c.owner_id,j.title into recipient,vacancy_title
 from public.applications a
 join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
 join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
 where a.id=new.application_id and a.applicant_id=actor and a.status='submitted'
 and new.storage_path=actor::text||'/'||a.id::text||'/cv.pdf'
 and new.content_type='application/pdf'
 and j.status='approved' and (j.expires_at is null or j.expires_at>now())
 and c.verification_status='verified' and c.owner_id<>actor
 and exists(select 1 from public.user_roles r where r.user_id=actor and r.role='candidate')
 and exists(select 1 from public.user_roles r where r.user_id=c.owner_id and r.role='employer');
 if not found then return new; end if;
 insert into public.notifications(user_id,title,message,type)
 select actor,'Application submitted',pg_catalog.left(vacancy_title,180)||': your application was submitted.','recruitment_submission'
 where exists(select 1 from public.notification_preferences p where p.user_id=actor and p.in_app_enabled);
 insert into public.notifications(user_id,title,message,type)
 select recipient,'New application received',pg_catalog.left(vacancy_title,180)||': review the application in your employer dashboard.','recruitment_submission'
 where exists(select 1 from public.notification_preferences p where p.user_id=recipient and p.in_app_enabled);
 return new;
end;
$function$;
revoke all on function private.notify_application_submission() from public, anon, authenticated, service_role;
create trigger application_documents_submission_notification
after insert on public.application_documents
for each row execute function private.notify_application_submission();
-- Rollback: drop trigger application_documents_submission_notification on public.application_documents;
-- drop function private.notify_application_submission();

-- Vacancy notices follow the existing atomic audit event, not a direct job update.
-- Authorized administrator decisions, employer-owned reopen events and existing worker expiration events qualify.
-- No new scheduler, advance reminders, review notes, personal data, emails or push.
create function private.notify_vacancy_review_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
 actor uuid := auth.uid();
 recipient uuid;
 vacancy_title text;
 notice_title text;
 notice_body text;
begin
 if tg_op <> 'INSERT' or tg_table_schema <> 'public' or tg_table_name <> 'job_review_events' then
   raise exception 'Unexpected vacancy notification context';
 end if;
 if new.action='expired' then
   -- Existing privileged expiration worker emits a null-actor audit only when a due vacancy changes state.
   if actor is not null or new.reviewer_id is not null then return new; end if;
   insert into public.notifications(user_id,title,message,type)
   select j.created_by,'Vacancy expired',pg_catalog.left(j.title,180)||': your vacancy has expired. Review renewal options in your employer dashboard.','vacancy_expiry'
   from public.jobs j join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
   where j.id=new.job_id and j.status='expired' and j.expires_at<=statement_timestamp()
   and exists(select 1 from public.user_roles r where r.user_id=j.created_by and r.role='employer')
   and exists(select 1 from public.notification_preferences p where p.user_id=j.created_by and p.in_app_enabled);
   return new;
 end if;
 if actor is null or new.reviewer_id is distinct from actor then return new; end if;
 if new.action in ('approved','rejected') then
   if not coalesce(private.is_admin(),false) then return new; end if;
 elsif new.action='reopened' then
   if not exists(select 1 from public.user_roles r where r.user_id=actor and r.role='employer') then return new; end if;
 else
   return new;
 end if;
 select j.created_by,j.title into recipient,vacancy_title
 from public.jobs j
 join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
 where j.id=new.job_id
 and ((new.action in ('approved','rejected') and j.status=new.action and j.created_by<>actor)
      or (new.action='reopened' and j.status='pending' and j.created_by=actor and c.verification_status='verified'))
 and exists(select 1 from public.user_roles r where r.user_id=j.created_by and r.role='employer');
 if not found then return new; end if;
 notice_title := case new.action when 'approved' then 'Vacancy approved' when 'rejected' then 'Vacancy rejected' else 'Vacancy resubmitted' end;
 notice_body := case new.action when 'approved' then 'Your vacancy was approved.' when 'rejected' then 'Review the decision in your employer dashboard.' else 'Your vacancy is pending fresh administrator review.' end;
 insert into public.notifications(user_id,title,message,type)
 select recipient,notice_title,pg_catalog.left(vacancy_title,180)||': '||notice_body,'vacancy_review'
 where exists(select 1 from public.notification_preferences p where p.user_id=recipient and p.in_app_enabled);
 return new;
end;
$function$;
revoke all on function private.notify_vacancy_review_event() from public, anon, authenticated, service_role;
create trigger job_review_events_employer_notification
after insert on public.job_review_events
for each row execute function private.notify_vacancy_review_event();
-- Rollback: drop trigger job_review_events_employer_notification on public.job_review_events;
-- drop function private.notify_vacancy_review_event();
