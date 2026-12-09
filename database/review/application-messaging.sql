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

-- Each participant can pause all new sends in this conversation.
create table public.application_message_blocks (
 application_id uuid not null references public.applications(id) on delete cascade,
 blocker_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(application_id,blocker_id)
);
alter table public.application_message_blocks enable row level security;
revoke all on public.application_message_blocks from public,anon,authenticated,service_role;
grant select,delete on public.application_message_blocks to authenticated;
grant insert(application_id) on public.application_message_blocks to authenticated;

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
     and (not p_write or (a.status in ('submitted','reviewing','shortlisted','interview')
       and not exists(select 1 from public.application_message_blocks b where b.application_id=a.id)))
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

-- A block owner alone may see or remove their block. No thread history is erased.
create policy application_message_blocks_own_read on public.application_message_blocks
for select to authenticated using (blocker_id=(select auth.uid()));
create policy application_message_blocks_own_insert on public.application_message_blocks
for insert to authenticated with check (blocker_id=(select auth.uid()) and private.can_access_application_message(application_id,false));
create policy application_message_blocks_own_delete on public.application_message_blocks
for delete to authenticated using (blocker_id=(select auth.uid()));

-- Reports are private to the reporter and administrator. Admins do not gain
-- access to general conversation history; review is restricted to report records.
create table public.application_message_reports (
 id uuid primary key default gen_random_uuid(),
 message_id uuid not null references public.application_messages(id) on delete cascade,
 reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 category text not null check (category in ('spam','harassment','fraud','inappropriate','other')),
 reason text not null check (char_length(reason) between 1 and 1000 and reason ~ '[^[:space:]]'),
 created_at timestamptz not null default now(),
 unique(message_id,reporter_id)
);
alter table public.application_message_reports enable row level security;
revoke all on public.application_message_reports from public,anon,authenticated,service_role;
grant select on public.application_message_reports to authenticated;
grant insert(message_id,category,reason) on public.application_message_reports to authenticated;
create policy application_message_reports_own_admin_read on public.application_message_reports
for select to authenticated using (reporter_id=(select auth.uid()) or (select private.is_admin()));
create policy application_message_reports_participant_insert on public.application_message_reports
for insert to authenticated with check (
 reporter_id=(select auth.uid()) and exists(
  select 1 from public.application_messages m
  where m.id=message_id and m.sender_id<>(select auth.uid())
 ));
-- No report update/delete grants. Evidence review, lifecycle, retention,
-- and concurrency of block/send operations require release review.

-- Administrator moderation: expose only the specific reported message, not its thread.
alter table public.application_message_reports add column status text not null default 'pending'
 check(status in ('pending','resolved','dismissed'));
create index application_message_reports_queue_idx on public.application_message_reports(status,created_at,id);
create table public.application_message_report_events (
 id uuid primary key default gen_random_uuid(),
 report_id uuid not null references public.application_message_reports(id) on delete cascade,
 reviewer_id uuid references auth.users(id) on delete set null,
 decision text not null check(decision in ('resolved','dismissed')),
 reason text not null check(char_length(reason) between 1 and 1000 and reason ~ '[^[:space:]]'),
 created_at timestamptz not null default now(),
 unique(report_id)
);
alter table public.application_message_report_events enable row level security;
revoke all on public.application_message_report_events from public,anon,authenticated,service_role;
grant select on public.application_message_report_events to authenticated;
create policy application_message_report_events_admin_read on public.application_message_report_events
for select to authenticated using ((select private.is_admin()));

