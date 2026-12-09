-- REVIEW ONLY. Snapshot is advisory; never authorizes a mutation.
-- Install after recruitment-dispute-identity.sql and role-lock review.
create function private.recruitment_dispute_identity_snapshot(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); roles text[];
begin
 if actor is null or p_session is null
 or (auth.jwt()->>'session_id') is distinct from p_session::text
 or (auth.jwt()->>'role') is distinct from 'authenticated'
 or (auth.jwt()->>'is_anonymous') is distinct from 'false'
 or not coalesce(private.account_access_allowed(),false)
 then raise exception 'Identity unavailable' using errcode='42501'; end if;
 select array_agg(r.role::text order by r.role::text) into roles
 from public.user_roles r where r.user_id=actor;
 if coalesce(cardinality(roles),0)<>1 or roles[1] not in ('candidate','employer')
 then raise exception 'Identity unavailable' using errcode='42501'; end if;
 return jsonb_build_object('ownerId',actor,'sessionId',p_session,'active',true,'roles',roles);
end $fn$;
revoke all on function private.recruitment_dispute_identity_snapshot(uuid) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.recruitment_dispute_identity_snapshot(uuid) to pkaa_dispute_intake;
-- Authoritative checks retain account/session locks and require exactly one role.
create function private.lock_dispute_participant(p_session uuid,p_role text)
returns boolean language plpgsql security definer set search_path=''
as $fn$
declare identity jsonb;
begin
 identity:=private.recruitment_dispute_identity(p_session);
 if p_role is null or (identity->'roles'->>0) is distinct from p_role
 then raise exception 'Identity unavailable' using errcode='42501'; end if;
 return true;
end $fn$;
revoke all on function private.lock_dispute_participant(uuid,text) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_dispute_intake;
