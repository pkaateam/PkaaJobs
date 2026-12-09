-- REVIEW ONLY. Trusted server sets verified JWT context; no raw token authentication here.
create function private.recruitment_dispute_identity(p_session uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare actor uuid:=auth.uid(); roles text[]; participant text;
begin
 if actor is null or p_session is null then raise exception 'Identity unavailable' using errcode='42501'; end if;
 perform 1 from auth.users u where u.id=actor and not u.is_anonymous for update;
 if not found then raise exception 'Identity unavailable' using errcode='42501'; end if;
 select array_agg(r.role::text order by r.role::text) into roles from public.user_roles r where r.user_id=actor;
 if coalesce(cardinality(roles),0)<>1 or roles[1] not in ('candidate','employer') then raise exception 'Identity unavailable' using errcode='42501'; end if;
 participant:=roles[1];
 perform private.communication_lock_participant_session(p_session,participant);
 return jsonb_build_object('ownerId',actor,'sessionId',p_session,'active',true,'roles',roles);
end;
$function$;
revoke all on function private.recruitment_dispute_identity(uuid) from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.recruitment_dispute_identity(uuid) to pkaa_dispute_intake;
do $guard$ begin
 if has_function_privilege('authenticated','private.recruitment_dispute_identity(uuid)','EXECUTE') or has_function_privilege('anon','private.recruitment_dispute_identity(uuid)','EXECUTE') or has_function_privilege('service_role','private.recruitment_dispute_identity(uuid)','EXECUTE') or has_table_privilege('pkaa_dispute_intake','auth.sessions','SELECT') or has_table_privilege('pkaa_dispute_intake','public.user_roles','SELECT') then raise exception 'Unsafe identity capability'; end if;
end $guard$;