create function private.application_message_report_evidence(p_report_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare result jsonb;
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Administrator required' using errcode='42501';end if;
 select jsonb_build_object('report_id',r.id,'message_id',m.id,'sender_id',m.sender_id,
 'body',m.body,'created_at',m.created_at) into result
 from public.application_message_reports r join public.application_messages m on m.id=r.message_id
 where r.id=p_report_id;
 if not found then raise exception 'Report unavailable' using errcode='22023';end if;
 return result;
end;
$function$;
create function private.resolve_application_message_report(p_report_id uuid,p_decision text,p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or not private.is_admin() then raise exception 'Administrator required' using errcode='42501';end if;
 if p_report_id is null or p_decision is null or p_decision not in ('resolved','dismissed')
 or p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000
 or p_reason !~ '[^[:space:]]' then raise exception 'Invalid report decision' using errcode='22023';end if;
 update public.application_message_reports set status=p_decision where id=p_report_id and status='pending';
 if not found then raise exception 'Pending report unavailable' using errcode='40001';end if;
 insert into public.application_message_report_events(report_id,reviewer_id,decision,reason)
 values(p_report_id,actor,p_decision,btrim(p_reason));
 return p_report_id;
end;
$function$;
-- Public entry points use invoker permissions; private functions verify admin identity.
create function public.application_message_report_evidence(p_report_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $function$ select private.application_message_report_evidence(p_report_id) $function$;
create function public.resolve_application_message_report(p_report_id uuid,p_decision text,p_reason text)
returns uuid language sql security invoker set search_path = ''
as $function$ select private.resolve_application_message_report(p_report_id,p_decision,p_reason) $function$;
revoke all on function private.application_message_report_evidence(uuid),private.resolve_application_message_report(uuid,text,text),public.application_message_report_evidence(uuid),public.resolve_application_message_report(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function private.application_message_report_evidence(uuid),private.resolve_application_message_report(uuid,text,text),public.application_message_report_evidence(uuid),public.resolve_application_message_report(uuid,text,text) to authenticated;
-- Resolution records a review decision only; it does not suspend an account,
-- erase a message, remove blocks, or expose other messages.

-- Server-only idempotency proposal. No public RPC or client grant.
-- The trusted transaction adapter must first verify the live session, lock
-- relevant identity/application/company records and set the verified JWT context.
-- Existing direct-insert review grants are unchanged; production release must
-- decide whether to revoke that path before requiring idempotency for all sends.
create table private.application_message_requests (
 sender_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 message_id uuid not null unique references public.application_messages(id) on delete cascade,
 primary key(sender_id,request_id)
);
alter table private.application_message_requests enable row level security;
revoke all on private.application_message_requests from public,anon,authenticated,service_role;

create function private.record_application_message(p_application_id uuid,p_request_id uuid,p_body text)
returns jsonb language plpgsql security invoker set search_path = ''
as $function$
declare
 actor uuid:=auth.uid();
 stored public.application_messages%rowtype;
 result_status text;
begin
 if actor is null or p_application_id is null or p_request_id is null
    or p_body is null or char_length(p_body) not between 1 and 2000
    or p_body !~ '[^[:space:]]' then
   raise exception 'Invalid message request' using errcode='22023';
 end if;
 -- One lock per sender/request; the unique constraint remains the final guard.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text||':'||p_request_id::text,0));
 if not private.can_access_application_message(p_application_id,true) then
   return jsonb_build_object('status','denied');
 end if;
 select m.* into stored from private.application_message_requests r
 join public.application_messages m on m.id=r.message_id
 where r.sender_id=actor and r.request_id=p_request_id;
 if found then
   if stored.sender_id is distinct from actor or stored.application_id is distinct from p_application_id
      or stored.body is distinct from p_body then
     return jsonb_build_object('status','conflict');
   end if;
   result_status:='replayed';
 else
   -- The existing quota trigger independently checks the participant and quota.
   insert into public.application_messages(application_id,body)
   values(p_application_id,p_body) returning * into stored;
   insert into private.application_message_requests(sender_id,request_id,message_id)
   values(actor,p_request_id,stored.id);
   result_status:='recorded';
 end if;
 return jsonb_build_object('status',result_status,'requestId',p_request_id,
   'message',jsonb_build_object('id',stored.id,'application_id',stored.application_id,
   'sender_id',stored.sender_id,'body',stored.body,
   'created_at',pg_catalog.to_char(stored.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')));
end;
$function$;
revoke all on function private.record_application_message(uuid,uuid,text) from public,anon,authenticated,service_role;
-- No execution grant until a dedicated least-privilege server role is reviewed.
-- Concurrent block/status changes and replay after deletion remain release gates.

-- Review-only participant inbox and explicit per-message read markers.
-- Do not use a timestamp watermark: a late-committing older message could be
-- incorrectly marked read. Only the supplied, visible incoming IDs are marked.
create table private.application_message_reads (
 reader_id uuid not null references auth.users(id) on delete cascade,
 message_id uuid not null references public.application_messages(id) on delete cascade,
 read_at timestamptz not null default now(),
 primary key(reader_id,message_id)
);
create index application_message_reads_message_idx on private.application_message_reads(message_id);
alter table private.application_message_reads enable row level security;
revoke all on private.application_message_reads from public,anon,authenticated,service_role;

create function private.mark_application_messages_read(p_application_id uuid,p_message_ids uuid[])
returns integer language plpgsql security invoker set search_path = ''
as $function$
declare actor uuid:=auth.uid(); marked integer;
begin
 if actor is null or p_application_id is null or p_message_ids is null
 or cardinality(p_message_ids) not between 1 and 50 or array_ndims(p_message_ids) is distinct from 1
 or exists(select 1 from unnest(p_message_ids) x(id) where id is null)
 or (select count(distinct id) from unnest(p_message_ids) x(id))<>cardinality(p_message_ids)
 then raise exception 'Invalid read request' using errcode='22023';end if;
 if not private.can_access_application_message(p_application_id,false) then
   raise exception 'Conversation unavailable' using errcode='42501';end if;
 if (select count(*) from public.application_messages m where m.application_id=p_application_id
 and m.sender_id<>actor and m.id=any(p_message_ids))<>cardinality(p_message_ids) then
   raise exception 'Messages unavailable' using errcode='42501';end if;
 insert into private.application_message_reads(reader_id,message_id)
 select actor,m.id from public.application_messages m where m.application_id=p_application_id
 and m.sender_id<>actor and m.id=any(p_message_ids) order by m.id
 on conflict(reader_id,message_id) do nothing;
 get diagnostics marked=row_count;
 return marked;
end;
$function$;

-- Metadata only: no body, CV, contact details or other participant's read state.
-- Most recent message determines deterministic keyset ordering; live pages may shift.
create function private.application_message_inbox(p_before_at timestamptz,p_before_id uuid,p_limit integer)
returns table(application_id uuid,last_message_id uuid,last_message_at timestamptz,unread_count bigint)
language plpgsql stable security invoker set search_path = ''
as $function$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Participant required' using errcode='42501';end if;
 if p_limit is null or p_limit not between 1 and 50
 or (p_before_at is null)<>(p_before_id is null)
 or (p_before_at is not null and not isfinite(p_before_at))
 then raise exception 'Invalid inbox page' using errcode='22023';end if;
 return query
 with visible as (
  select m.id,m.application_id,m.sender_id,m.created_at
  from public.application_messages m
  where private.can_access_application_message(m.application_id,false)
 ), threads as (
  select distinct on (v.application_id) v.application_id,v.id,v.created_at
  from visible v order by v.application_id,v.created_at desc,v.id desc
 ), unread as (
  select v.application_id,count(*) as total from visible v
  where v.sender_id<>actor and not exists(select 1 from private.application_message_reads r
  where r.reader_id=actor and r.message_id=v.id) group by v.application_id
 )
 select t.application_id,t.id,t.created_at,coalesce(u.total,0::bigint)
 from threads t left join unread u on u.application_id=t.application_id
 where p_before_at is null or (t.created_at,t.id)<(p_before_at,p_before_id)
 order by t.created_at desc,t.id desc limit p_limit;
end;
$function$;
revoke all on function private.mark_application_messages_read(uuid,uuid[]),private.application_message_inbox(timestamptz,uuid,integer) from public,anon,authenticated,service_role;
-- No browser or service-role grants. Trusted session adapter, query cost,
-- concurrent authorization and retention acceptance remain required.

-- Role-specific inbox. The selected verified role is an explicit argument,
-- not a user-editable JWT claim. Apply the role filter before pagination.
-- No grants or public wrapper; the legacy account-wide review routine stays
-- inaccessible to browser roles for existing fixture compatibility.
create function private.application_message_inbox_for_role(p_role text,p_before_at timestamptz,p_before_id uuid,p_limit integer)
returns table(application_id uuid,last_message_id uuid,last_message_at timestamptz,unread_count bigint)
language plpgsql stable security invoker set search_path = ''
as $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or p_role is null or p_role not in ('candidate','employer')
 or not exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text=p_role)
 then raise exception 'Verified participant role required' using errcode='42501';end if;
 if p_limit is null or p_limit not between 1 and 50
 or (p_before_at is null)<>(p_before_id is null)
 or (p_before_at is not null and not isfinite(p_before_at))
 then raise exception 'Invalid inbox page' using errcode='22023';end if;
 return query
 with visible as (
  select m.id,m.application_id,m.sender_id,m.created_at
  from public.application_messages m
  join public.applications a on a.id=m.application_id
  join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
  join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
  where private.can_access_application_message(a.id,false)
  and ((p_role='candidate' and a.applicant_id=actor and c.owner_id<>actor)
    or (p_role='employer' and c.owner_id=actor and a.applicant_id<>actor))
 ), threads as (
  select distinct on (v.application_id) v.application_id,v.id,v.created_at
  from visible v order by v.application_id,v.created_at desc,v.id desc
 ), unread as (
  select v.application_id,count(*) as total from visible v
  where v.sender_id<>actor and not exists(select 1 from private.application_message_reads r
  where r.reader_id=actor and r.message_id=v.id) group by v.application_id
 )
 select t.application_id,t.id,t.created_at,coalesce(u.total,0::bigint)
 from threads t left join unread u on u.application_id=t.application_id
 where p_before_at is null or (t.created_at,t.id)<(p_before_at,p_before_id)
 order by t.created_at desc,t.id desc limit p_limit;
end;
$function$;
revoke all on function private.application_message_inbox_for_role(text,timestamptz,uuid,integer) from public,anon,authenticated,service_role;
