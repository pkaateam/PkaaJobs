-- REVIEW ONLY. Apply only in an isolated reviewed schema, inside a transaction.
-- No public chat, attachments, Realtime publication, or production changes.
create table public.application_messages (
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.applications(id) on delete cascade,
 sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'),
 created_at timestamptz not null default now()
);
create index application_messages_thread_order_idx on public.application_messages(application_id,created_at,id);
alter table public.application_messages enable row level security;
revoke all on public.application_messages from public,anon,authenticated,service_role;
grant select on public.application_messages to authenticated;
grant insert(application_id,body) on public.application_messages to authenticated;

-- This narrowly scoped predicate uses the authenticated identity, not caller-supplied
-- participant IDs. It returns a boolean only, bypassing underlying table visibility
-- so closed listings do not accidentally change participant identity.
create function private.can_access_application_message(p_application_id uuid,p_write boolean)
returns boolean
language sql stable security definer
set search_path = ''
as $function$
 select coalesce(auth.uid() is not null and exists(
   select 1 from public.applications a
   join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
   join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
   where a.id=p_application_id and a.status<>'draft'
     and c.verification_status='verified'
     and (not p_write or a.status in ('submitted','reviewing','shortlisted','interview'))
     and ((a.applicant_id=auth.uid() and exists(
          select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='candidate'))
       or (a.applicant_id<>auth.uid() and c.owner_id=auth.uid() and exists(
          select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='employer')))
 ),false)
$function$;
revoke all on function private.can_access_application_message(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function private.can_access_application_message(uuid,boolean) to authenticated;
create policy application_messages_participant_read on public.application_messages
for select to authenticated using (private.can_access_application_message(application_id,false));
create policy application_messages_participant_send on public.application_messages
for insert to authenticated with check (sender_id=(select auth.uid()) and private.can_access_application_message(application_id,true));
-- No update/delete policies or privileges. Terminal applications are read-only.
-- Company revocation or loss of required role removes access. No admin bypass.
-- Release gates: rate limits, abuse/reporting, retention/deletion policy,
-- provider API acceptance, and concurrent status/ownership review.
