-- REVIEW ONLY. Provisional fixed UTC limits: 10/minute, 50/day.
-- Apply after recruitment-dispute-capability.sql. No production activation.
create table private.recruitment_dispute_admission (
 actor_id uuid primary key references auth.users(id) on delete cascade,
 minute_slot bigint not null,
 day_slot bigint not null,
 minute_count integer not null check(minute_count between 1 and 10),
 day_count integer not null check(day_count between 1 and 50)
);
alter table private.recruitment_dispute_admission enable row level security;
revoke all on private.recruitment_dispute_admission from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake;
create function private.admit_recruitment_dispute(p_session uuid,p_role text)
returns boolean language plpgsql security definer set search_path=''
as $admission$
declare
 actor uuid:=auth.uid();
 seconds bigint;
 m bigint;
 d bigint;
 accepted boolean;
begin
 if actor is null or p_role is null or p_role not in ('candidate','employer')
 or private.communication_lock_participant_session(p_session,p_role) is distinct from true
 then raise exception 'Dispute admission denied' using errcode='42501';end if;
 seconds:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
 m:=seconds/60;d:=seconds/86400;
 insert into private.recruitment_dispute_admission as q(actor_id,minute_slot,day_slot,minute_count,day_count)
 values(actor,m,d,1,1)
 on conflict(actor_id) do update set minute_slot=excluded.minute_slot,day_slot=excluded.day_slot,
 minute_count=case when q.minute_slot<excluded.minute_slot then 1 else q.minute_count+1 end,
 day_count=case when q.day_slot<excluded.day_slot then 1 else q.day_count+1 end
 where q.minute_slot<=excluded.minute_slot and q.day_slot<=excluded.day_slot
 and (q.minute_slot<excluded.minute_slot or q.minute_count<10)
 and (q.day_slot<excluded.day_slot or q.day_count<50)
 returning true into accepted;
 return coalesce(accepted,false);
end;
$admission$;
revoke all on function private.admit_recruitment_dispute(uuid,text) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake;
grant execute on function private.admit_recruitment_dispute(uuid,text) to pkaa_dispute_intake;
do $guard$
declare r text;
begin
 foreach r in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator','pkaa_dispute_intake'] loop
 if has_table_privilege(r,'private.recruitment_dispute_admission','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 or (r<>'pkaa_dispute_intake' and has_function_privilege(r,'private.admit_recruitment_dispute(uuid,text)','EXECUTE'))
 then raise exception 'Unsafe dispute admission privilege';end if;
 end loop;
end $guard$;
