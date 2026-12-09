-- REVIEW ONLY: dedicated read capability, no production migration.
create role pkaa_dispute_review nologin noinherit;
grant usage on schema private to pkaa_dispute_review;
create function private.list_recruitment_dispute_queue(p_session uuid,p_after uuid,p_limit integer)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); roles text[]; result jsonb;
begin
 if p_limit is null or p_limit not between 1 and 50 then
  raise exception 'Invalid queue request' using errcode='22023';
 end if;
 if actor is null then raise exception 'Review unavailable' using errcode='42501'; end if;
 perform 1 from auth.users u where u.id=actor and not u.is_anonymous for update;
 if not found then raise exception 'Review unavailable' using errcode='42501'; end if;
 select array_agg(r.role::text order by r.role::text) into roles from public.user_roles r where r.user_id=actor;
 if roles is distinct from array['admin']::text[] then raise exception 'Review unavailable' using errcode='42501'; end if;
 perform private.communication_lock_moderator_session(p_session);
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) into result
 from (select d.id,d.category,d.status from private.recruitment_disputes d
 where (p_after is null or d.id>p_after) and d.status in ('pending','in_review')
 order by d.id limit p_limit+1) q;
 return result;
end $fn$;
revoke all on function private.list_recruitment_dispute_queue(uuid,uuid,integer)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake;
grant execute on function private.list_recruitment_dispute_queue(uuid,uuid,integer) to pkaa_dispute_review;
revoke all on private.recruitment_disputes,private.recruitment_dispute_quota,private.recruitment_dispute_audit,private.recruitment_dispute_admission from pkaa_dispute_review;
