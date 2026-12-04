-- REVIEW ONLY: apply after communication-session-locks.sql in isolated CI.
-- Proposed conservative limits, not approved production pricing or policy.
-- Account-wide fixed UTC minute/day windows; bounded four rows per account.
-- No payload, credential, IP, request ID or application ID stored.
create table private.communication_admission (
 actor_id uuid not null references auth.users(id) on delete cascade,
 bucket text not null check(bucket in ('participant-read','participant-write','moderator-read','moderator-write')),
 minute_slot bigint not null,
 day_slot bigint not null,
 minute_count integer not null check(minute_count between 1 and 120),
 day_count integer not null check(day_count between 1 and 3000),
 primary key(actor_id,bucket)
);
alter table private.communication_admission enable row level security;
revoke all on private.communication_admission from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;

-- Internal definer needed to keep all quota table mutation privileges away
-- from capability roles. Each wrapper checks the real live session and role.
create function private.communication_consume_admission(p_session_id uuid,p_role text,p_operation text)
returns boolean language plpgsql security definer set search_path=''
as $quota$
declare
 actor uuid:=auth.uid();
 group_name text;
 minute_limit integer;
 day_limit integer;
 seconds bigint;
 minute_now bigint;
 day_now bigint;
 accepted boolean;
begin
 if actor is null or p_role is null or p_operation is null then
  raise exception 'Communication admission unavailable' using errcode='42501';
 end if;
 if p_role in ('candidate','employer') then
  if p_operation in ('application-thread-read','application-inbox-read','application-receipt-read','application-safety-status') then
   group_name:='participant-read';minute_limit:=120;day_limit:=3000;
  elsif p_operation in ('application-message-submit','application-read-mark','application-safety-block','application-safety-unblock','application-safety-report') then
   group_name:='participant-write';minute_limit:=20;day_limit:=200;
  else raise exception 'Communication admission operation denied' using errcode='42501';end if;
  perform private.communication_lock_participant_session(p_session_id,p_role);
 elsif p_role='admin' then
  if p_operation in ('application-moderation-list','application-moderation-evidence','application-moderation-audit') then
   group_name:='moderator-read';minute_limit:=60;day_limit:=1000;
  elsif p_operation='application-moderation-resolve' then
   group_name:='moderator-write';minute_limit:=10;day_limit:=100;
  else raise exception 'Communication admission operation denied' using errcode='42501';end if;
  perform private.communication_lock_moderator_session(p_session_id);
 else raise exception 'Communication admission role denied' using errcode='42501';end if;
 seconds:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
 minute_now:=seconds/60;day_now:=seconds/86400;
 insert into private.communication_admission as q(actor_id,bucket,minute_slot,day_slot,minute_count,day_count)
 values(actor,group_name,minute_now,day_now,1,1)
 on conflict(actor_id,bucket) do update set
 minute_slot=excluded.minute_slot,day_slot=excluded.day_slot,
 minute_count=case when q.minute_slot<excluded.minute_slot then 1 else q.minute_count+1 end,
 day_count=case when q.day_slot<excluded.day_slot then 1 else q.day_count+1 end
 where q.minute_slot<=excluded.minute_slot and q.day_slot<=excluded.day_slot
 and (q.minute_slot<excluded.minute_slot or q.minute_count<minute_limit)
 and (q.day_slot<excluded.day_slot or q.day_count<day_limit)
 returning true into accepted;
 return coalesce(accepted,false);
end;
$quota$;
create function private.communication_admit_participant(p_session_id uuid,p_role text,p_operation text)
returns boolean language plpgsql security definer set search_path=''
as $quota$
begin
 if p_role is null or p_role not in ('candidate','employer') then
  raise exception 'Participant admission denied' using errcode='42501';end if;
 return private.communication_consume_admission(p_session_id,p_role,p_operation);
end;
$quota$;
create function private.communication_admit_moderator(p_session_id uuid,p_operation text)
returns boolean language sql security definer set search_path=''
as $quota$
 select private.communication_consume_admission(p_session_id,'admin',p_operation)
$quota$;
revoke all on function private.communication_consume_admission(uuid,text,text),
 private.communication_admit_participant(uuid,text,text),private.communication_admit_moderator(uuid,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.communication_admit_participant(uuid,text,text) to pkaa_communication_participant;
grant execute on function private.communication_admit_moderator(uuid,text) to pkaa_communication_moderator;
do $quota_guard$
declare r text;
begin
 foreach r in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator'] loop
  if has_table_privilege(r,'private.communication_admission','SELECT,INSERT,UPDATE,DELETE')
   or has_function_privilege(r,'private.communication_consume_admission(uuid,text,text)','EXECUTE')
   or (r<>'pkaa_communication_participant' and has_function_privilege(r,'private.communication_admit_participant(uuid,text,text)','EXECUTE'))
   or (r<>'pkaa_communication_moderator' and has_function_privilege(r,'private.communication_admit_moderator(uuid,text)','EXECUTE'))
   then raise exception 'Unsafe communication admission privilege';end if;
 end loop;
end $quota_guard$;
-- A successful reservation is committed separately before business execution.
-- Rejected or failed downstream operations do not refund admission.
-- Fixed windows may permit a boundary burst; existing message quota remains.
