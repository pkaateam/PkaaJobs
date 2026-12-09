-- REVIEW ONLY. Apply after identity snapshot and role-lock review.
-- Replace bodies only; existing privileges and transactional quota/audit behavior are preserved.
create or replace function private.admit_recruitment_dispute(p_session uuid,p_role text)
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
 or private.lock_dispute_participant(p_session,p_role) is distinct from true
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

create or replace function private.record_recruitment_dispute(p_session uuid,p_role text,p_application uuid,p_category text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid(); new_id uuid; slot bigint; accepted boolean;
begin
 if p_category is null or p_category not in ('application_process','vacancy_terms','recruitment_outcome')
 or p_reason is null or char_length(p_reason) not between 1 and 1000 or p_reason !~ '[^[:space:]]' or p_reason ~ '[[:cntrl:]]' then
 raise exception 'Invalid dispute' using errcode='22023'; end if;
 perform private.lock_dispute_participant(p_session,p_role);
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
