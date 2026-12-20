-- Review only: read-only decision audit history, separate least-privilege capability.
create role pkaa_dispute_audit_reader nologin noinherit;
grant usage on schema private to pkaa_dispute_audit_reader;
create function private.list_recruitment_dispute_decision_audit(p_session uuid,p_dispute uuid)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); roles text[]; history jsonb;
begin
 if actor is null or p_session is null or p_dispute is null then
  raise exception 'Review unavailable' using errcode='42501';
 end if;
 perform 1 from auth.users u where u.id=actor and not u.is_anonymous for update;
 if not found then raise exception 'Review unavailable' using errcode='42501'; end if;
 select array_agg(r.role::text order by r.role::text) into roles from public.user_roles r where r.user_id=actor;
 if roles is distinct from array['admin']::text[] then raise exception 'Review unavailable' using errcode='42501'; end if;
 perform private.communication_lock_moderator_session(p_session);
 -- Only the two possible lifecycle transitions; never expose reviewer or participant identity.
 select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at,q.request_id),'[]'::jsonb) into history
 from (select d.request_id,d.prior_status,d.next_status,d.reason_code,d.created_at
 from private.recruitment_dispute_decisions d where d.dispute_id=p_dispute
 order by d.created_at,d.request_id limit 3) q;
 if jsonb_array_length(history)>2 then raise exception 'Review unavailable' using errcode='22023'; end if;
 return history;
end $fn$;
revoke all on function private.list_recruitment_dispute_decision_audit(uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake,pkaa_dispute_review,pkaa_dispute_decision,pkaa_dispute_reconcile;
grant execute on function private.list_recruitment_dispute_decision_audit(uuid,uuid) to pkaa_dispute_audit_reader;
revoke all on private.recruitment_disputes,private.recruitment_dispute_decisions,private.recruitment_dispute_audit from pkaa_dispute_audit_reader;
