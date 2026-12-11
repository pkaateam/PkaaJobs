-- Review only: read-only receipt reconciliation, separate least-privilege capability.
create role pkaa_dispute_reconcile nologin noinherit;
grant usage on schema private to pkaa_dispute_reconcile;
create function private.reconcile_recruitment_dispute_decision(p_session uuid,p_request uuid,p_dispute uuid)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); roles text[]; receipt private.recruitment_dispute_decisions%rowtype;
begin
 if actor is null or p_session is null or p_request is null or p_dispute is null then
  raise exception 'Review unavailable' using errcode='42501';
 end if;
 perform 1 from auth.users u where u.id=actor and not u.is_anonymous for update;
 if not found then raise exception 'Review unavailable' using errcode='42501'; end if;
 select array_agg(r.role::text order by r.role::text) into roles from public.user_roles r where r.user_id=actor;
 if roles is distinct from array['admin']::text[] then raise exception 'Review unavailable' using errcode='42501'; end if;
 perform private.communication_lock_moderator_session(p_session);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dispute-decision:'||p_request::text,0));
 select * into receipt from private.recruitment_dispute_decisions d where d.request_id=p_request and d.dispute_id=p_dispute and d.reviewer_id=actor;
 if not found then return jsonb_build_object('status','unconfirmed'); end if;
 return jsonb_build_object('status','recorded','requestId',receipt.request_id,'disputeId',receipt.dispute_id,'reviewStatus',receipt.next_status);
end $fn$;
revoke all on function private.reconcile_recruitment_dispute_decision(uuid,uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake,pkaa_dispute_review,pkaa_dispute_decision;
grant execute on function private.reconcile_recruitment_dispute_decision(uuid,uuid,uuid) to pkaa_dispute_reconcile;
revoke all on private.recruitment_disputes,private.recruitment_dispute_decisions,private.recruitment_dispute_audit from pkaa_dispute_reconcile;
