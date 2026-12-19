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
 if not found or not coalesce(private.account_access_allowed(),false)
 or not exists (select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor
  and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp())) then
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

-- Read-only reconciliation of an unconfirmed send. An absent receipt is NOT
-- proof that no message was sent (a delayed request or retention may apply).
-- Never disclose the message body, another sender's request, or another
-- application's receipt. No retry, insert, quota change or read marker here.
create function private.communication_message_receipt(p_session_id uuid,p_role text,p_application_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare actor uuid:=auth.uid(); stored_id uuid;
begin
 if p_application_id is null or p_request_id is null then
  raise exception 'Invalid receipt request' using errcode='22023';
 end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 perform private.communication_lock_application(p_application_id,p_role);
 if not coalesce(private.can_access_application_message(p_application_id,false),false) then
  raise exception 'Receipt unavailable' using errcode='42501';
 end if;
 -- Same ordering as the send adapter: application lock, then request lock.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pkaa-communication:'||p_application_id::text,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text||':'||p_request_id::text,0));
 select m.id into stored_id
 from private.application_message_requests r join public.application_messages m on m.id=r.message_id
 where r.sender_id=actor and r.request_id=p_request_id and m.sender_id=actor and m.application_id=p_application_id;
 if not coalesce(private.can_access_application_message(p_application_id,false),false)
 or not coalesce(private.account_access_allowed(),false)
 or not exists (select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor
  and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp())) then
  raise exception 'Receipt unavailable' using errcode='42501';
 end if;
 return jsonb_build_object('status',case when stored_id is null then 'unconfirmed' else 'recorded' end,
 'applicationId',p_application_id,'requestId',p_request_id,'messageId',stored_id,
 'deliveryConfirmed',false,'readConfirmed',false);
end;
$function$;
revoke all on function private.communication_message_receipt(uuid,text,uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.communication_message_receipt(uuid,text,uuid,uuid) to pkaa_communication_participant;
do $receipt_guard$
begin
 if has_function_privilege('authenticated','private.communication_message_receipt(uuid,text,uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','private.communication_message_receipt(uuid,text,uuid,uuid)','EXECUTE')
 or has_function_privilege('service_role','private.communication_message_receipt(uuid,text,uuid,uuid)','EXECUTE')
 or has_function_privilege('pkaa_communication_moderator','private.communication_message_receipt(uuid,text,uuid,uuid)','EXECUTE')
 then raise exception 'Unexpected receipt capability';end if;
end $receipt_guard$;
