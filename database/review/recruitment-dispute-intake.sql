-- REVIEW ONLY. Requires existing communication session and application locks.
-- No execution grants: dedicated dispute capability and trusted JWT adapter pending.
create table private.recruitment_disputes (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid not null references auth.users(id),
 application_id uuid not null references public.applications(id),
 category text not null check(category in ('application_process','vacancy_terms','recruitment_outcome')),
 reason text not null check(char_length(reason) between 1 and 1000 and reason ~ '[^[:space:]]' and reason !~ '[[:cntrl:]]'),
 status text not null default 'pending' check(status in ('pending','in_review','resolved','dismissed')),
 unique(actor_id,application_id,category)
);
create table private.recruitment_dispute_quota (
 actor_id uuid primary key references auth.users(id),
 day_slot bigint not null,
 count integer not null check(count between 1 and 5)
);
create table private.recruitment_dispute_audit (
 dispute_id uuid primary key references private.recruitment_disputes(id),
 event text not null check(event='recorded'),
 created_at timestamptz not null default now()
);
alter table private.recruitment_disputes enable row level security;
alter table private.recruitment_dispute_quota enable row level security;
alter table private.recruitment_dispute_audit enable row level security;
revoke all on private.recruitment_disputes,private.recruitment_dispute_quota,private.recruitment_dispute_audit from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
create function private.record_recruitment_dispute(p_session uuid,p_role text,p_application uuid,p_category text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid(); new_id uuid; slot bigint; accepted boolean;
begin
 if p_category is null or p_category not in ('application_process','vacancy_terms','recruitment_outcome')
 or p_reason is null or char_length(p_reason) not between 1 and 1000 or p_reason !~ '[^[:space:]]' or p_reason ~ '[[:cntrl:]]' then
 raise exception 'Invalid dispute' using errcode='22023'; end if;
 perform private.communication_lock_participant_session(p_session,p_role);
 perform private.communication_lock_application(p_application,p_role);
 if actor is null or not coalesce(private.account_access_allowed(),false) then raise exception 'Denied' using errcode='42501'; end if;
 if exists(select 1 from private.recruitment_disputes where actor_id=actor and application_id=p_application and category=p_category) then return jsonb_build_object('status','conflict'); end if;
 slot:=floor(extract(epoch from clock_timestamp())/86400)::bigint;
 insert into private.recruitment_dispute_quota as q values(actor,slot,1)
 on conflict(actor_id) do update set day_slot=excluded.day_slot,count=case when q.day_slot<excluded.day_slot then 1 else q.count+1 end
 where q.day_slot<excluded.day_slot or (q.day_slot=excluded.day_slot and q.count<5)
 returning true into accepted;
 if not coalesce(accepted,false) then return jsonb_build_object('status','rate_limited'); end if;
 insert into private.recruitment_disputes(actor_id,application_id,category,reason) values(actor,p_application,p_category,btrim(p_reason)) returning id into new_id;
 insert into private.recruitment_dispute_audit(dispute_id,event) values(new_id,'recorded');
 return jsonb_build_object('status','recorded','ownerId',actor,'applicationId',p_application,'disputeId',new_id);
end $fn$;
revoke all on function private.record_recruitment_dispute(uuid,text,uuid,text,text) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
