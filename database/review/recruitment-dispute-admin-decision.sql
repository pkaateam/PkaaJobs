-- REVIEW ONLY. Provisional human review workflow; no sanctions or notifications.
create role pkaa_dispute_decision nologin noinherit;
grant usage on schema private to pkaa_dispute_decision;
create table private.recruitment_dispute_decisions (
 request_id uuid primary key,
 dispute_id uuid not null references private.recruitment_disputes(id),
 reviewer_id uuid not null references auth.users(id),
 prior_status text not null,
 next_status text not null,
 reason_code text not null,
 created_at timestamptz not null default clock_timestamp(),
 check ((prior_status='pending' and next_status='in_review' and reason_code='review_started')
 or (prior_status='in_review' and next_status='resolved' and reason_code='review_completed')
 or (prior_status='in_review' and next_status='dismissed' and reason_code='closed_without_action'))
);
alter table private.recruitment_dispute_decisions enable row level security;
revoke all on private.recruitment_dispute_decisions from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake,pkaa_dispute_review,pkaa_dispute_decision;
create function private.decide_recruitment_dispute(p_session uuid,p_request uuid,p_dispute uuid,p_prior text,p_next text,p_reason text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); roles text[]; old private.recruitment_dispute_decisions%rowtype; current_status text;
begin
 if p_confirm is distinct from true or p_request is null or p_dispute is null
 or not coalesce((p_prior='pending' and p_next='in_review' and p_reason='review_started')
 or (p_prior='in_review' and p_next='resolved' and p_reason='review_completed')
 or (p_prior='in_review' and p_next='dismissed' and p_reason='closed_without_action'),false)
 then raise exception 'Invalid decision' using errcode='22023'; end if;
 if actor is null then raise exception 'Review unavailable' using errcode='42501'; end if;
 perform 1 from auth.users u where u.id=actor and not u.is_anonymous for update;
 if not found then raise exception 'Review unavailable' using errcode='42501'; end if;
 select array_agg(r.role::text order by r.role::text) into roles from public.user_roles r where r.user_id=actor;
 if roles is distinct from array['admin']::text[] then raise exception 'Review unavailable' using errcode='42501'; end if;
 perform private.communication_lock_moderator_session(p_session);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dispute-decision:'||p_request::text,0));
 select * into old from private.recruitment_dispute_decisions d where d.request_id=p_request;
 if found then
  if old.reviewer_id is distinct from actor or old.dispute_id is distinct from p_dispute or old.prior_status is distinct from p_prior or old.next_status is distinct from p_next or old.reason_code is distinct from p_reason
  then return jsonb_build_object('status','conflict'); end if;
  return jsonb_build_object('status','recorded','disputeId',p_dispute,'requestId',p_request,'reviewStatus',p_next);
 end if;
 select d.status into current_status from private.recruitment_disputes d where d.id=p_dispute for update;
 if not found or current_status is distinct from p_prior then return jsonb_build_object('status','conflict'); end if;
 update private.recruitment_disputes set status=p_next where id=p_dispute;
 insert into private.recruitment_dispute_decisions(request_id,dispute_id,reviewer_id,prior_status,next_status,reason_code)
 values(p_request,p_dispute,actor,p_prior,p_next,p_reason);
 return jsonb_build_object('status','recorded','disputeId',p_dispute,'requestId',p_request,'reviewStatus',p_next);
end $fn$;
revoke all on function private.decide_recruitment_dispute(uuid,uuid,uuid,text,text,text,boolean)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake,pkaa_dispute_review;
grant execute on function private.decide_recruitment_dispute(uuid,uuid,uuid,text,text,text,boolean) to pkaa_dispute_decision;
revoke all on private.recruitment_disputes,private.recruitment_dispute_quota,private.recruitment_dispute_admission,private.recruitment_dispute_audit from pkaa_dispute_decision;
