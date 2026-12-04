-- REVIEW ONLY: requires reviewed private.account_access_allowed(), real Auth
-- sessions and communication-scoped-locks.sql. No hosted migration or grants
-- to browser roles. Fail closed if the prerequisite has not been installed.
do $session_prerequisite$
begin
 if to_regclass('auth.sessions') is null or to_regprocedure('private.account_access_allowed()') is null then
  raise exception 'Communication session prerequisite unavailable';
 end if;
end $session_prerequisite$;
create function private.communication_lock_live_session(p_session_id uuid,p_role text)
returns boolean language plpgsql security definer set search_path=''
as $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or p_session_id is null
 or (auth.jwt()->>'session_id') is distinct from p_session_id::text
 or (auth.jwt()->>'role') is distinct from 'authenticated'
 or (auth.jwt()->>'is_anonymous') is distinct from 'false' then
  raise exception 'Communication session unavailable' using errcode='42501';
 end if;
 perform private.communication_lock_actor(p_role);
 perform 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor for share;
 if not found or not coalesce(private.account_access_allowed(),false) then
  raise exception 'Communication session unavailable' using errcode='42501';
 end if;
 return true;
end;
$function$;
create function private.communication_lock_participant_session(p_session_id uuid,p_role text)
returns boolean language plpgsql security definer set search_path=''
as $function$
begin
 if p_role is null or p_role not in ('candidate','employer') then
  raise exception 'Participant role required' using errcode='42501';
 end if;
 return private.communication_lock_live_session(p_session_id,p_role);
end;
$function$;
create function private.communication_lock_moderator_session(p_session_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $function$
begin
 return private.communication_lock_live_session(p_session_id,'admin');
end;
$function$;
revoke all on function private.communication_lock_live_session(uuid,text),
 private.communication_lock_participant_session(uuid,text),private.communication_lock_moderator_session(uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.communication_lock_participant_session(uuid,text) to pkaa_communication_participant;
grant execute on function private.communication_lock_moderator_session(uuid) to pkaa_communication_moderator;
do $session_lock_guard$
begin
 if has_function_privilege('pkaa_communication_participant','private.communication_lock_moderator_session(uuid)','EXECUTE')
 or has_function_privilege('pkaa_communication_moderator','private.communication_lock_participant_session(uuid,text)','EXECUTE')
 or has_function_privilege('authenticated','private.communication_lock_participant_session(uuid,text)','EXECUTE')
 or has_function_privilege('service_role','private.communication_lock_moderator_session(uuid)','EXECUTE')
 or has_any_column_privilege('pkaa_communication_participant','auth.sessions','UPDATE')
 or has_any_column_privilege('pkaa_communication_moderator','auth.sessions','UPDATE')
 then raise exception 'Unsafe communication session capability';end if;
end $session_lock_guard$;
-- Verified JWT context is set by trusted server code only. These functions
-- do not authenticate raw tokens or issue credentials. Do not enable until
-- the real Auth/account gate and concurrent session revocation tests pass.
