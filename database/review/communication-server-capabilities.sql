-- REVIEW ONLY: capability roles following communication-direct-access-barrier.sql.
-- Run in a disposable transaction. No LOGIN, membership, password, bypass-RLS,
-- ownership transfers, API exposure or hosted activation.
-- Foundation identity/session row-lock permissions are deliberately NOT granted:
-- the adapter needs a separate narrowly scoped lock routine review.
create role pkaa_communication_participant nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_communication_moderator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema public,private,auth to pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function auth.uid() to pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.can_access_application_message(uuid,boolean) to pkaa_communication_participant;
grant execute on function private.is_admin() to pkaa_communication_moderator;

-- Participant storage capabilities: immutable messages, own blocks and own
-- reports. These roles are trusted server capabilities, NOT end-user roles.
-- The server must always use the idempotent recording routine and shared lock.
grant select on public.application_messages to pkaa_communication_participant;
grant insert(application_id,body) on public.application_messages to pkaa_communication_participant;
create policy communication_server_message_read on public.application_messages for select to pkaa_communication_participant
 using (private.can_access_application_message(application_id,false));
create policy communication_server_message_send on public.application_messages for insert to pkaa_communication_participant
 with check (sender_id=auth.uid() and private.can_access_application_message(application_id,true));
grant select,delete on public.application_message_blocks to pkaa_communication_participant;
grant insert(application_id,blocker_id) on public.application_message_blocks to pkaa_communication_participant;
create policy communication_server_block_read on public.application_message_blocks for select to pkaa_communication_participant
 using (blocker_id=auth.uid());
create policy communication_server_block_insert on public.application_message_blocks for insert to pkaa_communication_participant
 with check (blocker_id=auth.uid() and private.can_access_application_message(application_id,false));
create policy communication_server_block_delete on public.application_message_blocks for delete to pkaa_communication_participant
 using (blocker_id=auth.uid());
grant select(id,message_id,reporter_id,category,status,created_at) on public.application_message_reports to pkaa_communication_participant;
grant insert(message_id,reporter_id,category,reason) on public.application_message_reports to pkaa_communication_participant;
create policy communication_server_report_read on public.application_message_reports for select to pkaa_communication_participant
 using (reporter_id=auth.uid());
create policy communication_server_report_insert on public.application_message_reports for insert to pkaa_communication_participant
 with check (reporter_id=auth.uid() and exists(select 1 from public.application_messages m where m.id=message_id and m.sender_id<>auth.uid()));
grant select,insert on private.application_message_requests,private.application_message_reads to pkaa_communication_participant;
create policy communication_server_request_read on private.application_message_requests for select to pkaa_communication_participant
 using (sender_id=auth.uid());
create policy communication_server_request_insert on private.application_message_requests for insert to pkaa_communication_participant
 with check (sender_id=auth.uid() and exists(select 1 from public.application_messages m where m.id=message_id and m.sender_id=auth.uid()));
create policy communication_server_read_marker_read on private.application_message_reads for select to pkaa_communication_participant
 using (reader_id=auth.uid());
create policy communication_server_read_marker_insert on private.application_message_reads for insert to pkaa_communication_participant
 with check (reader_id=auth.uid() and exists(select 1 from public.application_messages m where m.id=message_id and m.sender_id<>auth.uid()));
grant execute on function private.record_application_message(uuid,uuid,text),private.mark_application_messages_read(uuid,uuid[]),
 private.application_message_inbox_for_role(text,timestamptz,uuid,integer) to pkaa_communication_participant;
-- No grant on legacy account-wide inbox or quota table.

-- Moderator sees queue metadata and audit metadata, not full messages,
-- report reason, reporter identity, participant reads or idempotency records.
grant select(id,message_id,category,status,created_at) on public.application_message_reports to pkaa_communication_moderator;
grant select(id,report_id,reviewer_id,decision,created_at) on public.application_message_report_events to pkaa_communication_moderator;
create policy communication_server_moderation_queue on public.application_message_reports for select to pkaa_communication_moderator
 using (auth.uid() is not null and private.is_admin());
create policy communication_server_moderation_audit on public.application_message_report_events for select to pkaa_communication_moderator
 using (auth.uid() is not null and private.is_admin());
grant execute on function private.application_message_report_evidence(uuid),private.resolve_application_message_report(uuid,text,text) to pkaa_communication_moderator;

-- Role membership is not provisioned. No broad Foundation writes or locks.
do $communication_role_guard$
declare r text; b text;
begin
 foreach r in array array['pkaa_communication_participant','pkaa_communication_moderator'] loop
  if exists(select 1 from pg_roles where rolname=r and (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit)) then
   raise exception 'Unsafe communication role: %',r;
  end if;
  foreach b in array array['anon','authenticated','service_role'] loop
   if pg_has_role(b,r,'MEMBER') or pg_has_role(r,b,'MEMBER') then raise exception 'Unexpected API role membership';end if;
  end loop;
  if has_any_column_privilege(r,'auth.users','UPDATE') or has_any_column_privilege(r,'public.user_roles','UPDATE')
   or has_any_column_privilege(r,'public.application_messages','UPDATE')
   or has_table_privilege(r,'public.application_messages','DELETE') then raise exception 'Unexpected mutation capability';end if;
 end loop;
 if pg_has_role('pkaa_communication_participant','pkaa_communication_moderator','MEMBER')
 or pg_has_role('pkaa_communication_moderator','pkaa_communication_participant','MEMBER')
 or has_function_privilege('pkaa_communication_participant','private.resolve_application_message_report(uuid,text,text)','EXECUTE')
 or has_any_column_privilege('pkaa_communication_moderator','public.application_messages','SELECT')
 or has_any_column_privilege('pkaa_communication_moderator','public.application_message_reports','INSERT')
 or has_column_privilege('pkaa_communication_moderator','public.application_message_reports','reason','SELECT')
 or has_column_privilege('pkaa_communication_moderator','public.application_message_reports','reporter_id','SELECT')
 or has_function_privilege('pkaa_communication_moderator','private.record_application_message(uuid,uuid,text)','EXECUTE')
 then raise exception 'Communication capability isolation failed';end if;
end $communication_role_guard$;
-- Outstanding: narrow identity/application lock functions, role-scoped inbox
-- underlying Foundation reads, removal of moderator's redundant FOR UPDATE
-- (resolution function already performs atomic pending transition), connection
-- provisioning, server-only admission and live concurrency acceptance.
