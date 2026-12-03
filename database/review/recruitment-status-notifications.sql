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
