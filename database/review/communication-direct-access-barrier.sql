-- REVIEW ONLY: second-stage communication cutover barrier.
-- Apply after application-messaging.sql in a disposable database transaction.
-- Do NOT apply to hosted Foundation. This intentionally closes the legacy
-- direct API, before any independently reviewed server-role grants.
-- Table grants and column grants are separate; revoke both explicitly.
-- Retain all RLS policies, triggers, quota checks, and audit constraints.
revoke all privileges on table public.application_messages,public.application_message_blocks,
 public.application_message_reports,public.application_message_report_events,
 private.application_message_requests,private.application_message_reads,private.application_message_quota
 from public,anon,authenticated,service_role;
revoke all privileges (id,application_id,sender_id,body,created_at)
 on public.application_messages from public,anon,authenticated,service_role;
revoke all privileges (application_id,blocker_id,created_at)
 on public.application_message_blocks from public,anon,authenticated,service_role;
revoke all privileges (id,message_id,reporter_id,category,reason,created_at,status)
 on public.application_message_reports from public,anon,authenticated,service_role;
revoke all privileges (id,report_id,reviewer_id,decision,reason,created_at)
 on public.application_message_report_events from public,anon,authenticated,service_role;
revoke all privileges (sender_id,request_id,message_id)
 on private.application_message_requests from public,anon,authenticated,service_role;
revoke all privileges (reader_id,message_id,read_at)
 on private.application_message_reads from public,anon,authenticated,service_role;
revoke all privileges (sender_id,minute_bucket,day_bucket,minute_count,day_count)
 on private.application_message_quota from public,anon,authenticated,service_role;
revoke all on function
 private.can_access_application_message(uuid,boolean),
 private.enforce_application_message_quota(),
 private.record_application_message(uuid,uuid,text),
 private.mark_application_messages_read(uuid,uuid[]),
 private.application_message_inbox(timestamptz,uuid,integer),
 private.application_message_inbox_for_role(text,timestamptz,uuid,integer),
 private.application_message_report_evidence(uuid),
 private.resolve_application_message_report(uuid,text,text),
 public.application_message_report_evidence(uuid),
 public.resolve_application_message_report(uuid,text,text)
 from public,anon,authenticated,service_role;

-- Fail closed if inherited/column privileges still leave any direct path.
-- No new server roles, connection passwords or production grants are issued.
do $communication_cutover$
declare r text; t text; p text; f text;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach t in array array['public.application_messages','public.application_message_blocks',
    'public.application_message_reports','public.application_message_report_events',
    'private.application_message_requests','private.application_message_reads','private.application_message_quota'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','REFERENCES'] loop
    if has_any_column_privilege(r,t,p) then raise exception 'Unexpected communication column privilege: % % %',r,t,p;end if;
   end loop;
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,t,p) then raise exception 'Unexpected communication table privilege: % % %',r,t,p;end if;
   end loop;
  end loop;
  foreach f in array array['private.can_access_application_message(uuid,boolean)',
   'private.enforce_application_message_quota()','private.record_application_message(uuid,uuid,text)',
   'private.mark_application_messages_read(uuid,uuid[])','private.application_message_inbox(timestamptz,uuid,integer)',
   'private.application_message_inbox_for_role(text,timestamptz,uuid,integer)',
   'private.application_message_report_evidence(uuid)','private.resolve_application_message_report(uuid,text,text)',
   'public.application_message_report_evidence(uuid)','public.resolve_application_message_report(uuid,text,text)'] loop
   if has_function_privilege(r,f,'EXECUTE') then raise exception 'Unexpected communication function privilege: % %',r,f;end if;
  end loop;
 end loop;
end $communication_cutover$;
-- A later, separate least-privilege server role review must provide verified
-- connection factories and positive/negative acceptance. Do not restore legacy
-- browser grants as a workaround. Roll back this transaction in the fixture.
