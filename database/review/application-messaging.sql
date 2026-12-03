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
-- One private quota row per sender. Atomic upserts serialize concurrent sends.
-- Fixed UTC minute/day windows; limits are across all conversations.
create table private.application_message_quota (
 sender_id uuid primary key references auth.users(id) on delete cascade,
 minute_bucket bigint not null,
 day_bucket bigint not null,
 minute_count integer not null check (minute_count between 1 and 10),
 day_count integer not null check (day_count between 1 and 100)
);
alter table private.application_message_quota enable row level security;
revoke all on private.application_message_quota from public,anon,authenticated,service_role;
create function private.enforce_application_message_quota()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
 actor uuid:=auth.uid();
 epoch_seconds bigint:=floor(extract(epoch from statement_timestamp()))::bigint;
 minute_slot bigint:=epoch_seconds/60;
 day_slot bigint:=epoch_seconds/86400;
begin
 if tg_op<>'INSERT' or tg_table_schema<>'public' or tg_table_name<>'application_messages' then
   raise exception 'Unexpected message quota context';
 end if;
 if actor is null or new.sender_id is distinct from actor or not private.can_access_application_message(new.application_id,true) then
   raise exception 'Message sender or application access denied' using errcode='42501';
 end if;
 insert into private.application_message_quota as q(sender_id,minute_bucket,day_bucket,minute_count,day_count)
 values(actor,minute_slot,day_slot,1,1)
 on conflict(sender_id) do update set
   minute_bucket=excluded.minute_bucket,
   day_bucket=excluded.day_bucket,
   minute_count=case when q.minute_bucket=excluded.minute_bucket then q.minute_count+1 else 1 end,
   day_count=case when q.day_bucket=excluded.day_bucket then q.day_count+1 else 1 end
 where q.minute_bucket<=excluded.minute_bucket and q.day_bucket<=excluded.day_bucket
   and (q.minute_bucket<excluded.minute_bucket or q.minute_count<10)
   and (q.day_bucket<excluded.day_bucket or q.day_count<100);
 if not found then raise exception 'Message rate limit reached' using errcode='P0001';end if;
 return new;
end;
$function$;
revoke all on function private.enforce_application_message_quota() from public,anon,authenticated,service_role;
create trigger application_messages_enforce_quota before insert on public.application_messages
for each row execute function private.enforce_application_message_quota();
-- Failed inserts roll back the associated quota update.
-- No update/delete policies or privileges. Terminal applications are read-only.
-- Company revocation or loss of required role removes access. No admin bypass.
-- Release gates: concurrency acceptance, abuse/reporting, retention/deletion policy,
-- provider API acceptance, and concurrent status/ownership review.
