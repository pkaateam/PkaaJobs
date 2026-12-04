-- REVIEW ONLY: narrowly scoped Foundation row locks, after the dedicated
-- communication capability roles. No session provisioning, account suspension,
-- hosted migration, or broad UPDATE privileges.
-- These definer routines exist solely to acquire row locks without granting
-- UPDATE on Auth or recruitment tables. The trusted server still must verify
-- the credential and live Auth session independently in the same transaction.
create function private.communication_lock_actor(p_role text)
returns boolean language plpgsql security definer set search_path=''
as $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or p_role is null or p_role not in ('candidate','employer','admin') then
  raise exception 'Communication actor unavailable' using errcode='42501';
 end if;
 perform 1 from auth.users u where u.id=actor and not u.is_anonymous for update;
 if not found then raise exception 'Communication actor unavailable' using errcode='42501';end if;
 perform 1 from public.user_roles r where r.user_id=actor and r.role::text=p_role for share;
 if not found then raise exception 'Communication role unavailable' using errcode='42501';end if;
 return true;
end;
$function$;
create function private.communication_lock_application(p_application_id uuid,p_role text)
returns table(id uuid,applicant_id uuid,owner_id uuid)
language plpgsql security definer set search_path=''
as $function$
declare actor uuid:=auth.uid();
begin
 if p_application_id is null or p_role is null or p_role not in ('candidate','employer') then
  raise exception 'Conversation unavailable' using errcode='42501';
 end if;
 perform private.communication_lock_actor(p_role);
 return query
 select a.id,a.applicant_id,c.owner_id
 from public.applications a
 join public.jobs j on j.id=a.job_id and j.company_id=a.company_id
 join public.companies c on c.id=j.company_id and c.owner_id=j.created_by
 where a.id=p_application_id and a.status<>'draft' and c.verification_status='verified'
 and a.applicant_id<>c.owner_id
 and ((p_role='candidate' and a.applicant_id=actor) or (p_role='employer' and c.owner_id=actor))
 for share of a,j,c;
 if not found then raise exception 'Conversation unavailable' using errcode='42501';end if;
end;
$function$;
create function private.communication_lock_report(p_report_id uuid)
returns table(id uuid,status text)
language plpgsql security definer set search_path=''
as $function$
begin
 perform private.communication_lock_actor('admin');
 if p_report_id is null or not coalesce(private.is_admin(),false) then
  raise exception 'Moderation unavailable' using errcode='42501';
 end if;
 return query select r.id,r.status from public.application_message_reports r where r.id=p_report_id for update;
end;
$function$;
revoke all on function private.communication_lock_actor(text),private.communication_lock_application(uuid,text),
 private.communication_lock_report(uuid) from public,anon,authenticated,service_role,
 pkaa_communication_participant,pkaa_communication_moderator;
-- No general actor-lock entrypoint exposed: the scoped functions acquire it.
grant execute on function private.communication_lock_application(uuid,text) to pkaa_communication_participant;
grant execute on function private.communication_lock_report(uuid) to pkaa_communication_moderator;
-- The inbox routine already verifies auth.uid, actual role membership,
-- application ownership and verification before pagination. Permit only this
-- exact scoped metadata projection to read its underlying Foundation joins.
alter function private.application_message_inbox_for_role(text,timestamptz,uuid,integer) security definer;
-- Enforce idempotent submission at the participant capability boundary. The
-- routine still verifies actor, access, payload and atomic quota. Acquire the
-- shared application lock in the server adapter before calling it.
alter function private.record_application_message(uuid,uuid,text) security definer;
revoke insert(application_id,body) on public.application_messages from pkaa_communication_participant;
-- Read markers follow the same narrow capability boundary as message recording.
-- The existing routine validates every incoming message ID, checks participant
-- access, derives reader_id from auth.uid(), and inserts only idempotent markers.
-- The integrated adapter holds the live session and scoped application locks.
-- Do not grant unrestricted writes to the participant or moderator role.
alter function private.mark_application_messages_read(uuid,uuid[]) security definer;
revoke insert on private.application_message_reads from pkaa_communication_participant;
revoke all on function private.mark_application_messages_read(uuid,uuid[]) from public,anon,authenticated,service_role,pkaa_communication_moderator;
grant execute on function private.mark_application_messages_read(uuid,uuid[]) to pkaa_communication_participant;
-- Do not activate yet: session locking, account gate, role-scoped adapter
-- binding, mandatory shared locking of all write paths and concurrency testing
-- remain independent release requirements.
do $lock_capability_guard$
begin
 if has_any_column_privilege('pkaa_communication_participant','public.application_messages','INSERT')
 or has_any_column_privilege('pkaa_communication_participant','private.application_message_reads','INSERT')
 or has_any_column_privilege('pkaa_communication_moderator','private.application_message_reads','INSERT')
 or has_function_privilege('pkaa_communication_moderator','private.mark_application_messages_read(uuid,uuid[])','EXECUTE')
 or has_function_privilege('authenticated','private.mark_application_messages_read(uuid,uuid[])','EXECUTE')
 or has_function_privilege('anon','private.mark_application_messages_read(uuid,uuid[])','EXECUTE')
 or has_function_privilege('service_role','private.mark_application_messages_read(uuid,uuid[])','EXECUTE')
 or has_any_column_privilege('pkaa_communication_participant','public.applications','UPDATE')
 or has_any_column_privilege('pkaa_communication_moderator','public.application_message_reports','UPDATE')
 or has_function_privilege('pkaa_communication_participant','private.communication_lock_report(uuid)','EXECUTE')
 or has_function_privilege('pkaa_communication_moderator','private.communication_lock_application(uuid,text)','EXECUTE')
 or has_function_privilege('authenticated','private.communication_lock_application(uuid,text)','EXECUTE')
 or has_function_privilege('authenticated','private.communication_lock_report(uuid)','EXECUTE')
 or has_function_privilege('service_role','private.communication_lock_actor(text)','EXECUTE')
 then raise exception 'Unsafe communication lock capability';end if;
end $lock_capability_guard$;
